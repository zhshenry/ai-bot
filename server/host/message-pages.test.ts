import { describe, expect, it } from "vitest";

import type { Message } from "../store.ts";
import { pageMessage, messagePages, TOOL_OUTPUT_PREVIEW } from "./message-pages.ts";

const step = (output: string | undefined, extra: Partial<Message> = {}): Message => ({
  id: "m1", role: "bot", kind: "activity", at: 1, text: "", turnId: "t1",
  tool: { name: "Read", ok: true, summary: "read notes.md", input: JSON.stringify({ path: "notes.md", text: "x".repeat(5_000) }), output },
  ...extra,
} as Message);

describe("pageMessage", () => {
  it("keeps folder aliases local to each product without leaking paths or merging namesakes", () => {
    const source = (application: string, paths: string[]) => ({
      application, complete: true, observedAt: "2026-12-28T12:30:00Z",
      sessions: paths.map(project => ({ project, state: "idle", evidence: "original-runtime" })),
    });
    const output = JSON.stringify({ coverage: { complete: true }, sources: [
      source("codex", ["C:/a/demo", "D:/b/demo", "E:/c/demo (2)"]),
      source("codex-desktop", ["C:\\a\\demo\\"]),
      source("claude", ["D:/b/demo"]),
    ] });
    const get = (application: string) => {
      const input = JSON.stringify({ action: "overview", application });
      const page = pageMessage(step(output, { tool: { name: "coding_threads", input, output, ok: true } })) as Message;
      return page.tool?.codexOverview?.sources.map(item => item.sessions.map(row => row.project));
    };
    const folders = get("all")!;
    expect(new Set(folders[0]).size).toBe(3);
    expect(folders.slice(1)).toEqual([["demo"], ["demo"]]);
    expect(JSON.stringify(folders)).not.toMatch(/[\\/]/);
    expect(get("claude")).toEqual([["demo"]]);
    expect(get("unsupported")).toBeUndefined();
  });

  it.each(["codex_threads", "coding_threads"])("projects short and clipped %s snapshots before paging without changing history", name => {
    const input = JSON.stringify({ action: "overview", application: "all" });
    const row = { title: "Compile", project: "C:/private/project", state: "running", evidence: "shared-local-server", threadId: "private-id" };
    const source = { application: "codex", observedAt: "2026-12-28T12:30:00Z", complete: true, sessions: [{ ...row,
      children: [{ ...row, state: "waitingForUser" }] }], unattachedChildren: [{ ...row, evidence: "saved-history" }] };
    for (const padding of ["", "x".repeat(2400)]) {
      const output = JSON.stringify({ padding, coverage: { complete: true }, sources: [source, { application: "grok" }] });
      const original = step(output, { tool: { name, input, output, ok: true } });
      const page = pageMessage(original) as Message;
      const snapshot = page.tool?.codexOverview;
      expect(snapshot).toEqual({ partial: true, sources: [{ application: "codex", observedAt: source.observedAt, complete: true,
        sessions: [{ title: "Compile", project: "project", state: "running", children: [{ title: "Compile", project: "project", state: "waitingForUser" }] }],
        unattachedChildren: [{ title: "Compile", project: "project", state: "unknown" }] }] });
      expect(page.tool?.output).toEqual(output.slice(0, TOOL_OUTPUT_PREVIEW));
      expect(page.tool).not.toHaveProperty("applicationReceipt");
      const pageRows = () => ({ messages: [original], activeLeafId: original.id, hasMore: false });
      const history = messagePages({ messagesFor: () => [original], activeLeaf: () => original.id, messagesBefore: pageRows, messagesTail: pageRows });
      expect(history.messagePage("thread", undefined).messages[0]).toMatchObject({ tool: { output, codexOverview: snapshot } });
      expect(history.messagePage("thread", 1).messages[0]).toEqual(page);
      expect(history.messagePageBefore("thread", "later", 1)?.messages[0]).toEqual(page);
      expect(original.tool).not.toHaveProperty("codexOverview");
    }
  });

  it("leaves invalid, unauthorized and unrelated tool rows alone", () => {
    const source = { application: "codex", observedAt: "2026-12-28T12:30:00Z", complete: false, sessions: [] };
    const tool = { name: "codex_threads", input: JSON.stringify({ action: "overview", application: "codex" }), ok: true,
      output: JSON.stringify({ sources: [source] }) };
    for (const change of [{ ok: false }, { name: "run_cli" }, { output: "{" }, { input: "{}" },
      { input: JSON.stringify({ action: "overview", application: "codex-desktop" }) }, { output: JSON.stringify({ sources: [source, source] }) }]) {
      const row = step("", { tool: { ...tool, ...change } });
      expect(pageMessage(row)).toBe(row);
    }
  });

  it("leaves a step whose output fits the preview exactly as stored", () => {
    for (const output of [undefined, "", "short", "y".repeat(TOOL_OUTPUT_PREVIEW)]) {
      const message = step(output);
      expect(pageMessage(message)).toBe(message);
    }
  });

  it("cuts a long output to its start, marks it clipped and keeps everything else", () => {
    const message = step("z".repeat(6_000));
    const paged = pageMessage(message) as Message;
    expect(paged.tool).toEqual({ ...message.tool, output: "z".repeat(TOOL_OUTPUT_PREVIEW), clipped: true });
    expect(paged.tool!.input).toBe(message.tool!.input);
    expect({ ...paged, tool: undefined }).toEqual({ ...message, tool: undefined });
    expect(message.tool!.output).toHaveLength(6_000);
    expect(message.tool).not.toHaveProperty("clipped");
  });

  it("never splits a surrogate pair at the cut", () => {
    const output = `${"a".repeat(TOOL_OUTPUT_PREVIEW - 1)}😀${"b".repeat(50)}`;
    const paged = pageMessage(step(output)) as Message;
    expect(paged.tool!.output).toBe("a".repeat(TOOL_OUTPUT_PREVIEW - 1));
    expect(paged.tool).toHaveProperty("clipped", true);
  });

  it("keeps whole the rows whose output is the reply itself", () => {
    const long = "r".repeat(6_000);
    const rows: Array<Partial<Message>> = [
      { relay: { kind: "told", email: "bob@example.com", name: "Bob" } },
      { roomRequest: { id: "q1", phase: "result" } },
      { comm: { groupId: "g1", withBotId: "b2", withName: "Ada", withColor: "blue" } },
      { threadRef: { botId: "b1", threadId: "th2", title: "Side job" } },
      { kind: "text" },
    ];
    for (const extra of rows) {
      const message = step(long, extra);
      expect(pageMessage(message)).toBe(message);
    }
  });

  it("still drops a screen's picture", () => {
    const screen = { id: "s1", role: "bot", kind: "screen", at: 1, text: "", png: "iVBOR" } as Message;
    expect(pageMessage(screen)).toEqual({ id: "s1", role: "bot", kind: "screen", at: 1, text: "", hasImage: true });
  });
});
