import { createServer } from "node:http";
import { writeFileSync } from "node:fs";

export async function startWelinkMailFixture() {
  const state = { account: "fixtureowner", send: "success", stderr: "", expireNextRead: false, expired: false, renewals: 0, calls: [] as string[][] };
  const rows = Array.from({ length: 25 }, (_, index) => ({ itemId: `fixture-mail-${index}`, subject: `Fixture subject ${index}`, dateTimeReceived: new Date(Date.UTC(2026, 11, 15) - index * 1000).toISOString(), isRead: false }));
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(chunk);
    const { args, capture } = JSON.parse(Buffer.concat(chunks).toString()) as { args: string[]; capture?: boolean };
    if (args[0] === "auth") return response.end(`UID: ${state.account}\nUser Token: ${state.expired ? "EXPIRED\nHint: Token will auto-refresh on next command." : "valid (expires in 1h)"}\n`);
    if (args[0] === "im" && args[1] === "query-recent-conversation") { state.expired = false; state.renewals++; return response.end("{}"); }
    if (args[0] !== "mail") return response.end("{}");
    state.calls.push(args);
    const flag = (name: string) => args.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
    let stdout: string;
    if (args[1] === "list") stdout = JSON.stringify(rows.slice(Number(flag("offset")), Number(flag("offset")) + Number(flag("max"))));
    else if (args[1] === "get") stdout = JSON.stringify({ ...rows.find(row => row.itemId === flag("item-id")), body: "FIXTURE_ONLY_MAIL_BODY_" + "正文".repeat(2000), attachments: [{ attachmentId: "fixture-attachment", name: "fixture.txt", size: 4 }] });
    else if (args[1] === "send") stdout = state.send === "success" ? "Mail sent successfully" : "Submission outcome unavailable";
    else if (args[1] === "attachment") { writeFileSync(flag("path")!, "test"); stdout = "Attachment downloaded"; }
    else if (args[1] === "folders") stdout = JSON.stringify([{ FolderId: "fixture-folder", Name: "Inbox", Total: rows.length, Unread: rows.length }]);
    else { response.statusCode = 400; return response.end("Unsupported fixture command"); }
    if (state.expireNextRead && args[1] === "list") { state.expireNextRead = false; state.expired = true; stdout = JSON.stringify({ code: 401, message: "token expired" }); }
    if (capture) { response.setHeader("x-aibot-office-process", "1"); return response.end(JSON.stringify({ stdout, stderr: state.stderr, exitCode: 0, started: true, timedOut: false, cancelled: false, truncated: false })); }
    response.end(stdout);
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  return { state, origin: `http://127.0.0.1:${(server.address() as { port: number }).port}`, async close() { server.closeAllConnections(); await new Promise<void>(done => server.close(() => done())); } };
}
