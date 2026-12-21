import { createHmac } from "node:crypto";
import { Agent as HttpAgent, request as httpRequest, type IncomingMessage, type RequestOptions } from "node:http";
import { Agent, request as httpsRequest } from "node:https";
import { Readable } from "node:stream";
import { HOSTED_MCP_ENDPOINTS, hostedMcpEndpoint } from "../../shared/hosted-mcp.ts";
import { bypassesProxy } from "../mcp-proxy-bypass.ts";

export const githubMcp = (url: string) => hostedMcpEndpoint(url) === HOSTED_MCP_ENDPOINTS.github;
export function githubRead(name: unknown): boolean {
  return typeof name === "string" && ["get_me", "list_my_repositories", "search_repositories", "search_commits", "list_commits", "list_releases"].includes(name);
}
export const desktopPipe = "parentPort" in process ? process.env.AI_BOT_GITHUB_PIPE : undefined;
if (desktopPipe) delete process.env.AI_BOT_GITHUB_PIPE;

export const networkMessages = {
  proxy: "Cannot reach the proxy for the MCP server.",
  "proxy-auth": "The proxy requires authentication.",
  tls: "Could not verify the secure connection to the MCP server.",
  timeout: "The connection to GitHub timed out.",
  unreachable: "Cannot reach the MCP server. Check the network and proxy.",
} as const;
export type NetworkProblem = keyof typeof networkMessages;

export function networkProblem(error: unknown, viaProxy: boolean): NetworkProblem {
  const code = (error as NodeJS.ErrnoException)?.code ?? "";
  if (/CERT|TLS|SSL|SELF_SIGNED|UNABLE_TO_VERIFY/.test(code)) return "tls";
  if (viaProxy && /HTTP\/\S+ 407\b/.test(String((error as Error)?.message))) return "proxy-auth";
  if (viaProxy) return "proxy";
  return /ETIMEDOUT|_TIMEOUT$/.test(code) ? "timeout" : "unreachable";
}

export function desktopGrant(url: string, secret = desktopPipe) {
  if (!secret || !/^[a-f0-9]{64}$/.test(secret)) return secret;
  const scope = githubMcp(url) ? "github" : URL.parse(url)?.origin;
  if (!scope) return;
  return secret.slice(0, 32) + createHmac("sha256", secret.slice(32)).update(scope).digest("hex");
}

export function remoteRoute(url: string, env: NodeJS.ProcessEnv = process.env, pipe = desktopGrant(url)) {
  const target = URL.parse(url);
  if (!target || !["http:", "https:"].includes(target.protocol) || target.username || target.password || bypassesProxy(target, "")) return;
  if (bypassesProxy(target, [env.NO_PROXY, env.no_proxy].join(","))) return { direct: true } as const;
  const proxy = (target.protocol === "https:" && (env.https_proxy || env.HTTPS_PROXY)) || env.http_proxy || env.HTTP_PROXY;
  if (proxy) return { proxy } as const;
  if (pipe) return { pipe } as const;
}

type Route = NonNullable<ReturnType<typeof remoteRoute>>;

export function remoteRequest(url: URL, route: Route, options: RequestOptions, receive: (response: IncomingMessage) => void) {
  if (route.pipe) {
    if (!/^[a-f0-9]{96}$/.test(route.pipe)) throw new Error("Desktop network unavailable");
    const socketPath = (process.platform === "win32" ? "\\\\.\\pipe\\ai-bot-github-" : "\0ai-bot-github-") + route.pipe.slice(0, 32);
    return httpRequest({ ...options, headers: { ...options.headers, "x-ai-bot-pipe": route.pipe.slice(32), "x-ai-bot-target": Buffer.from(url.href).toString("base64url") }, agent: false, protocol: "http:", socketPath, path: "/mcp/" }, receive);
  }
  const proxy = route.proxy && new URL(route.proxy.includes("://") ? route.proxy : "http://" + route.proxy);
  if (proxy && !["http:", "https:"].includes(proxy.protocol)) throw new Error("Unsupported proxy protocol");
  if (url.protocol === "http:") {
    const agent = new HttpAgent({ keepAlive: false, ...(proxy && { proxyEnv: { HTTP_PROXY: proxy.href } }) });
    return httpRequest({ ...options, agent }, receive);
  }
  const agent = new Agent({ keepAlive: false, ...(proxy && { proxyEnv: { HTTPS_PROXY: proxy.href } }) });
  return httpsRequest({ ...options, agent }, receive);
}

export function remoteFetch(target: string, route: Route): typeof fetch {
  return (input, init = {}) => new Promise<Response>((resolve, reject) => {
    const url = new URL(String(input));
    if (url.origin !== new URL(target).origin || url.username || url.password || (githubMcp(target) && !githubMcp(url.href)) || (init.body != null && typeof init.body !== "string")) throw new Error("Invalid remote MCP request");
    const headers = Object.fromEntries(new Headers(init.headers));
    headers["accept-encoding"] = "identity";
    const request = remoteRequest(url, route, { host: url.hostname.replace(/^\[|\]$/g, ""), port: url.port || undefined, path: url.pathname + url.search, method: init.method, headers, signal: init.signal ?? undefined }, response => {
      try {
        const status = response.statusCode ?? 502;
        const output = new Headers();
        for (const [key, value] of Object.entries(response.headers)) if (value !== undefined) output.set(key, String(value));
        const empty = status === 204 || status === 205 || status === 304;
        if (empty) response.resume();
        resolve(new Response(empty ? null : Readable.toWeb(response) as ReadableStream<Uint8Array>, { status, headers: output }));
      } catch (error) {
        response.destroy();
        reject(error);
      }
    });
    request.on("error", reject);
    request.end(init.body);
  });
}
