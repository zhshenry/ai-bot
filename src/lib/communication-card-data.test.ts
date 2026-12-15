import { describe, expect, it } from "vitest";
import { communicationRecord, communicationRequest } from "@/testing/communication-cards";
import { communicationDraft, communicationResults, isCommunicationActivity } from "./communication-card-data";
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
