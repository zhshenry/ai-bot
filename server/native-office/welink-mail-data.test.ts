import { expect, test } from "vitest";
import { assertMailProcess, mailProcess, mailSubmission, parseMailList, parseMailDetail, parseMailFolders } from "./welink-mail-data.ts";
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
const warning = "[WARN] Rate limited (HTTP 429), retry 1/3 after 1000ms";
test("1.0.16 displayName folders normalize without dropping the hierarchy or breaking legacy fields", () => {
  const rows = Array.from({ length: 77 }, (_, i) => ({ folderId: "id-" + i, displayName: "邮件" + i, folderClass: "IPF.Note",
    parentFolderId: "parent", childFolderCount: 2, totalCount: 5, unreadCount: 0, changeKey: "version" }));
  const folders = parseMailFolders(rows);
  expect(folders).toHaveLength(77);
  expect(folders[0]).toMatchObject({ name: "邮件0", parentFolderId: "parent", childFolderCount: 2, totalCount: 5, unreadCount: 0, changeKey: "version", folderClass: "IPF.Note" });
  expect(parseMailFolders([{ folderId: "id", name: "Inbox" }])).toEqual([{ folderId: "id", name: "Inbox" }]);
  expect(() => parseMailFolders([{ displayName: "No ID" }])).toThrow("unsupported_output");
});
test("a completed read tolerates only recognized retry diagnostics and treats quoted diagnostics as data", () => {
  const content = { itemId: "id", subject: "EWS client not initialized", body: "EWS client not initialized" };
  expect(parseMailList(mailProcess(result(JSON.stringify([content]), { stderr: warning }))).messages[0]?.subject).toBe(content.subject);
  expect(parseMailDetail(mailProcess(result(JSON.stringify(content), { stderr: warning + "\r\n" + warning.replace("1/3", "2/3") })), "id").text).toBe(content.body);
  expect(() => mailProcess(result("not JSON", { stderr: warning }))).toThrow();
  expect(() => mailProcess(result('{"code":429}', { stderr: warning }))).toThrow();
  expect(() => mailProcess(result("[]", { stderr: warning, exitCode: 1 }))).toThrow();
  expect(() => mailProcess(result("[]", { stderr: warning, truncated: true }))).toThrow();
  for (const stderr of [warning + " extra", warning + "\nERROR: failed", warning + "\nunknown", warning.replace("1/3", "4/3")]) {
    expect(() => mailProcess(result("[]", { stderr }))).toThrow();
  }
  expect(() => mailProcess(result('{"code":0,"resultCode":403,"data":[]}', { stderr: warning }))).toThrow("business_error");
  expect(() => assertMailProcess(result("Attachment downloaded", { stderr: warning }))).toThrow("unsupported_diagnostics");
  expect(mailSubmission(result("Mail sent successfully", { stderr: warning }))).toBe("unknown");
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
