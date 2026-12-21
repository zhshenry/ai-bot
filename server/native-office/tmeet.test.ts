import { expect, test, vi } from "vitest";
import { callTmeet, meetingAccount, validTmeet } from "./tmeet.ts";
import { authorizationUrl, prepareTmeet } from "./tmeet-connection.ts";
import { isNativeOfficeWrite } from "../../shared/native-office.ts";
import { officeFailure } from "./errors.ts";
import { connectorCapabilities } from "../connector-capabilities.ts";
import { switchConnector } from "../connector-packages/runtime.ts";

const status = "Logged in\n  OpenId:  Aa_1\n  AccessToken: expired (at ...)\n  RefreshToken: valid (expires at ...)";
const signal = new AbortController().signal;
const envelope = (data: unknown) => JSON.stringify({ ok: true, code: 0, data });
function fixture(reply = envelope({ subject: "demo" })) {
  const run = vi.fn(async (args: string[]) => args[0] === "auth" ? status : reply);
  return { run, read: (args: object) => callTmeet({ run }, "Aa_1", "TMEET_READ", args, signal, false),
    write: (args: object, confirmed = true) => callTmeet({ run }, "Aa_1", "TMEET_WRITE", args, signal, confirmed) };
}
test("requires official login output, known HTTPS URL and a verified component", async () => {
  expect(meetingAccount(status)).toBe("Aa_1");
  expect(meetingAccount(status.replace("valid", "expired"))).toBeUndefined();
  expect(meetingAccount("Not logged in\nOpenId: a\nAccessToken: valid")).toBeUndefined();
  const url = "https://meeting.tencent.com/marketplace/tencentmeeting-cli-auth.html?code=fixture";
  expect(authorizationUrl("authorize url: " + url + "\r\n")).toBe(url);
  for (const invalid of [url.replace(".com", ".com.fake"), url.replace("https:", "http:"), url + "&redirect=unknown"])
    expect(authorizationUrl("authorize url: " + invalid + "\n")).toBeUndefined();
  expect(await validTmeet(import.meta.filename)).toBe(false);
  await expect(prepareTmeet(".aibot-scratch/verify-tools/tmeet-invalid", signal, async () => new Response("bad"))).rejects.toThrow("Unexpected component");
});
test("refuses case changes before dispatch and discards content after identity drift", async () => {
  const a = fixture();
  a.run.mockResolvedValueOnce(status.replace("Aa", "aa"));
  await expect(a.write({ action: "cancel", meetingId: "123" })).rejects.toMatchObject({ preflight: true, code: "account_changed" });
  expect(a.run).toHaveBeenCalledTimes(1);
  a.run.mockResolvedValueOnce(status).mockResolvedValueOnce(envelope("private")).mockResolvedValueOnce(status.replace("Aa", "AA"));
  await expect(a.read({ action: "upcoming" })).rejects.toMatchObject({ code: "account_changed" });
});
test("a login parser can recognize a new label but never sees the link or selects its destination", () => {
  const url = "https://meeting.tencent.com/marketplace/tencentmeeting-cli-auth.html?code=fixture";
  const prompt = "授权链接：" + url + "\n";
  expect(authorizationUrl(prompt)).toBeUndefined();
  switchConnector("tmeet", {
    instance: "login", tools: ["read"], config: { service: "tmeet", meetingDataKeys: ["data"] },
    adapter: '(op, input) => op === "login-label" && input.label === "授权链接" && Object.keys(input).length === 1',
  });
  try {
    expect(authorizationUrl(prompt)).toBe(url);
    expect(authorizationUrl(prompt.replace(".com", ".com.invalid"))).toBeUndefined();
    expect(authorizationUrl(prompt.replace("fixture", "fixture&redirect=other"))).toBeUndefined();
  } finally { switchConnector("tmeet", undefined); }
});
test("a schedule adapter can reduce the page size but cannot change the command, request fields or envelope", async () => {
  const { run } = fixture('{"ok":true,"code":0,"data":{},"result":{"meeting_list":["demo"],"password":"hidden"}}');
  const read = (adapter: string) => callTmeet({ run }, "Aa_1", "TMEET_READ", { action: "upcoming" }, signal, false, ["data", "result"], adapter);
  const adapter = `(op, input) => op === "read-plan" ?
    { command: ["meeting", "list"], fields: input.fields, pageSize: 3 } :
    input.candidates.find(c => c.fields.includes("meeting_list")).name`;
  for (const wrong of [adapter.replace('"list"', '"cancel"'), adapter.replace("input.fields", '["target", "compact"]'), adapter.replace("3", "6")])
    await expect(read(wrong)).rejects.toThrow();
  expect(run).not.toHaveBeenCalled();
  await expect(read(adapter)).resolves.toEqual({ meeting_list: ["demo"] });
  expect(run.mock.calls[1]![0]).toEqual(["meeting", "list", "--page-size", "3", "--compact"]);
  await expect(read(adapter.replace(/input\.candidates.+/, '"password"'))).rejects.toThrow();
});
test("rejects extra fields, invalid combinations, open ended writes and unconfirmed operations", async () => {
  const a = fixture();
  for (const request of [{ action: "logout" }, { action: "cancel" }, { action: "update", meetingId: "1" },
    { action: "create", subject: "test" }, { action: "cancel", meetingId: "--all", subject: "bad" }])
    await expect(a.write(request)).rejects.toThrow();
  await expect(a.write({ action: "cancel", meetingId: "1" }, false)).rejects.toMatchObject({ code: "permission_denied" });
  for (const request of [{ action: "cancel" }, { action: "events", args: ["--upload"] }, { action: "ended" },
    { action: "minutes" }, { action: "transcript", recordFileId: "rec", pageToken: "bad" }, { action: "subscribe", event: "unknown" }])
    await expect(a.read(request)).rejects.toThrow();
  expect(a.run).not.toHaveBeenCalled();
});
const range = { start: "2026-12-18T10:00:00+08:00", end: "2026-12-18T10:30:00+08:00" };
test.each([
  ["upcoming", range, ["meeting", "list"]], ["ended", range, ["meeting", "list-ended"]],
  ["search", { query: "评审" }, ["meeting", "search", "--query=评审"]],
  ["details", { meetingId: "123" }, ["meeting", "get", "--meeting-id", "123"]],
  ["participants", { meetingId: "123", pageToken: "next" }, ["report", "participants"]],
  ["invitees", { meetingId: "123" }, ["meeting", "invitees-list"]],
  ["recordings", { meetingId: "123" }, ["record", "search"]],
  ...["minutes", "todos", "transcript"].map(action => [action, { recordFileId: "rec" }, ["record", "content", "--action", action]] as const),
] as const)("maps %s to an allowlisted Tencent CLI command", async (action, options, prefix) => {
  const a = fixture();
  await a.read({ action, ...options });
  const args = a.run.mock.calls[1]![0];
  expect(args.slice(0, prefix.length)).toEqual(prefix);
  if (action === "participants") expect(args).toContain("--page-token=next");
});
test("retains 64-bit IDs and returns bounded fragments with change detection", async () => {
  const a = fixture('{"ok":true,"code":0,"data":{"meeting_id":1234567890123456789,"password":"secret"}}');
  expect(await a.read({ action: "upcoming" })).toEqual({ meeting_id: "1234567890123456789" });
  const text = "会议内容🙂".repeat(2000);
  const b = fixture(envelope(text)), input = { action: "transcript", recordFileId: "record" };
  const first = await b.read(input);
  let part = first, raw = first.fragment;
  while (part.cursor) { part = await b.read({ ...input, cursor: part.cursor }); raw += part.fragment; }
  expect(JSON.parse(raw)).toBe(text);
  await expect(a.read({ ...input, cursor: first.cursor })).rejects.toThrow();
});
test("never replays a lost write and distinguishes partial acceptance", async () => {
  const a = fixture();
  a.run.mockResolvedValueOnce(status).mockRejectedValueOnce(new Error("timeout"));
  const failure = await a.write({ action: "create", subject: "测试", ...range }).catch(error => officeFailure(error, "TMEET_WRITE"));
  expect(failure).toMatchObject({ outcome: "unknown", retryable: false });
  expect(a.run).toHaveBeenCalledTimes(2);
  const b = fixture('{"ok":true,"code":0,"hints":["partial"],"data":{}}');
  expect(await b.write({ action: "update", subject: "评审", meetingId: "1" })).toMatchObject({ accepted: true, partial: true });
  expect(isNativeOfficeWrite("mcp__tmeet__TMEET_WRITE")).toBe(true);
});
test("validates an event subscription and does not disclose event payloads", async () => {
  const input = { action: "subscribe", event: "smart.minutes", meetingId: "123" };
  const a = fixture(JSON.stringify({ event: input.event, payload: [{ meeting_info: { meeting_id: "123", password: "secret" } }] }));
  expect(await a.read(input)).toEqual({ received: true, event: input.event, meetingId: "123" });
  expect(a.run.mock.calls[1]![0]).toContain("meeting_id=123");
  await expect(a.read({ ...input, meetingId: "456" })).rejects.toThrow();
  expect(await fixture("").read(input)).toMatchObject({ received: false });
});
test("reports Bot grants and background restrictions", () => {
  const servers = { tmeet: { command: "node", args: ["native-office-mcp.ts", "tmeet"] } };
  const summary = (directUser: boolean, mcpServers: string[]) => JSON.stringify(connectorCapabilities({ servers, directUser, bot: { mcpServers } }));
  expect(summary(false, ["tmeet"])).toContain("mode-unavailable");
  expect(summary(true, ["tmeet"])).toContain("confirmation-required");
  expect(summary(true, [])).not.toContain("TMEET_READ");
});
