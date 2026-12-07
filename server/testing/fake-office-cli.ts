import { createServer, type ServerResponse } from "node:http";

export async function startFakeOfficeCli() {
  const calls: Array<{ app: string; args: string[] }> = [];
  let owner = "z00123456", loggedIn = false, receipt: unknown = { code: 200 }, agentReceipt = "✓ Task accepted — agent: fixture-agent, trace: fixture-trace\n", login: ServerResponse | undefined;
  const meeting = { subject: "Fixture review", meeting_id: "1201", start_time: "2026-12-02T09:00:00+08:00", end_time: "2026-12-02T10:00:00+08:00", content: "OFFICE_MEETING_VERIFIED" };
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(chunk); const { args } = JSON.parse(Buffer.concat(chunks).toString()); const app = req.url!.slice(1); calls.push({ app, args });
    if (args[0] === "auth" && args[1] === "login") { login = res; res.write("+--------+\n| █ ▄ █ |\n+--------+\n"); return; }
    if (args[0] === "auth") return res.end(loggedIn ? `UID: ${owner}\nUser Token: valid (expires in 1h)\n` : "User Token: expired");
    if (app === "weclaw") {
      if (args[0] === "whoami") return res.end(`┌────────────────────────┐\n│ User ID : ${owner} │\n└────────────────────────┘\n`);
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
  return { origin, calls, confirm() { loggedIn = true; login?.end("Login successful\n"); }, signedIn(value = true) { loggedIn = value; }, switchAccount(value: string) { owner = value; }, receipt(value: unknown) { receipt = value; }, agentReceipt(value: string) { agentReceipt = value; },
    async close() { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); },
  };
}
