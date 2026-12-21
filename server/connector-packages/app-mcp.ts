import { z } from "zod";
import { RemoteMcpClient } from "../mcp-http.ts";
import type { DynamicPackage } from "./app-catalog.ts";
import { connectorTransport } from "./download.ts";

type AppMcp = Extract<DynamicPackage, { type: "mcp" }>;
const listing = z.object({
  tools: z.array(z.object({
    name: z.string(),
    annotations: z.object({ readOnlyHint: z.boolean().optional(), destructiveHint: z.boolean().optional() }).optional(),
  })),
  nextCursor: z.string().min(1).max(4096).optional(),
});
const answer = z.object({
  isError: z.literal(false).optional(),
  content: z.array(z.object({ type: z.literal("text"), text: z.string() })),
  structuredContent: z.record(z.string(), z.unknown()).optional(),
});

async function readOnly(client: RemoteMcpClient, name: string, signal: AbortSignal) {
  let found = false;
  let cursor: string | undefined;
  const seen = new Set<string>();
  for (let page = 0; page < 8; page++) {
    const list = listing.parse(await client.request("tools/list", cursor ? { cursor } : {}, signal));
    for (const tool of list.tools) {
      if (tool.name !== name) continue;
      if (found || tool.annotations?.readOnlyHint !== true || tool.annotations.destructiveHint === true) return false;
      found = true;
    }
    cursor = list.nextCursor;
    if (!cursor) return found;
    if (seen.has(cursor)) return false;
    seen.add(cursor);
  }
  return false;
}

export async function runAppMcp(pkg: AppMcp, tool: string, args: Record<string, unknown>, valid: () => boolean,
  signal: AbortSignal, kind: "public" | "enterprise"): Promise<string> {
  const { url, tools } = pkg.config;
  const endpoint = URL.parse(url);
  if (endpoint?.protocol !== "https:" || endpoint.username || endpoint.password || url.includes("?") || url.includes("#")
    || !tools.some(item => item.name === tool)) throw new Error("MCP connector denied");
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(30_000)]);
  const check = () => {
    deadline.throwIfAborted();
    if (!valid()) throw new Error("MCP connector denied");
  };
  check();
  const encoded = JSON.stringify(args, (key, value) => {
    if (/^(authorization|proxyauthorization|cookie|setcookie|apikey|password|passphrase|secret|clientsecret|token|accesstoken|refreshtoken|credentials?)$/i.test(key.replace(/[-_]/g, "")))
      throw new Error("MCP credentials not accepted");
    return value;
  });
  if (Buffer.byteLength(encoded) > 16 * 1024) throw new Error("MCP input too large");
  const request = kind === "public" ? connectorTransport(url) : fetch;
  let called = false;
  const client = new RemoteMcpClient({ url, type: "http", headers: {} }, {
    maxBytes: 256 * 1024,
    fetch: async (target, init) => {
      check();
      if (target !== url || !init?.signal || !["POST", "DELETE"].includes(init.method ?? "")) throw new Error("Invalid MCP target");
      if (typeof init.body === "string" && JSON.parse(init.body).method === "tools/call") {
        if (called) throw new Error("MCP call already attempted");
        called = true;
      }
      const response = await request(url, { ...init, redirect: "error", credentials: "omit", cache: "no-store",
        signal: AbortSignal.any([deadline, init.signal]) });
      if (!valid() || deadline.aborted || response.redirected || response.url && response.url !== endpoint.href) {
        void response.body?.cancel().catch(() => {});
        throw new Error("Invalid MCP response");
      }
      return response;
    },
  });
  let text: string;
  try {
    await client.initialize("AI Bot", deadline);
    if (!await readOnly(client, tool, deadline)) throw new Error("MCP read denied");
    check();
    const result = answer.parse(await client.request("tools/call", { name: tool, arguments: JSON.parse(encoded) }, deadline));
    text = result.content.map(part => part.text).join("\n") || JSON.stringify(result.structuredContent ?? null);
    if (Buffer.byteLength(text) > 32 * 1024) throw new Error("MCP result too large");
  } catch {
    check();
    throw new Error("MCP connector unavailable or read denied");
  } finally {
    await client.close();
  }
  check();
  return text;
}
