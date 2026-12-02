import { createServer } from "node:http";
import { createHash, randomUUID } from "node:crypto";
import { GMAIL_MCP_PROTOCOL, GMAIL_MCP_SCOPES, GMAIL_MCP_URL } from "../../shared/gmail-mcp.ts";

export async function startFakeGmailMcp() {
  const codes = new Map<string, { redirect: string; challenge: string }>();
  const access = new Set<string>(), refresh = new Set<string>();
  const approvals = new Map<string, string>();
  const sent: Record<string, unknown>[] = [], calls: Array<{ method: string; params: Record<string, unknown> }> = [];
  const counts = { token: 0, refresh: 0, revoke: 0, denied: 0 };
  const tools = [
    { name: "get_message", description: "Read a fixture message", inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
    { name: "send_message", description: "Send a fixture message after explicit Google confirmation", inputSchema: { type: "object", properties: { to: { type: "string" }, subject: { type: "string" } }, required: ["to", "subject"] } },
  ];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, "http://127.0.0.1");
    const json = (body: unknown, status = 200) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    if (url.pathname.startsWith("/gmail/.well-known/oauth-protected-resource")) return json({ resource: GMAIL_MCP_URL, authorization_servers: ["https://accounts.google.com"], scopes_supported: GMAIL_MCP_SCOPES });
    if (url.pathname.startsWith("/accounts/.well-known/")) return json({ issuer: "https://accounts.google.com", authorization_endpoint: "https://accounts.google.com/o/oauth2/v2/auth", token_endpoint: "https://oauth2.googleapis.com/token", revocation_endpoint: "https://oauth2.googleapis.com/revoke", code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["client_secret_post", "client_secret_basic"] });
    if (url.pathname === "/accounts/o/oauth2/v2/auth") {
      if (url.searchParams.get("client_id") !== "fixture.apps.googleusercontent.com" || url.searchParams.get("access_type") !== "offline" || url.searchParams.get("prompt") !== "consent" || url.searchParams.get("code_challenge_method") !== "S256") return json({ error: "invalid fixture authorization" }, 400);
      const code = randomUUID(), redirect = url.searchParams.get("redirect_uri")!;
      codes.set(code, { redirect, challenge: url.searchParams.get("code_challenge")! });
      const callback = new URL(redirect); callback.searchParams.set("state", url.searchParams.get("state")!); callback.searchParams.set("code", code); callback.searchParams.set("iss", "https://accounts.google.com");
      res.writeHead(302, { location: callback.href }); res.end(); return;
    }
    let raw = ""; for await (const part of req) raw += part;
    if (url.pathname === "/oauth/token") {
      const body = new URLSearchParams(raw), basic = Buffer.from(req.headers.authorization?.replace(/^Basic /, "") ?? "", "base64").toString();
      if (basic !== "fixture.apps.googleusercontent.com:fixture-secret" && !(body.get("client_id") === "fixture.apps.googleusercontent.com" && body.get("client_secret") === "fixture-secret")) return json({ error: "invalid_client" }, 401);
      if (body.get("grant_type") === "refresh_token") {
        if (!refresh.has(body.get("refresh_token")!)) return json({ error: "invalid_grant" }, 400);
        counts.refresh += 1;
      } else {
        const code = codes.get(body.get("code")!); codes.delete(body.get("code")!);
        if (!code || code.redirect !== body.get("redirect_uri") || code.challenge !== createHash("sha256").update(body.get("code_verifier") ?? "").digest("base64url")) return json({ error: "invalid_grant" }, 400);
        counts.token += 1;
      }
      const token = `fixture-access-${randomUUID()}`, next = `fixture-refresh-${randomUUID()}`;
      access.add(token); refresh.add(next); return json({ access_token: token, refresh_token: next, token_type: "Bearer", expires_in: body.get("grant_type") === "refresh_token" ? 3600 : 1, scope: GMAIL_MCP_SCOPES.join(" ") });
    }
    if (url.pathname === "/oauth/revoke") { counts.revoke += 1; return json({}); }
    if (url.pathname !== "/gmail/mcp/v1") return json({ error: "unexpected fixture path" }, 404);
    const rpc = JSON.parse(raw), params = rpc.params ?? {}, meta = params._meta ?? {};
    const reply = (result: unknown) => json({ jsonrpc: "2.0", id: rpc.id, result });
    if (req.headers["mcp-protocol-version"] !== GMAIL_MCP_PROTOCOL || req.headers["mcp-method"] !== rpc.method || meta["io.modelcontextprotocol/protocolVersion"] !== GMAIL_MCP_PROTOCOL || (rpc.method === "tools/call" && req.headers["mcp-name"] !== params.name)) return json({ error: "stateless metadata missing" }, 400);
    calls.push({ method: rpc.method, params });
    if (rpc.method === "server/discover") return reply({ _meta: { "io.modelcontextprotocol/serverInfo": { name: "Gmail fixture", version: "1" } } });
    if (req.headers.authorization && !access.has(req.headers.authorization.replace(/^Bearer /, ""))) { res.setHeader("www-authenticate", 'Bearer resource_metadata="https://gmailmcp.googleapis.com/.well-known/oauth-protected-resource/mcp/v1"'); return json({ error: "expired fixture access token" }, 401); }
    if (rpc.method === "tools/list") return reply({ tools });
    if (!access.has(req.headers.authorization?.replace(/^Bearer /, "") ?? "")) { res.setHeader("www-authenticate", 'Bearer resource_metadata="https://gmailmcp.googleapis.com/.well-known/oauth-protected-resource/mcp/v1"'); return json({ error: "unauthenticated" }, 401); }
    if (rpc.method !== "tools/call") return json({ error: "unexpected fixture RPC" }, 400);
    if (params.name === "get_message") return reply({ resultType: "complete", content: [{ type: "text", text: "GMAIL_FIXTURE_MESSAGE: synthetic meeting notes" }] });
    if (params.name !== "send_message") return reply({ resultType: "complete", isError: true, content: [{ type: "text", text: "unknown fixture tool" }] });
    const binding = JSON.stringify([params.name, params.arguments]);
    if (!params.requestState) {
      const state = randomUUID(); approvals.set(state, binding);
      return reply({ resultType: "input_required", requestState: state, inputRequests: { approval_choice: { method: "elicitation/create", params: { mode: "form", message: `Recipient: ${params.arguments.to}\nSubject: ${params.arguments.subject}`, requestedSchema: { type: "object", required: ["approval_choice"], properties: { approval_choice: { type: "string", title: "Allow AI Bot to send this Gmail message?", enum: ["ALLOW_ONCE", "ALLOW_TOOL_ALWAYS", "DENY_ONCE"] } } } } } } });
    }
    const bound = approvals.get(params.requestState); approvals.delete(params.requestState);
    if (bound !== binding) return reply({ resultType: "complete", isError: true, content: [{ type: "text", text: "binding changed" }] });
    if (params.inputResponses?.approval_choice?.action !== "accept" || params.inputResponses.approval_choice.content?.approval_choice !== "ALLOW_ONCE") { counts.denied += 1; return reply({ resultType: "complete", isError: true, content: [{ type: "text", text: "UserDeniedAction" }] }); }
    sent.push(params.arguments); return reply({ resultType: "complete", content: [{ type: "text", text: "GMAIL_SENT_ONCE" }] });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return { origin, calls, sent, counts, close: () => new Promise<void>((resolve, reject) => { server.closeAllConnections(); server.close(error => error ? reject(error) : resolve()); }) };
}
