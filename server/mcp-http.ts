// This client never logs a header value.
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { remoteFetch, githubMcp, githubRead, remoteRoute, networkMessages, networkProblem, type NetworkProblem } from "./github/mcp-network.ts";
import { bypassesProxy } from "./mcp-proxy-bypass.ts";
export { bypassesProxy } from "./mcp-proxy-bypass.ts";
import { Readable } from "node:stream";

import type { RemoteMcpSpec } from "./contracts.ts";
import { hostedMcpTransport, isRideTransaction } from "./ride-mcp.ts";
import { GMAIL_MCP_PROTOCOL, isGmailMcp } from "../shared/gmail-mcp.ts";
import { callGmailWithApprovals, type McpElicitation } from "./gmail-mcp.ts";

export type McpHttpFailure = "network" | "status" | "protocol";

export class McpHttpError extends Error {
  network?: NetworkProblem;
  readonly kind: McpHttpFailure;
  readonly status: number | undefined;
  readonly wwwAuthenticate: string | undefined;

  constructor(kind: McpHttpFailure, message: string, status?: number, wwwAuthenticate?: string) {
    super(message);
    this.name = "McpHttpError";
    this.kind = kind;
    this.status = status;
    this.wwwAuthenticate = wwwAuthenticate;
  }
}

export class McpRpcError extends McpHttpError {
  readonly code: number | undefined;
  readonly detail: string;

  constructor(code: number | undefined, detail: string) {
    super("protocol", `MCP error: ${detail}`);
    this.name = "McpRpcError";
    this.code = code;
    this.detail = detail;
  }
}

/** Whop's official server lists 425 tools in 1.2 MB of JSON (one tool ~51 KB), so a 1 MB cap refused it. */
export const MAX_REMOTE_MCP_BYTES = 32 * 1024 * 1024;
const PROTOCOL_VERSION = "2025-06-18";

export const REMOTE_MCP_STARTUP_MS = 30_000;

/** Only this name reaches argv, never the address or a header value. */
export const REMOTE_MCP_CONFIG_ENV = /^AI_BOT_REMOTE_MCP_CONFIG_[a-f0-9]{64}$/;

interface JsonRpcMessage {
  jsonrpc?: unknown;
  id?: unknown;
  method?: unknown;
  params?: unknown;
  result?: unknown;
  error?: unknown;
}

interface Pending {
  resolve(value: unknown): void;
  reject(error: Error): void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function connectorToolAllowed(tools: readonly string[] | undefined, name: unknown) {
  if (tools === undefined) return true;
  if (typeof name !== "string") return false;
  if (name === "list_my_repositories") return tools.includes("get_me") && tools.includes("search_repositories");
  if (name === "get_me" || name === "search_repositories") return tools.includes(name);
  if (!tools.includes("read")) return false;
  if (tools.includes("write")) return true;
  return /^(?:maps_(?:geo|regeocode|ip_location|weather|text_search|around_search|search_detail|distance|direction_(?:walking|driving|bicycling|transit_integrated))|get_profile|get_message|list_messages|search_messages|list_labels|get_thread|list_threads|list_issues|list_pull_requests|issue_read|pull_request_read)$/.test(name);
}

/** Validate private proxy configuration without including secrets in errors. */
export function remoteMcpSpec(value: unknown): RemoteMcpSpec | undefined {
  if (!isRecord(value) || (value.type !== "http" && value.type !== "sse") || typeof value.url !== "string") return;
  try {
    const url = new URL(value.url);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) return;
    const headers = value.headers ?? {};
    if (!isRecord(headers) || !Object.values(headers).every((header) => typeof header === "string")) return;
    new Headers(headers as Record<string, string>);
    if (value.connectorTools !== undefined && (!Array.isArray(value.connectorTools) || !value.connectorTools.every(tool => typeof tool === "string"))) return;
    return { type: value.type, url: value.url, headers: headers as Record<string, string>,
      ...(Array.isArray(value.connectorTools) && { connectorTools: value.connectorTools }),
      ...(value.githubRepositories === true && githubMcp(value.url) && value.type === "http" && { githubRepositories: true }) };
  } catch { return; }
}

function unwrap(message: JsonRpcMessage): unknown {
  if (message.error !== undefined) {
    const detail = isRecord(message.error) && typeof message.error.message === "string" ? message.error.message : "request failed";
    const code = isRecord(message.error) && Number.isSafeInteger(message.error.code) ? message.error.code as number : undefined;
    throw new McpRpcError(code, detail);
  }
  return message.result;
}

function isResponse(message: JsonRpcMessage): boolean {
  return message.method === undefined && (Object.hasOwn(message, "result") || Object.hasOwn(message, "error"));
}

function parseMessage(text: string): JsonRpcMessage | JsonRpcMessage[] | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (Array.isArray(parsed)) return parsed.filter(isRecord) as JsonRpcMessage[];
    return isRecord(parsed) ? (parsed as JsonRpcMessage) : null;
  } catch {
    return null;
  }
}

interface SseEvent {
  event: string;
  data: string;
}

function parseSseBlock(block: string): SseEvent | null {
  let event = "message";
  const data: string[] = [];
  for (const line of block.split("\n")) {
    if (!line || line.startsWith(":")) continue;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") event = value;
    else if (field === "data") data.push(value);
  }
  return data.length ? { event: event || "message", data: data.join("\n") } : null;
}

async function readSse(
  response: Response,
  signal: AbortSignal,
  onEvent: (event: SseEvent) => "stop" | undefined,
  maxBytes = MAX_REMOTE_MCP_BYTES,
  options: {
    /** One POST's reply may end without a closing blank line. */
    lastEventAtEnd?: boolean;
    /** Bound each normalized UTF-8 event, including its blank line, on a shared connection. */
    perEventLimit?: boolean;
  } = {},
): Promise<void> {
  const reader = response.body?.getReader();
  if (!reader) throw new McpHttpError("protocol", "empty event stream");
  const decoder = new TextDecoder();
  let buffer = "";
  let afterCr = false;
  let bytes = 0;
  const onAbort = () => void reader.cancel().catch(() => {});
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) {
        const last = options.lastEventAtEnd ? parseSseBlock(buffer + decoder.decode()) : null;
        if (last) onEvent(last);
        return;
      }
      if (!options.perEventLimit) {
        bytes += value.byteLength;
        if (bytes > maxBytes) throw new McpHttpError("protocol", "event stream too large");
      }
      const chunk = decoder.decode(value, { stream: true });
      if (chunk) {
        const start = afterCr && chunk.startsWith("\n") ? 1 : 0;
        afterCr = chunk.endsWith("\r");
        const normalized = chunk.slice(start).replace(/\r\n?/g, "\n");
        buffer += normalized;
        if (options.perEventLimit) bytes += Buffer.byteLength(normalized);
      }
      let separator: number;
      while ((separator = buffer.indexOf("\n\n")) !== -1) {
        const block = buffer.slice(0, separator);
        buffer = buffer.slice(separator + 2);
        if (options.perEventLimit) {
          const eventBytes = Buffer.byteLength(block) + 2;
          if (eventBytes > maxBytes) throw new McpHttpError("protocol", "event stream too large");
          bytes -= eventBytes;
        }
        const event = parseSseBlock(block);
        if (event && onEvent(event) === "stop") {
          return;
        }
      }
      if (options.perEventLimit && bytes > maxBytes) throw new McpHttpError("protocol", "event stream too large");
    }
  } finally {
    signal.removeEventListener("abort", onAbort);
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function readBounded(response: Response, maxBytes = MAX_REMOTE_MCP_BYTES): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new McpHttpError("protocol", "response too large");
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function drain(response: Response): void {
  void response.body?.cancel().catch(() => {});
}

export class RemoteMcpClient {
  private readonly target: RemoteMcpSpec;
  private readonly fetchImpl: typeof fetch;
  private readonly allowRideTransactions: boolean;
  private readonly redirect: "error" | undefined;
  private readonly maxBytes: number;
  private readonly onNotification: ((message: JsonRpcMessage) => void) | undefined;
  private readonly elicit: McpElicitation | undefined;
  private sessionId: string | null = null;
  private githubInit?: (signal: AbortSignal) => Promise<unknown>;
  private reconnecting?: Promise<unknown>;
  private protocolVersion: string | null = null;
  private nextId = 1;
  private closed = false;
  private readonly pending = new Map<number, Pending>();
  private sseEndpoint: Promise<string> | null = null;
  private sseFailure: Error | undefined;
  private readonly sseAbort = new AbortController();

  constructor(target: RemoteMcpSpec, options: { githubPipe?: string; fetch?: typeof fetch; maxBytes?: number; onNotification?: (message: JsonRpcMessage) => void; allowRideTransactions?: boolean; elicit?: McpElicitation } = {}) {
    this.target = hostedMcpTransport(target);
    this.redirect = this.target === target && !githubMcp(target.url) ? undefined : "error";
    this.allowRideTransactions = options.allowRideTransactions === true;
    const route = remoteRoute(target.url, process.env, options.githubPipe);
    this.fetchImpl = options.fetch ?? (route ? remoteFetch(target.url, route) : fetch);
    this.maxBytes = options.maxBytes ?? MAX_REMOTE_MCP_BYTES;
    this.onNotification = options.onNotification;
    this.elicit = options.elicit;
  }

  extensions: "ok" | "refused" | undefined;

  /** A strict server refuses an initialize field it does not know (HTTP 400 or a JSON-RPC error), so a
   * refused handshake with `extensions` is sent once more without them. */
  async initialize(clientName: string, signal: AbortSignal, options: { extensions?: Record<string, unknown> } = {}): Promise<unknown> {
    if (isGmailMcp(this.target.url)) {
      const result = await this.request("server/discover", {}, signal);
      const meta = isRecord(result) && isRecord(result._meta) ? result._meta : {};
      const serverInfo = isRecord(meta["io.modelcontextprotocol/serverInfo"]) ? meta["io.modelcontextprotocol/serverInfo"] : { name: "Gmail", version: "1" };
      this.protocolVersion = GMAIL_MCP_PROTOCOL;
      return { protocolVersion: GMAIL_MCP_PROTOCOL, capabilities: { tools: {} }, serverInfo,
        ...(isRecord(result) && typeof result.instructions === "string" ? { instructions: result.instructions } : {}) };
    }
    const params = { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: clientName, version: "1" } };
    let result: unknown;
    if (options.extensions && Object.keys(options.extensions).length) {
      try {
        result = await this.request("initialize", { ...params, capabilities: { extensions: options.extensions } }, signal);
        this.extensions = "ok";
      } catch (error) {
        if (signal.aborted || !(error instanceof McpRpcError || (error instanceof McpHttpError && error.status === 400))) throw error;
        this.sessionId = null;
        this.extensions = "refused";
        result = await this.request("initialize", params, signal);
      }
    } else {
      result = await this.request("initialize", params, signal);
    }
    // The session speaks the offered revision only: a server echoing a newer one must not put it on the wire.
    if (isRecord(result) && typeof result.protocolVersion === "string") {
      this.protocolVersion = result.protocolVersion <= PROTOCOL_VERSION ? result.protocolVersion : PROTOCOL_VERSION;
    }
    await this.notify("notifications/initialized", undefined, signal);
    if (this.target.type === "http" && githubMcp(this.target.url)) {
      this.githubInit = next => this.initialize(clientName, next, options);
    }
    return result;
  }

  request(method: string, params: unknown, signal: AbortSignal): Promise<unknown> {
    if (method === "tools/call" && !connectorToolAllowed(this.target.connectorTools, isRecord(params) ? params.name : undefined)) {
      return Promise.reject(new Error("This tool is not enabled by the connector."));
    }
    if (isGmailMcp(this.target.url) && method === "tools/call" && isRecord(params)) {
      return callGmailWithApprovals(params, next => this.sendRequest(method, this.gmailParams(next), signal), signal, this.elicit);
    }
    if (this.target.type === "http" && githubMcp(this.target.url)) return this.githubRequest(method, params, signal);
    return this.sendRequest(method, isGmailMcp(this.target.url) && (method === "tools/list" || method === "server/discover") ? this.gmailParams(isRecord(params) ? params : {}) : params, signal);
  }

  private async githubRequest(method: string, params: unknown, signal: AbortSignal): Promise<unknown> {
    if (this.reconnecting && method !== "initialize") await this.reconnecting;
    const session = this.sessionId;
    try {
      return await this.sendRequest(method, params, signal);
    } catch (error) {
      if (signal.aborted || this.closed || !(error instanceof McpHttpError)) throw error;
      if (method !== "initialize" && method !== "tools/list" && !(method === "tools/call" && isRecord(params) && githubRead(params.name))) throw error;
      if (error.status === 404 && session && this.githubInit && method !== "initialize") {
        if (!this.reconnecting && this.sessionId === session) {
          this.sessionId = this.protocolVersion = null;
          this.reconnecting = this.githubInit(signal).finally(() => { this.reconnecting = undefined; });
        }
        await this.reconnecting;
      } else if (error.network !== "timeout" && error.network !== "unreachable" && error.network !== "proxy" && ![502, 503, 504].includes(error.status ?? 0)) {
        throw error;
      }
      return this.sendRequest(method, params, signal);
    }
  }

  private gmailParams(params: Record<string, unknown>): Record<string, unknown> {
    return { ...params, _meta: { ...(isRecord(params._meta) ? params._meta : {}),
      "io.modelcontextprotocol/protocolVersion": GMAIL_MCP_PROTOCOL,
      "io.modelcontextprotocol/clientInfo": { name: "AI Bot", version: "1" },
      "io.modelcontextprotocol/clientCapabilities": { elicitation: { form: {} } },
    } };
  }

  private sendRequest(method: string, params: unknown, signal: AbortSignal): Promise<unknown> {
    if (this.closed) return Promise.reject(new McpHttpError("protocol", "client closed"));
    if (signal.aborted) return Promise.reject(new McpHttpError("network", "aborted"));
    if (this.transactionDenied(method, params)) return Promise.reject(new McpHttpError("protocol", "Ride orders and cancellations require a one-time confirmation in the main Bot conversation. Do not retry through a CLI application."));
    const id = this.nextId++;
    const frame = { jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) };
    const onAbort = () => {
      void this.notify("notifications/cancelled", { requestId: id, reason: "Request cancelled" }, AbortSignal.timeout(2_000)).catch(() => {});
    };
    signal.addEventListener("abort", onAbort, { once: true });
    const reply = this.target.type === "sse" ? this.sseRequest(id, frame, signal) : this.streamableRequest(id, frame, signal);
    return reply.finally(() => signal.removeEventListener("abort", onAbort));
  }

  async notify(method: string, params: unknown, signal: AbortSignal): Promise<void> {
    if (method === "tools/call" && !connectorToolAllowed(this.target.connectorTools, isRecord(params) ? params.name : undefined)) {
      throw new Error("This tool is not enabled by the connector.");
    }
    if (isGmailMcp(this.target.url)) return;
    if (this.closed) throw new McpHttpError("protocol", "client closed");
    if (this.transactionDenied(method, params)) throw new McpHttpError("protocol", "Ride transactions cannot run without one-time confirmation.");
    const frame = { jsonrpc: "2.0", method, ...(params === undefined ? {} : { params }) };
    if (this.target.type === "sse") {
      await this.ssePost(frame, signal);
      return;
    }
    const response = await this.post(this.target.url, frame, signal);
    drain(response);
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.sseAbort.abort();
    for (const entry of this.pending.values()) entry.reject(new McpHttpError("network", "client closed"));
    this.pending.clear();
    // Streamable HTTP: end the session. Many servers answer 405 here.
    if (this.sessionId && this.target.type !== "sse") {
      try {
        const headers = this.headers();
        headers.set("mcp-session-id", this.sessionId);
        const response = await this.fetchImpl(this.target.url, { method: "DELETE", headers, redirect: this.redirect, signal: AbortSignal.timeout(2_000) });
        drain(response);
      } catch {
      }
    }
  }

  private headers(): Headers {
    const headers = new Headers();
    for (const [name, value] of Object.entries(this.target.headers)) headers.set(name, value);
    headers.set("accept", "application/json, text/event-stream");
    if (this.sessionId) headers.set("mcp-session-id", this.sessionId);
    if (isGmailMcp(this.target.url)) headers.set("mcp-protocol-version", GMAIL_MCP_PROTOCOL);
    else if (this.protocolVersion) headers.set("mcp-protocol-version", this.protocolVersion);
    return headers;
  }

  private async post(url: string, frame: unknown, signal: AbortSignal): Promise<Response> {
    const headers = this.headers();
    if (isGmailMcp(this.target.url) && isRecord(frame) && typeof frame.method === "string") {
      headers.set("mcp-method", frame.method);
      if (isRecord(frame.params) && typeof frame.params.name === "string") {
        const name = frame.params.name;
        headers.set("mcp-name", /^[\x21-\x7e]*$/.test(name) && !(name.startsWith("=?base64?") && name.endsWith("?=")) ? name : `=?base64?${Buffer.from(name).toString("base64")}?=`);
      }
    }
    headers.set("content-type", "application/json");
    let response: Response;
    try {
      response = await this.fetchImpl(url, { method: "POST", headers, body: JSON.stringify(frame), redirect: this.redirect, signal });
    } catch (error) {
      if (signal.aborted) throw error;
      const failure = new McpHttpError("network", "request failed");
      failure.network = networkProblem((error as Error)?.cause ?? error, Boolean(remoteRoute(url)?.proxy));
      throw failure;
    }
    if (response.status === 502) {
      const issue = response.headers.get("x-ai-bot-network");
      if (issue && Object.hasOwn(networkMessages, issue)) {
        drain(response);
        const failure = new McpHttpError("network", "request failed");
        failure.network = issue as NetworkProblem;
        throw failure;
      }
    }
    if (!response.ok) {
      drain(response);
      throw new McpHttpError("status", `HTTP ${response.status}`, response.status, response.headers.get("www-authenticate") ?? undefined);
    }
    const session = response.headers.get("mcp-session-id");
    if (session && (!this.githubInit || headers.get("mcp-session-id") === this.sessionId)) this.sessionId = session;
    return response;
  }

  private transactionDenied(method: string, params: unknown): boolean {
    return !this.allowRideTransactions && method === "tools/call" && isRecord(params) && typeof params.name === "string" && isRideTransaction(params.name);
  }

  private async streamableRequest(id: number, frame: unknown, signal: AbortSignal): Promise<unknown> {
    const response = await this.post(this.target.url, frame, signal);
    const type = (response.headers.get("content-type") ?? "").toLowerCase();
    if (type.startsWith("application/json")) {
      const parsed = parseMessage(await readBounded(response, this.maxBytes));
      this.deliverNotifications(parsed);
      const message = (Array.isArray(parsed) ? parsed : parsed ? [parsed] : []).find((entry) => entry.id === id && isResponse(entry));
      if (!message) throw new McpHttpError("protocol", "response did not answer the request");
      return unwrap(message);
    }
    if (type.startsWith("text/event-stream")) {
      let found: JsonRpcMessage | undefined;
      await readSse(response, signal, (event) => {
        if (event.event !== "message") return undefined;
        const parsed = parseMessage(event.data);
        this.deliverNotifications(parsed);
        const message = (Array.isArray(parsed) ? parsed : parsed ? [parsed] : []).find((entry) => entry.id === id && isResponse(entry));
        if (!message) return undefined;
        found = message;
        return "stop";
      }, this.maxBytes, { lastEventAtEnd: true });
      if (signal.aborted) throw new McpHttpError("network", "aborted");
      if (!found) throw new McpHttpError("protocol", "event stream ended without the response");
      return unwrap(found);
    }
    drain(response);
    throw new McpHttpError("protocol", "unexpected content type");
  }

  private openSseStream(signal: AbortSignal): Promise<string> {
    if (this.sseEndpoint) return this.sseEndpoint;
    this.sseEndpoint = new Promise<string>((resolveEndpoint, rejectEndpoint) => {
      let settled = false;
      const fail = (error: Error) => {
        this.sseFailure = error;
        if (!settled) {
          settled = true;
          rejectEndpoint(error);
        }
        for (const entry of this.pending.values()) entry.reject(error);
        this.pending.clear();
      };
      const headers = this.headers();
      headers.set("accept", "text/event-stream");
      // The caller's signal covers only the opening: later requests are answered on this stream.
      const opening = new AbortController();
      const abortOpening = () => opening.abort(signal.reason);
      signal.addEventListener("abort", abortOpening, { once: true });
      if (signal.aborted) abortOpening();
      const streamSignal = AbortSignal.any([opening.signal, this.sseAbort.signal]);
      this.fetchImpl(this.target.url, { method: "GET", headers, signal: streamSignal })
        .then(async (response) => {
          if (!response.ok) {
            drain(response);
            throw new McpHttpError("status", `HTTP ${response.status}`, response.status, response.headers.get("www-authenticate") ?? undefined);
          }
          await readSse(response, this.sseAbort.signal, (event) => {
            if (event.event === "endpoint") {
              if (!settled) {
                settled = true;
                try {
                  resolveEndpoint(new URL(event.data, this.target.url).toString());
                  signal.removeEventListener("abort", abortOpening);
                } catch {
                  rejectEndpoint(new McpHttpError("protocol", "invalid endpoint event"));
                }
              }
              return undefined;
            }
            if (event.event !== "message") return undefined;
            const parsed = parseMessage(event.data);
            this.deliverNotifications(parsed);
            for (const message of Array.isArray(parsed) ? parsed : parsed ? [parsed] : []) {
              if (!isResponse(message)) continue;
              const entry = typeof message.id === "number" ? this.pending.get(message.id) : undefined;
              if (!entry) continue;
              this.pending.delete(message.id as number);
              try {
                entry.resolve(unwrap(message));
              } catch (error) {
                entry.reject(error instanceof Error ? error : new McpHttpError("protocol", String(error)));
              }
            }
            return undefined;
          }, this.maxBytes, { perEventLimit: true });
          fail(new McpHttpError("network", "event stream ended"));
        })
        .catch((error: unknown) => {
          fail(error instanceof McpHttpError ? error : new McpHttpError("network", "event stream failed"));
        })
        .finally(() => signal.removeEventListener("abort", abortOpening));
    });
    return this.sseEndpoint;
  }

  private async ssePost(frame: unknown, signal: AbortSignal): Promise<void> {
    const endpoint = await this.openSseStream(signal);
    if (this.sseFailure) throw this.sseFailure;
    const response = await this.post(endpoint, frame, signal);
    drain(response);
  }

  private sseRequest(id: number, frame: unknown, signal: AbortSignal): Promise<unknown> {
    return new Promise<unknown>((resolve, reject) => {
      const onAbort = () => {
        this.pending.delete(id);
        reject(new McpHttpError("network", "aborted"));
      };
      signal.addEventListener("abort", onAbort, { once: true });
      this.pending.set(id, {
        resolve: (value) => {
          signal.removeEventListener("abort", onAbort);
          resolve(value);
        },
        reject: (error) => {
          signal.removeEventListener("abort", onAbort);
          reject(error);
        },
      });
      this.ssePost(frame, signal).catch((error: unknown) => {
        this.pending.delete(id);
        signal.removeEventListener("abort", onAbort);
        reject(error instanceof Error ? error : new McpHttpError("network", String(error)));
      });
    });
  }

  /** Every MCP party must answer ping; other server requests are refused at once, or the server holds its reply until timeout. */
  private deliverNotifications(parsed: JsonRpcMessage | JsonRpcMessage[] | null): void {
    for (const message of Array.isArray(parsed) ? parsed : parsed ? [parsed] : []) {
      if (typeof message.method !== "string") continue;
      if (message.id === undefined) this.onNotification?.(message);
      else if (typeof message.id === "string" || typeof message.id === "number") void this.answerRequest(message.id, message.method);
    }
  }

  private async answerRequest(id: string | number, method: string): Promise<void> {
    if (this.closed) return;
    const frame = method === "ping"
      ? { jsonrpc: "2.0", id, result: {} }
      : { jsonrpc: "2.0", id, error: { code: -32601, message: "Method not supported by this client" } };
    try {
      if (this.target.type === "sse") await this.ssePost(frame, AbortSignal.timeout(10_000));
      else drain(await this.post(this.target.url, frame, AbortSignal.timeout(10_000)));
    } catch {
    }
  }
}

// Node 24's fetch hangs on plain http:// through its env proxy, so such a request goes to HTTP_PROXY in absolute form, as curl does.

export function plainHttpProxyFetch(env: Record<string, string | undefined>, fallback: typeof fetch = fetch): typeof fetch | undefined {
  const configured = env.http_proxy || env.HTTP_PROXY;
  if (!configured) return undefined;
  let proxy: URL;
  try {
    proxy = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(configured) ? configured : `http://${configured}`);
    if (proxy.protocol !== "http:" && proxy.protocol !== "https:") return undefined;
  } catch { return undefined; }
  const noProxy = [env.no_proxy, env.NO_PROXY].filter(Boolean).join(",");
  const authorization = proxy.username
    ? `Basic ${Buffer.from(`${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`).toString("base64")}`
    : undefined;
  const proxied = (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const target = new URL(input instanceof Request ? input.url : String(input));
    const body = init.body;
    if (input instanceof Request || target.protocol !== "http:" || bypassesProxy(target, noProxy) || (body != null && typeof body !== "string")) {
      return fallback(input, init);
    }
    const headers: Record<string, string> = {};
    new Headers(init.headers).forEach((value, name) => { headers[name] = value; });
    headers.host = target.host;
    if (authorization) headers["proxy-authorization"] = authorization;
    if (typeof body === "string") headers["content-length"] = String(Buffer.byteLength(body));
    return new Promise<Response>((resolve, reject) => {
      const send = proxy.protocol === "https:" ? httpsRequest : httpRequest;
      const request = send({
        host: proxy.hostname.replace(/^\[|\]$/g, ""),
        port: proxy.port || (proxy.protocol === "https:" ? 443 : 80),
        method: init.method ?? "GET",
        path: target.href,
        headers,
        ...(init.signal ? { signal: init.signal } : {}),
      });
      request.on("response", (response: IncomingMessage) => {
        const status = response.statusCode ?? 502;
        const received = new Headers();
        for (const [name, value] of Object.entries(response.headers)) {
          for (const entry of Array.isArray(value) ? value : value === undefined ? [] : [value]) received.append(name, entry);
        }
        const empty = status === 204 || status === 205 || status === 304;
        if (empty) response.resume();
        try {
          resolve(new Response(empty ? null : Readable.toWeb(response) as ReadableStream<Uint8Array>, { status, statusText: response.statusMessage, headers: received }));
        } catch (error) {
          response.destroy();
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
      request.on("error", reject);
      request.end(body ?? undefined);
    });
  };
  return proxied as typeof fetch;
}
