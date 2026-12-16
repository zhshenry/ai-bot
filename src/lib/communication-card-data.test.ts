import { describe, expect, it } from "vitest";
import { communicationQueries, communicationRecord, communicationRequest } from "@/testing/communication-cards";
import { communicationBatches, communicationDraft, communicationResults, isCommunicationActivity } from "./communication-card-data";
import { groupTranscript } from "./activity-runs";
import { roomActivityVisible } from "./room-activity";

describe("WeLink communication projection", () => {
  it("keeps every final mail recipient and exact body visible before confirmation", () => {
    expect(communicationDraft(communicationRequest("mail"))).toMatchObject({ direction: "draft", to: ["li.ming@example.com"], cc: ["review@example.com"], bcc: ["archive@example.com"], subject: "项目进展同步" });
  });
  it("recognizes generic permission envelopes without guessing another provider", () => {
    const row = communicationRequest("message");
    row.card!.title = row.card!.tool!; row.card!.tool = "tool";
    expect(communicationDraft(row)?.to).toEqual(["li.ming"]);
    row.card!.title = "mcp__other__WELINK_WRITE";
    expect(communicationDraft(row)).toBeUndefined();
  });
  it("falls back for extra send flags and unknown mail fields rather than hiding them", () => {
    for (const kind of ["message", "mail"] as const) {
      const row = communicationRequest(kind), input = JSON.parse(row.card!.subtitle);
      if (kind === "message") input.args.push("--file", "private.txt"); else input.attachments = ["private.txt"];
      row.card!.subtitle = JSON.stringify(input);
      expect(communicationDraft(row)).toBeUndefined();
    }
  });
  it("decodes chat result wrappers and native structured addresses", () => {
    const row = communicationRecord("mail"); row.tool!.output = JSON.stringify({ ok: true, result: row.tool!.output });
    expect(communicationResults(row)[0]).toMatchObject({ kind: "mail", from: "陈晨 · chen.chen@example.com", to: ["li.ming@example.com"] });
  });
  it.each(["welink_welink_read", "call_tool"])("recognizes the actual Pi tool wire name %s", name => {
    const row = communicationRecord("message"), args = JSON.parse(row.tool!.input!);
    row.tool!.name = name;
    if (name === "call_tool") row.tool!.input = JSON.stringify({ name: "welink_welink_read", arguments: args });
    expect(isCommunicationActivity(row)).toBe(true); expect(communicationResults(row)[0].from).toBe("李明");
  });
  it("does not project another server reached through tool discovery", () => {
    const row = communicationRecord("message"); row.tool!.name = "call_tool";
    row.tool!.input = JSON.stringify({ name: "other_welink_read", arguments: JSON.parse(row.tool!.input!) });
    expect(isCommunicationActivity(row)).toBe(false); expect(communicationResults(row)).toEqual([]);
  });
  it("does not project errors, clipped fragments, unrelated tools or partial tool transport", () => {
    const row = communicationRecord("mail");
    for (const tool of [{ ...row.tool!, ok: false }, { ...row.tool!, clipped: true }, { ...row.tool!, partial: true }, { ...row.tool!, name: "mcp__other__WELINK_MAIL_GET_MESSAGE" }, { ...row.tool!, output: '{"kind":"welink-mail-message"' }]) {
      expect(communicationResults({ ...row, tool })).toEqual([]);
    }
  });
  it("marks mail previews and subsequent body segments as incomplete", () => {
    const row = communicationRecord("mail"), original = JSON.parse(row.tool!.output!);
    row.tool!.output = JSON.stringify({ kind: "welink-mail-messages", items: [{ ...original, preview: "excerpt" }] });
    expect(communicationResults(row)[0].partial).toBe(true);
    row.tool!.output = JSON.stringify({ ...original, offset: 3000 });
    expect(communicationResults(row)[0].partial).toBe(true);
  });
  it("keeps read cards outside folded working steps in personal and group chats", () => {
    const row = { ...communicationRecord("message"), turnId: "turn" };
    expect(isCommunicationActivity(row)).toBe(true);
    expect(roomActivityVisible(row, false)).toBe(true);
    const terminal = { ...row, id: "terminal", kind: "text" as const, tool: undefined, text: "Done", turnTerminal: true };
    expect(groupTranscript([row, terminal]).map(item => item.kind)).toEqual(["message", "message"]);
  });
});

it("combines query steps only in the same turn, stopping at approvals and separating accounts", () => {
  const queries = communicationQueries();
  const other = { ...queries[0], id: "other", turnId: "other" };
  const draft = communicationRequest("message");
  expect(groupTranscript([...queries, other, draft, { ...queries[1], id: "next" }])).toMatchObject([
    { queries }, { message: other }, { message: draft }, { message: { id: "next" } },
  ]);
  const copy = (id: string, accountKey?: string) => ({ ...queries[1], id, tool: { ...queries[1].tool!,
    output: JSON.stringify({ ...JSON.parse(queries[1].tool!.output!), accountKey }) } });
  const batches = communicationBatches([...queries, copy("repeat", "fixture"), copy("second", "second"), copy("old1"), copy("old2"), ...communicationQueries(true)]);
  expect(batches.map(batch => batch.groups.length)).toEqual([5, 1, 1, 1, 1]);
  expect(batches[0].groups.map(group => group.length)).toEqual([3, 12, 1, 1, 1]);
  expect(batches[0].checked.size).toBe(6);
  expect(batches[0].reasons).toEqual(["more-messages"]);
  expect(batches[4].groups[0].map(item => item.messageId)).toEqual(["original", "reply"]);
});
it("deduplicates mail by ref even without conversation data and marks self only for a verified mailbox", () => {
  const [list] = communicationQueries(true);
  const output = JSON.parse(list.tool!.output!);
  const detail = communicationRecord("mail");
  const mail = { ...output.items[0], accountKey: "account", kind: "welink-mail-message", conversationId: undefined,
    text: "Full text", mailbox: "me@example.test", from: { address: "me@example.test" } };
  list.tool!.output = JSON.stringify({ ...output, accountKey: mail.accountKey });
  detail.tool!.output = JSON.stringify(mail);
  expect(communicationBatches([list, detail])[0].groups).toMatchObject([[{}, { text: "Full text", isSelf: false }]]);
  detail.tool!.output = JSON.stringify({ ...mail, mailboxVerified: true });
  expect(communicationBatches([detail, list])[0].groups).toMatchObject([[{}, { text: "Full text", isSelf: true }]]);
  detail.tool!.output = JSON.stringify({ ...mail, nextOffset: 9 });
  expect(communicationBatches([list, detail])[0].groups).toMatchObject([[{}, { text: "Full text", partial: true }]]);
});

it("never merges emails just because the subject matches", () => {
  const [row] = communicationQueries(true);
  const output = JSON.parse(row.tool!.output!);
  output.items.push({ ...output.items[0], id: "different", conversationId: "another" }, { ...output.items[0], id: "legacy", conversationId: undefined });
  row.tool!.output = JSON.stringify(output);
  expect(communicationBatches([row])[0].groups).toHaveLength(3);
});

it("counts checked conversations independently from candidates and closes gaps on the last page", () => {
  const [empty, hit] = communicationQueries();
  const output = JSON.parse(hit.tool!.output!);
  const withResult = (id: string, value: object) => ({ ...hit, id, tool: { ...hit.tool!, output: JSON.stringify({ accountKey: "fixture", ...value }) } });
  const recent = withResult("recent", { kind: "welink-conversations", items: [{ id: "0" }, { id: "1" }, { id: "2" }], coverage: { complete: false, reason: "recent-list-only" } });
  const page = withResult("page", { ...output, queryId: "a", coverage: { complete: false, reason: "more-messages" } });
  const last = withResult("last", { ...output, queryId: "a", coverage: { complete: true } });
  const [batch] = communicationBatches([recent, empty, page, last]);
  expect([batch.contacts.size, batch.checked.size, batch.groups.length]).toEqual([3, 2, 1]);
  expect(batch.reasons).toEqual(["recent-list-only"]);
});
