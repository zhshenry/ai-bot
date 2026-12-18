// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SkillRequestAction } from "../../shared/skill-request";
import { setLocale } from "@/lib/i18n";
import { initialState, StoreContext, type AppState, type Bot, type Message } from "@/state/store";
import { ApprovalCard } from "./ApprovalCard";

vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));
const requests = vi.fn<typeof fetch>();
const bot = { id: "bot", name: "DataAgent", color: "purple", title: "Do not show" } as Bot;
let root: Root, host: HTMLDivElement;
beforeEach(() => {
  setLocale("en");
  requests.mockReset();
  vi.stubGlobal("fetch", requests);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { flushSync(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

function receipt(action: SkillRequestAction): Message {
  return { id: "skill", role: "bot", kind: "options", at: 1, card: {
    title: "Skill", subtitle: "Record of action", options: [], answered: "allow", autoApplied: true, requestId: "req", tool: "stage_skill",
    skillRequest: { action, version: 1, requestId: "req", threadId: "chat", botId: "bot", stagedId: "s", name: "cloudreq-new-bug",
      gist: "Capture a bug", createdAt: 1, warnings: [], preview: "Save the new text",
      previous: action === "update" || action === "delete" ? { preview: "Save the old text", source: "local" } : undefined },
  } };
}
function render(message: Message, share = false, threadId = "chat") {
  const config = { features: { skillsLibrary: share, shareLearnedSkills: "ask" } } as AppState["config"];
  const value = { state: { ...initialState, config, bots: [bot] }, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  flushSync(() => root.render(createElement(StoreContext.Provider, { value }, createElement(ApprovalCard, { bot, message, threadId }))));
}
const button = (name: string) => [...host.querySelectorAll("button")].find(el => el.textContent === name);
const click = (name: string) => flushSync(() => button(name)!.click());

it.each([
  ["create", "技能已创建", ["Save the new text"]],
  ["update", "技能已更新", ["Save the old text", "Save the new text"]],
  ["enable", "技能已启用", ["已停用", "已启用"]],
  ["disable", "技能已停用", ["已启用", "已停用"]],
  ["delete", "技能已删除", ["Save the new text"]],
] as const)("renders the compact %s receipt and restores focus from details", (action, title, values) => {
  setLocale("zh");
  render(receipt(action), true);
  expect(host.querySelector("h3")?.textContent).toBe(title);
  expect(host.textContent).toContain("cloudreq-new-bug");
  expect(host.textContent?.match(/DataAgent/g)).toHaveLength(1);
  expect(host.textContent).not.toContain("Do not show");
  expect(host.querySelector("[role=region]")).toBeNull();
  expect(Boolean(button("共享给团队"))).toBe(action === "create" || action === "update");
  expect(button("撤销")).toBeDefined();
  click("详情");
  const region = host.querySelector<HTMLElement>("[role=region]")!;
  expect([...region.querySelectorAll("dd")].map(node => node.textContent)).toEqual(values);
  expect(region.querySelector("pre")?.textContent).toBe("Record of action");
  if (action === "update") expect([...region.querySelectorAll("mark")].map(node => node.textContent)).toEqual(["old", "new"]);
  else expect(region.querySelector("mark")).toBeNull();
  region.focus();
  flushSync(() => region.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(document.activeElement).toBe(button("详情"));
  expect(host.querySelector("[role=region]")).toBeNull();
  expect(requests).not.toHaveBeenCalled();
});

it("does not present pending, denied or manually reviewed proposals as automatic writes", () => {
  for (const answered of [undefined, "deny", "allow"] as const) {
    const message = receipt("update");
    Object.assign(message.card!, { answered, autoApplied: false, options: ["Update", "Deny"] });
    render(message);
    expect(host.querySelector("[data-skill-receipt]")).toBeNull();
  }
});

it("keeps missing versions explicit and hides unavailable actions", () => {
  const message = receipt("update");
  delete message.card!.skillRequest!.previous;
  render(message);
  expect(button("Undo")).toBeUndefined();
  expect(button("Share with team")).toBeUndefined();
  click("Details");
  expect(host.textContent).toContain("Previous value not recorded");
  expect(host.textContent).toContain("Save the new text");
  render(receipt("create"), true, "");
  expect(button("Undo")).toBeUndefined();
  expect(button("Share with team")).toBeUndefined();
});

it("masks undo snapshots and renders skill instructions and reference files as inert text", () => {
  const message = receipt("update");
  const skill = message.card!.skillRequest!;
  const token = "sk-" + "a".repeat(24);
  skill.previous!.preview = token;
  skill.previous!.references = [{ path: "references/test.md", content: token }];
  skill.references = [{ path: "references/test.md", content: "<script>example()</script>" }, { path: "references/new.md", content: "Added file" }];
  render(message);
  click("Details");
  expect(host.textContent).not.toContain(token);
  expect(host.textContent).toContain("references/test.md");
  expect(host.textContent).toContain("File not present in this version");
  expect(host.textContent).toContain("<script>example()</script>");
  expect(host.querySelector("script")).toBeNull();
});

it("shares once, preserves the assignment result and undoes the same request", async () => {
  const message = receipt("update");
  requests.mockResolvedValueOnce(Response.json({ shared: { assigned: [{ botId: "other", name: "Luna" }], skipped: [{ name: "Sam" }] } }))
    .mockResolvedValueOnce(Response.json({ ok: true }));
  render(message, true);
  click("Share with team");
  expect(button("Undo")?.disabled).toBe(true);
  await vi.waitFor(() => expect(host.textContent).toContain("shared with Luna"));
  render(message, true);
  expect(host.textContent).toContain("not shared with Sam");
  expect(button("Share with team")).toBeUndefined();
  click("Undo");
  await vi.waitFor(() => expect(host.querySelector("h3")?.textContent).toBe("Skill update undone"));
  expect(button("Undo")).toBeUndefined();
  expect(host.textContent).not.toContain("Luna");
  expect(requests.mock.calls.map(([url, init]) => [String(url), init?.method, init?.body])).toEqual(
    ["share-skill", "undo"].map(action => [`/api/threads/chat/${action}`, "POST", JSON.stringify({ requestId: "req" })]));
});

it("keeps the receipt actionable after a failed share or undo and respects a persisted undo", async () => {
  const message = receipt("update");
  requests.mockResolvedValueOnce(Response.json({ error: "Unavailable" }, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ error: "Changed", code: "changed-since" }, { status: 409 }));
  render(message, true);
  click("Share with team");
  await vi.waitFor(() => expect(host.querySelector("[role=alert]")?.textContent).toContain("Unavailable"));
  click("Undo");
  await vi.waitFor(() => expect(host.querySelector("[role=alert]")?.textContent).toBeTruthy());
  expect(button("Undo")?.disabled).toBe(false);
  expect(button("Share with team")?.disabled).toBe(false);
  message.card!.undone = true;
  render(message, true);
  expect(host.querySelector("[role=alert]")).toBeNull();
  expect(button("Undo")).toBeUndefined();
  expect(button("Share with team")).toBeUndefined();
});
