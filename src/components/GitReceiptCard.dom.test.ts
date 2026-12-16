// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { setLocale } from "@/lib/i18n";
import { loadLocalePack } from "@/locales";
import { groupTranscript } from "@/lib/activity-runs";
import { quietRow } from "./chat-bubble";
import type { GitReceipt } from "../../shared/git-receipt";
import type { Message } from "@/state/store";
import { GitReceiptCard } from "./GitReceiptCard";

const host = document.createElement("div");
const root = createRoot(host);
const render = (receipt: GitReceipt) => flushSync(() => root.render(createElement(GitReceiptCard, { receipt })));
const push: GitReceipt = { platform: "GitHub", repo: "team/project", from: "dev", to: "origin/dev", kind: "push",
  before: "abc4321", after: "1234567", commitCount: 1, fileCount: 2, added: 7, removed: 3,
  commits: [{ id: "1234567", title: "<script>test</script>" }], files: [
    { path: "one.ts", added: 7, removed: 3 }, { path: "preview.png", added: null, removed: null }] };
afterEach(() => { flushSync(() => root.render(null)); setLocale("en"); });

it("keeps the receipt outside progress even when the turn folds or tools are hidden", () => {
  const row: Message = { id: "m", turnId: "turn", at: 1, role: "bot", kind: "activity", tool: { name: "Bash", ok: true, gitReceipt: push } };
  const terminal: Message = { ...row, id: "answer", kind: "text", text: "done", tool: undefined, turnTerminal: true };
  const step = { ...row, id: "step", tool: { name: "Bash", ok: true } };
  expect(groupTranscript([step, row, terminal]).map(item => item.kind)).toEqual(["turn", "message", "message"]);
  expect(quietRow(row, false)).toBe(false);
  expect(quietRow(step, false)).toBe(true);
});

it("push details show commits as text, binary files and line counts without extra action buttons", () => {
  render(push);
  expect(host.textContent).toContain("Pushed");
  expect(host.textContent).toContain("1 commit");
  expect(host.textContent).toContain("Binary");
  expect(host.textContent).toContain("+7");
  expect(host.querySelector("script,button")).toBeNull();
  expect(host.querySelector("details")!.open).toBe(false);
  expect(host.querySelector("summary")!.textContent).toContain("abc4321 → 1234567");
});

it("uses the same layout for a Chinese pull and exposes unresolved files immediately", async () => {
  await loadLocalePack("zh"); setLocale("zh");
  render({ ...push, kind: "pull", from: "origin/dev", to: "dev" });
  expect(host.textContent).toContain("已拉取");
  expect(host.textContent).toContain("变更详情");
  render({ kind: "conflict", platform: "CodeHub", repo: "team/project", from: "origin/dev", to: "dev", fileCount: 21, paths: ["src/测试.ts"] });
  expect(host.textContent).toContain("合并冲突");
  expect(host.textContent).toContain("src/测试.ts");
  expect(host.textContent).toContain("另有 20 项未展示");
  expect(host.querySelector("details")).toBeNull();
});
