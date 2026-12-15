import { expect, test } from "vitest";
import { mailProcess, mailSubmission, parseMailList, parseMailDetail, parseMailFolders } from "./welink-mail-data.ts";
import type { OfficeProcessResult } from "./cli.ts";

const result = (stdout: string, extra: Partial<OfficeProcessResult> = {}): OfficeProcessResult => ({ stdout, stderr: "", exitCode: 0, started: true, timedOut: false, cancelled: false, truncated: false, ...extra });
test.each(["stdout", "stderr"] as const)("exit zero cannot hide a business error in %s", stream => {
  expect(() => mailProcess({ ...result("[]"), [stream]: JSON.stringify({ code: 400, message: "PRIVATE_CREDENTIAL" }) })).toThrow("business_error");
});
test.each(["EWS client not initialized. Please run mail autodiscover --email first.", "Name Total Unread FolderId", "", "Mail sent successfully"])("unsupported reading output is not an empty mailbox: %s", stdout => {
  expect(() => mailProcess(result(stdout))).toThrow();
});
test("fixed empty output and qualified JSON envelopes remain distinct from failures", () => {
  expect(mailProcess(result(" No messages found.\r\n"))).toEqual([]);
  expect(parseMailList(mailProcess(result('{"code":200,"data":[{"itemId":"native-a","subject":"A"}]}'))).messages).toMatchObject([{ itemId: "native-a", subject: "A" }]);
  expect(() => parseMailList({ messages: [] })).toThrow("unsupported_output");
});
test("unverified diagnostics are not silently discarded on an otherwise valid read", () => {
  expect(() => mailProcess(result("[]", { stderr: "诊断：业务请求失败" }))).toThrow("unsupported_diagnostics");
});
test.each([{ exitCode: 109 }, { timedOut: true }, { cancelled: true }, { truncated: true }, { started: false }])("process failure is never accepted as an empty result", fields => {
  expect(() => mailProcess(result("[]", fields))).toThrow();
});
test("detail verifies the selected native item and requests text semantics", () => {
  const value = { itemId: "native-a", body: { content: "Plain", bodyType: "Text" }, attachments: [{ attachmentId: "att-a", name: "a.txt", size: 4 }] };
  expect(parseMailDetail(value, "native-a")).toMatchObject({ text: "Plain", attachments: [{ name: "a.txt" }] });
  expect(() => parseMailDetail(value, "native-b")).toThrow("unsupported_output");
  expect(() => parseMailDetail({ ...value, body: { content: "<img src='https://example.test'>", bodyType: "HTML" } }, "native-a")).toThrow("unsupported_output");
});
test("reported folder fields are normalized without inventing unknown totals", () => {
  expect(parseMailFolders([{ FolderId: "folder-a", Name: "Inbox", Total: 5, Unread: 2 }])).toEqual([{ folderId: "folder-a", name: "Inbox", totalCount: 5, unreadCount: 2 }]);
  expect(() => parseMailFolders([{ name: "Unknown" }])).toThrow("unsupported_output");
});
test("the exact success line means CLI-reported success, never delivery", () => {
  expect(mailSubmission(result("Mail sent successfully\r\n"))).toBe("cli-reported-success");
  for (const value of [result("Mail sent successfully", { stderr: '{"code":400}' }), result('{"ok":true}'), result("Mail sent successfully", { timedOut: true }), result("Mail sent successfully", { exitCode: 1 }), result("Mail sent successfully\nOther output")]) expect(mailSubmission(value)).toBe("unknown");
});
