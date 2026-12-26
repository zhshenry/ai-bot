import { z } from "zod";
import { RemoteMcpClient } from "../mcp-http.ts";
import { toolInputSchema, type DynamicPackage } from "./app-catalog.ts";
import { publicAppTransport } from "./app-origin.ts";

type AppMcp = Extract<DynamicPackage, { type: "mcp" }>;
const listing = z.object({
  tools: z.array(z.object({
    name: z.string(),
    description: z.string().optional(),
    inputSchema: z.record(z.string(), z.unknown()).optional(),
    annotations: z.object({ readOnlyHint: z.boolean().optional(), destructiveHint: z.boolean().optional() }).optional(),
  })),
  nextCursor: z.string().min(1).max(4096).optional(),
});
const answer = z.object({
  isError: z.literal(false).optional(),
  content: z.array(z.object({ type: z.literal("text"), text: z.string() })),
  structuredContent: z.record(z.string(), z.unknown()).optional(),
});

async function declaredTool(client: RemoteMcpClient, name: string, signal: AbortSignal, write: boolean) {
  let found = false;
  let cursor: string | undefined;
  const seen = new Set<string>();
  for (let page = 0; page < 8; page++) {
    const list = listing.parse(await client.request("tools/list", cursor ? { cursor } : {}, signal));
    for (const tool of list.tools) {
      if (tool.name !== name) continue;
      if (found || (!write && (tool.annotations?.readOnlyHint !== true || tool.annotations.destructiveHint === true))) return false;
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
  signal: AbortSignal, kind: "public" | "enterprise", approvedCapability?: string): Promise<string> {
  const { url, tools } = pkg.config;
  const endpoint = URL.parse(url);
  if (!endpoint || !(endpoint.protocol === "https:" || endpoint.protocol === "http:" && pkg.origins?.business.includes(endpoint.origin)) || endpoint.username || endpoint.password || url.includes("?") || url.includes("#")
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
  const request = kind === "public" ? publicAppTransport(url) : fetch;
  let denied = false;
  const write = pkg.capabilities?.some(c => c.id === approvedCapability && c.operation !== "read" && c.tools?.includes(tool)) ?? false;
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
      if (response.status === 401 || response.status === 403) denied = true;
      return response;
    },
  });
  let text: string;
  try {
    await client.initialize("AI Bot", deadline);
    if (!await declaredTool(client, tool, deadline, write)) throw new Error("MCP read denied");
    check();
    const result = answer.parse(await client.request("tools/call", { name: tool, arguments: JSON.parse(encoded) }, deadline));
    text = result.content.map(part => part.text).join("\n") || JSON.stringify(result.structuredContent ?? null);
    if (Buffer.byteLength(text) > 32 * 1024) throw new Error("MCP result too large");
  } catch {
    check();
    if (denied) throw Error("Account permission denied by the application");
    throw new Error("MCP connector unavailable or read denied");
  } finally {
    await client.close();
  }
  check();
  return text;
}

/**
 * Fetches verified inputSchema definitions from a legacy MCP server's tools/list for strictly authorized tool names only.
 * Never returns schemas for unauthorized or undeclared tools.
 */
export async function inspectAppMcpToolSchemas(
  pkg: AppMcp,
  authorizedToolNames: ReadonlySet<string>,
  valid: () => boolean,
  signal: AbortSignal,
  kind: "public" | "enterprise",
): Promise<Map<string, Record<string, unknown>>> {
  const schemas = new Map<string, Record<string, unknown>>();
  if (authorizedToolNames.size === 0) return schemas;
  const { url, tools } = pkg.config;
  const endpoint = URL.parse(url);
  if (!endpoint || !(endpoint.protocol === "https:" || endpoint.protocol === "http:" && pkg.origins?.business.includes(endpoint.origin)) || endpoint.username || endpoint.password || url.includes("?") || url.includes("#")) {
    return schemas;
  }
  const declaredNames = new Set(tools.map(t => t.name));
  const wanted = new Set([...authorizedToolNames].filter(name => declaredNames.has(name)));
  if (wanted.size === 0) return schemas;

  const deadline = AbortSignal.any([signal, AbortSignal.timeout(10_000)]);
  const check = () => {
    deadline.throwIfAborted();
    if (!valid()) throw new Error("MCP connector denied");
  };
  const request = kind === "public" ? publicAppTransport(url) : fetch;
  const client = new RemoteMcpClient({ url, type: "http", headers: {} }, {
    maxBytes: 256 * 1024,
    fetch: async (target, init) => {
      check();
      if (target !== url || !init?.signal || !["POST", "DELETE"].includes(init.method ?? "")) {
        throw new Error("Invalid MCP target");
      }
      const response = await request(url, {
        ...init,
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        signal: AbortSignal.any([deadline, init.signal]),
      });
      if (!valid() || deadline.aborted || response.redirected || (response.url && response.url !== endpoint.href)) {
        void response.body?.cancel().catch(() => {});
        throw new Error("Invalid MCP response");
      }
      return response;
    },
  });
  try {
    await client.initialize("AI Bot", deadline);
    let cursor: string | undefined;
    const seen = new Set<string>();
    for (let page = 0; page < 8; page++) {
      check();
      const list = listing.parse(await client.request("tools/list", cursor ? { cursor } : {}, deadline));
      for (const tool of list.tools) {
        if (!wanted.has(tool.name) || !tool.inputSchema || schemas.has(tool.name)) continue;
        const parsedSchema = toolInputSchema.safeParse(tool.inputSchema);
        if (parsedSchema.success) {
          schemas.set(tool.name, parsedSchema.data);
        }
      }
      cursor = list.nextCursor;
      if (!cursor || seen.has(cursor) || schemas.size === wanted.size) break;
      seen.add(cursor);
    }
  } finally {
    await client.close();
  }
  return schemas;
}
