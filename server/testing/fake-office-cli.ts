import { createServer, type ServerResponse } from "node:http";

export async function startFakeOfficeCli() {
  const calls: Array<{ app: string; args: string[] }> = [];
  let owner = "z00123456", loggedIn = false, receipt: unknown = { code: 200 }, agentReceipt = "✓ Task accepted — agent: fixture-agent, trace: fixture-trace\n", login: ServerResponse | undefined;
  const meeting = { subject: "Fixture review", meeting_id: "1201", start_time: "2026-12-02T09:00:00+08:00", end_time: "2026-12-02T10:00:00+08:00", content: "OFFICE_MEETING_VERIFIED" };
  const native = { status: "idle", env: "pro", events: false, holdMessages: false, opened: 0, closed: 0, calls: [] as Array<{ method: string; path: string; body?: unknown }>, sessions: [{ id: "ses_fixture", title: "Fixture", directory: "C:/fixture" }], messages: [{ info: { id: "msg_fixture", sessionID: "ses_fixture", role: "user", time: { created: 1 } }, parts: [{ type: "text", text: "FIXTURE_NATIVE_TEXT" }] }] };
  const streams = new Set<ServerResponse>();
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(chunk);
    const url = new URL(req.url!, "http://127.0.0.1"), path = url.pathname;
    const reply = (value: unknown) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(value)); };
    if (path === "/v1/health") return reply({ service: "agent-bridge", userId: owner, env: native.env });
    if (path === "/v1/agents/fixture-agent/chat") {
      const body = JSON.parse(Buffer.concat(chunks).toString()); native.calls.push({ method: req.method!, path, body });
      if (body.requestContext?.trigger !== "interactive" || body.requestContext?.channel !== "dm") { res.statusCode = 400; return reply({ error: "requestContext is required" }); }
      return reply({ ok: true, agent_id: "fixture-agent", session_id: "ses_fixture", trace_id: body.trace_id });
    }
    if (path.startsWith("/v1/opencode/db/sessions/")) { if (!native.holdMessages) reply(native.messages); return; }
    if (path === "/doc") return reply({ paths: { "/session": { get: {}, post: {} }, "/session/status": { get: {} }, "/session/{sessionID}/message": { get: {} }, "/session/{sessionID}/prompt_async": { post: {} }, "/session/{sessionID}/abort": { post: {} }, ...(native.events ? { "/event": { get: {} } } : {}) } });
    if (path === "/event") { native.opened++; streams.add(res); res.writeHead(200, { "content-type": "text/event-stream" }); res.write(": owned fixture\n\n"); res.once("close", () => { native.closed++; streams.delete(res); }); return; }
    if (path.startsWith("/session")) {
      const raw = Buffer.concat(chunks).toString(), body = raw ? JSON.parse(raw) : undefined;
      native.calls.push({ method: req.method!, path, ...(body ? { body } : {}) });
      if (path === "/session/status") return reply(Object.fromEntries(native.sessions.map(session => [session.id, { type: native.status }])));
      if (path === "/session") { if (req.method === "GET") return reply(native.sessions); const session = { id: `ses_created${native.sessions.length}`, title: body.title, directory: url.searchParams.get("directory")! }; native.sessions.push(session); return reply(session); }
      if (path.endsWith("/message")) { if (!native.holdMessages) reply(native.messages); return; }
      if (path.endsWith("/prompt_async")) { res.statusCode = 204; return res.end(); }
      if (path.endsWith("/abort")) { native.status = "idle"; return reply(true); }
      res.statusCode = 404; return res.end();
    }
    if (req.method === "GET") { res.statusCode = 404; return res.end(); }
    const { args } = JSON.parse(Buffer.concat(chunks).toString()); const app = path.slice(1); calls.push({ app, args });
    if (args[0] === "auth" && args[1] === "login") { login = res; res.write("+--------+\n| █ ▄ █ |\n+--------+\n"); return; }
    if (args[0] === "auth") return res.end(loggedIn ? `UID: ${owner}\nUser Token: valid (expires in 1h)\n` : "User Token: expired");
    if (app === "weclaw") {
      if (args[0] === "whoami") return res.end(`┌────────────────────────┐\n│ User ID : ${owner} │\n│ Env : ${native.env} │\n└────────────────────────┘\n`);
      if (args[0] === "agent" && args[1] === "models") return res.end(JSON.stringify({ providers: [{ id: "fixture", name: "Fixture", models: ["fixture:tiny"] }] }));
      if (args[0] === "agent" && args[1] === "task") return res.end(agentReceipt);
      const answer = args[1] === "search-content" ? [meeting] : { ...meeting, segments: [{ text: "OFFICE_TRANSCRIPT_VERIFIED", timestamp: "00:20" }] };
      return res.end(JSON.stringify({ status: "success", answer: JSON.stringify(answer) }));
    }
    if (args[0] === "mail" && args[1] === "list") return res.end(JSON.stringify({ code: 200, data: [{ itemId: "fixture-mail", subject: "OFFICE_MAIL_RESULT" }] }));
    res.end(JSON.stringify(receipt));
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}`;
  return { origin, calls, native, emit(event: unknown) { for (const stream of streams) stream.write(`data: ${JSON.stringify(event)}\n\n`); }, confirm() { loggedIn = true; login?.end("Login successful\n"); }, signedIn(value = true) { loggedIn = value; }, switchAccount(value: string) { owner = value; }, receipt(value: unknown) { receipt = value; }, agentReceipt(value: string) { agentReceipt = value; },
    async close() { for (const stream of streams) stream.end(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); },
  };
}
