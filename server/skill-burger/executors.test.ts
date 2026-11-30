import { mkdtempSync, readFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { createExecutors, shellQuote } from "./executors.ts";

const folder = () => mkdtempSync(join(tmpdir(), "burger-exec-"));
const signal = () => new AbortController().signal;

describe("where a Skill Burger's steps run", () => {

  it("opens a page with the browser's own open tool", async () => {
    const sent: unknown[] = [];
    const exec = createExecutors({ botId: "b", cwd: folder(), internal: async (kind, path, body) => { sent.push([kind, path, body]); return { ok: true, body: { result: { content: [{ type: "text", text: "Opened example.com" }] } } }; } });
    expect(await exec.browser({ url: "https://example.com/pricing", signal: signal() })).toEqual({ ok: true, output: "Opened example.com" });
    expect(sent).toEqual([["browser", "/api/internal/browser/mcp", expect.objectContaining({ method: "tools/call", params: { name: "agent_browser_open", arguments: { url: "https://example.com/pricing" } } })]]);
  });

  it("writes a file only inside the conversation's folder", async () => {
    const cwd = folder();
    const exec = createExecutors({ botId: "b", cwd, internal: async () => ({ ok: false, body: {} }) });
    expect(await exec.file({ path: "notes/a.md", content: "hi", signal: signal() })).toMatchObject({ ok: true });
    expect(readFileSync(join(cwd, "notes/a.md"), "utf8")).toBe("hi");
    expect(await exec.file({ path: "../escape.md", content: "x", signal: signal() })).toMatchObject({ ok: false });
    symlinkSync(tmpdir(), join(cwd, "out"));
    expect(await exec.file({ path: "out/escape.md", content: "x", signal: signal() })).toMatchObject({ ok: false });
  });

  it.skipIf(process.platform === "win32")("runs a command as the bot, reading its inputs from AI_BOT_ARG_ variables, and stops one that says too much", async () => {
    const cwd = folder();
    const exec = createExecutors({ botId: "b", cwd, internal: async () => ({ ok: false, body: {} }) });
    const value = "it's $(rm -rf /) `x`";
    const ran = await exec.shell({ command: 'printf %s "$AI_BOT_ARG_NOTE"', env: { AI_BOT_ARG_NOTE: value }, where: "bot", tool: "shell", signal: signal(), maxBytes: 1_000 });
    expect(ran).toEqual({ ok: true, output: value });
    expect(await exec.shell({ command: "exit 3", env: {}, where: "bot", tool: "shell", signal: signal(), maxBytes: 1_000 })).toMatchObject({ ok: false });
    expect(await exec.shell({ command: "yes | head -c 5000", env: {}, where: "bot", tool: "shell", signal: signal(), maxBytes: 1_000 })).toMatchObject({ ok: false, tooLarge: true });
    expect(shellQuote(value)).toBe(`'it'\\''s $(rm -rf /) \`x\`'`);
  });
});
