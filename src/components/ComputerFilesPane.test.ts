// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot, Message } from "@/state/store";
import { t } from "@/lib/i18n";
import { getDraft, setDraft, useDraft } from "@/lib/drafts";

vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));
vi.mock("@/lib/cloud-guest", () => ({ useCanWriteIn: (_id: string, access?: string) => access !== "view" }));

vi.mock("@/state/store", async (original) => ({
  ...await original<typeof import("@/state/store")>(),
  useStore: () => ({ dispatch: vi.fn() }),
}));

import { ComputerFilesPane, recentChangedFiles, sharedFileReferences } from "./ComputerFilesPane";
import { LibraryTab } from "./bot-panel/LibraryTab";

vi.mock("./bot-panel/use-bot-library", () => ({ useBotLibrary: () => null }));

const reply = (id: string, text: string, patch: Partial<Message> = {}) =>
  ({ id, role: "bot", kind: "text", at: 1, text, ...patch }) as Message;
const digest = (added: string[], deleted: string[] = []) => ({
  id: "digest", role: "bot", kind: "digest", at: 2,
  digest: { files: { added, changed: [], deleted } },
}) as unknown as Message;
const bot = (messages: Message[], patch: Partial<Bot> = {}) => ({
  id: "scout", threadId: "thread-1", name: "Scout", cwd: "/workspace", messages, ...patch,
}) as Bot;

describe("file grants in the visible conversation", () => {
  it("keeps the newest shared message and its authored encoded URL", () => {
    const path = "/workspace/release notes#1.md";
    const href = "file:///workspace/release%20notes%231.md";
    const references = sharedFileReferences(bot([
      reply("old", `[report](${href})`),
      reply("new", `[report](${href})`),
      digest([path]),
    ]));
    expect(references.get(path)).toMatchObject({
      file: { path: href, linked: true }, message: { threadId: "thread-1", messageId: "new" },
    });
  });

  it("does not turn user prose, digest paths, code examples or web links into grants", () => {
    const references = sharedFileReferences(bot([
      reply("user", "[local](/workspace/user.txt)", { role: "user" }),
      reply("text", "`[example](/workspace/example.txt)`\n\n/workspace/plain.txt\n\n[remote](https://example.test/web.txt)"),
      digest(["/workspace/unshared.txt"]),
    ]));
    expect(references.size).toBe(0);
  });

  it("uses only the visible branch", () => {
    const references = sharedFileReferences(bot([
      reply("root", "Start"),
      reply("other", "[hidden](/workspace/report.md)", { parentId: "root" }),
      reply("visible", "[report](report.md)", { parentId: "root" }),
    ], { activeLeafId: "visible" }));
    expect(references.has("/workspace/report.md")).toBe(false);
    expect(references.get("report.md")?.message.messageId).toBe("visible");
  });

  it("keeps a stored attachment path literal, including percent characters", () => {
    const path = "/attachments/release%20notes.txt";
    const references = sharedFileReferences(bot([reply("attached", "", {
      attachments: [{ kind: "file", path, name: "release notes.txt", mime: "text/plain" }],
    })]));
    expect(references.get(path)).toMatchObject({
      file: { path, private: true }, message: { messageId: "attached" },
    });
    expect(references.has("/attachments/release notes.txt")).toBe(false);
  });

  it("matches relative digest paths against the pinned folder instead of changed bot defaults", () => {
    const references = sharedFileReferences(bot([
      reply("old-folder", "[report](/workspace/original/report.md)"),
      reply("other-folder", "[other](/workspace/changed/report.md)"),
      reply("relative", "[notes](./notes.md)"),
    ], {
      cwd: "/workspace/changed",
      tasks: [{ threadId: "thread-1", title: "", createdAt: 1, cwd: "/workspace/original" }],
    }));
    expect(references.get("report.md")?.message.messageId).toBe("old-folder");
    expect(references.get("notes.md")?.message.messageId).toBe("relative");
  });

  it("does not guess a relative path from another folder or an explicit null pin", () => {
    const messages = [reply("sibling", "[report](/workspace-other/report.md)")];
    expect(sharedFileReferences(bot(messages)).has("report.md")).toBe(false);
    expect(sharedFileReferences(bot([reply("report", "[report](/workspace/report.md)")], {
      tasks: [{ threadId: "thread-1", title: "", createdAt: 1, cwd: null }],
    })).has("report.md")).toBe(false);
  });

  it("matches Windows file URLs to Git's forward-slash relative paths", () => {
    const references = sharedFileReferences(bot([
      reply("windows", "[report](file:///C:/work/notes/report%20one.md)"),
    ], { cwd: "C:\\work" }));
    expect(references.get("notes/report one.md")?.file.path).toBe("file:///C:/work/notes/report%20one.md");
  });

  it.each([
    ["drive path", "C:\\Work", "c:/work/Notes/Report%20one.md"],
    ["drive URL", "C:\\Work", "file:///c:/work/Notes/Report%20one.md"],
    ["UNC URL", "\\\\Server\\Share\\Work", "file://server/share/work/Notes/Report%20one.md"],
  ])("matches a differently cased Windows %s prefix without changing the shared reference", (_kind, cwd, href) => {
    const references = sharedFileReferences(bot([reply("shared", `[report](${href})`)], { cwd }));
    expect(references.get("Notes/Report one.md")).toMatchObject({
      file: { path: href, linked: true }, message: { threadId: "thread-1", messageId: "shared" },
    });
    expect(references.has("notes/report one.md")).toBe(false);
  });

  it.each([
    ["C:\\Work", "file:///c:/work-other/report.md"],
    ["\\\\Server\\Share\\Work", "file://server/share/work-other/report.md"],
    ["\\\\Server\\Share\\Work", "file://other/share/work/report.md"],
    ["/Work", "file:///work/report.md"],
    ["/Work", "/work/report.md"],
  ])("does not match a file outside the same folder: %s and %s", (cwd, href) => {
    const references = sharedFileReferences(bot([reply("shared", `[report](${href})`)], { cwd }));
    expect(references.has("report.md")).toBe(false);
  });

  it("still suppresses files whose latest digest deleted them", () => {
    expect(recentChangedFiles(bot([
      digest(["/workspace/removed.md", "/workspace/kept.md"]),
      { ...digest([], ["/workspace/removed.md"]), id: "later" },
    ]))).toEqual(["/workspace/kept.md"]);
  });
});

describe("library file actions", () => {
  let root: Root;
  let container: HTMLDivElement;
  const render = (value: Bot) => flushSync(() => root.render(createElement(LibraryTab, { bot: value, onOpen: vi.fn() })));
  const saveButton = (name: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="Save a copy of ${name}"]`);

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    flushSync(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("offers the existing CSV preview and save controls, with no eager file request", () => {
    render(bot([
      reply("shared", "[data](/workspace/data.csv)"),
      digest(["/workspace/data.csv", "/workspace/unshared.txt"]),
    ]));
    expect(saveButton("data.csv")).not.toBeNull();
    expect(container.querySelector('button[aria-label="Preview table: data.csv"]')).not.toBeNull();
    expect(saveButton("unshared.txt")).toBeNull();
    expect(container.textContent).toContain("Not shared");
    expect(container.querySelector('[title="Ask the bot to share a file link in this chat to save a copy."]')).not.toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("downloads through the exact shared message and preserves the original URL", async () => {
    const href = "file:///workspace/release%20notes%231.md";
    vi.mocked(fetch).mockResolvedValue(new Response("Sample report", {
      headers: { "content-type": "text/plain", "content-disposition": 'attachment; filename="release.md"' },
    }));
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:fixture");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const download = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(bot([reply("message / 1", `[report](${href})`), digest(["/workspace/release notes#1.md"])], { threadId: "thread / 1" }));
    saveButton("release notes#1.md")!.click();
    await vi.waitFor(() => expect(container.textContent).toContain("Downloaded"));
    expect(fetch).toHaveBeenCalledWith("/api/threads/thread%20%2F%201/messages/message%20%2F%201/file", expect.objectContaining({
      method: "POST", body: JSON.stringify({ path: href, listFolder: true }),
    }));
    expect(download).toHaveBeenCalledOnce();
  });

  it("shows the existing workspace refusal and clears it when switching conversations", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({
      error: "outside", code: "outside_workspace",
    }), { status: 403, headers: { "content-type": "application/json" } }));
    const messages = [reply("shared", "[report](/workspace/report.md)"), digest(["/workspace/report.md"])];
    render(bot(messages));
    saveButton("report.md")!.click();
    await vi.waitFor(() => expect(container.querySelector('[role="alert"]')?.textContent).toContain("outside this chat's working folder"));
    render(bot(messages, { threadId: "thread-2" }));
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(saveButton("report.md")).not.toBeNull();
  });
});

describe("unified working folder", () => {
  let root: Root, container: HTMLDivElement;
  const bridge = window.ogb;
  const render = (value = bot([])) => flushSync(() => root.render(createElement(ComputerFilesPane, { bot: value })));
  const button = (label: string) => [...container.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent === label)!;
  const click = (label: string) => flushSync(() => button(label).click());
  const enter = (value: string) => flushSync(() => {
    const field = container.querySelector<HTMLInputElement>("input")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const submit = () => flushSync(() => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

  beforeEach(() => {
    container = document.createElement("div"); document.body.append(container); root = createRoot(container);
    window.ogb = undefined;
    vi.stubGlobal("fetch", vi.fn());
  });
  afterEach(() => {
    flushSync(() => root.unmount()); container.remove(); window.ogb = bridge;
    vi.restoreAllMocks(); vi.unstubAllGlobals();
  });

  it("shows the actual directory and leaves extra permissions closed without fetching", () => {
    render(bot([reply("shared", "[report](/actual/project/report.md)"), digest(["/actual/project/report.md"])], { tasks: [{ threadId: "thread-1", cwd: "/actual/project" }] as Bot["tasks"] }));
    expect(container.querySelector('[data-testid="working-folder"]')?.textContent).toContain("/actual/project");
    expect(container.querySelector("h3")?.textContent).toBe("Current working folder");
    expect(container.querySelector('h3 + button')?.getAttribute("aria-label")).toBe(t("computer.files.folderHint"));
    expect(container.querySelectorAll('h3 + span button')[0]?.getAttribute("aria-label")).toBe(t("folderAccess.settingsHint"));
    expect([...container.querySelectorAll('[role="tooltip"]')].map(tip => tip.textContent)).toEqual([t("computer.files.folderHint"), t("folderAccess.settingsHint")]);
    expect(button(t("folderAccess.settingsTitle")).getAttribute("aria-expanded")).toBe("false");
    expect(fetch).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain("Change default");
    expect(container.textContent).not.toContain("report.md");
    expect(container.querySelector('button[aria-label="Save a copy of report.md"]')).toBeNull();
  });

  it("prepares only the current chat's draft while folded and selects the path without sending", async () => {
    const id = "bot:scout:thread-1";
    const prior = "Original draft [Fill in]";
    const onReturnToChat = vi.fn();
    const Composer = () => {
      const [value] = useDraft(id);
      return createElement("textarea", { "data-composer-draft": id, value, readOnly: true });
    };
    setDraft(localStorage, id, prior);
    try {
      flushSync(() => root.render(createElement("div", null,
        createElement("textarea", { "data-composer-draft": "bot:other:thread-2" }),
        createElement(Composer),
        createElement(ComputerFilesPane, { bot: bot([]), onReturnToChat }),
      )));
      const input = container.querySelectorAll("textarea")[1]!;
      click("Add access");
      await vi.waitFor(() => expect(document.activeElement).toBe(input));
      expect(input.value).toBe(prior + "\n\nPlease request access to the following folder:\n\nFolder path: [Fill in]\nAccess: Read only\nPurpose: [Fill in]");
      expect(input.value.slice(input.selectionStart, input.selectionEnd)).toBe("[Fill in]");
      expect(input.value.slice(0, input.selectionStart)).toMatch(/Folder path: $/);
      expect(onReturnToChat).toHaveBeenCalledOnce();
      expect(button(t("folderAccess.settingsTitle")).getAttribute("aria-expanded")).toBe("false");
      click("Add access");
      expect(getDraft(localStorage, id)).toBe(input.value);
      expect(input.value.split("Folder path:")).toHaveLength(2);
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      setDraft(localStorage, id, "");
    }
  });

  it("keeps the request shortcut out of view-only chats", () => {
    render(bot([], { yourAccess: "view" }));
    expect(button("Add access")).toBeUndefined();
  });

  it("keeps rejected paths editable and submits only cwd with main-chat synchronization", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(response({ error: "that folder doesn't exist" }, 400)).mockResolvedValueOnce(response({}));
    render(); click("Change"); enter("/missing"); submit();
    await vi.waitFor(() => expect(container.querySelector('[role="alert"]')?.textContent).toContain("doesn't exist"));
    expect(container.querySelector("input")).not.toBeNull();
    expect(container.textContent).toContain("/workspace");
    enter("/new/project"); submit();
    await vi.waitFor(() => expect(container.querySelector("input")).toBeNull());
    expect(fetch).toHaveBeenLastCalledWith("/api/bots/scout", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ cwd: "/new/project", applyToMainThread: true }) }));
    expect(document.activeElement).toBe(button("Change"));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("cancels manual editing with Escape without saving", () => {
    render(); click("Change"); enter("/other");
    flushSync(() => container.querySelector("input")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(container.querySelector("form")).toBeNull(); expect(fetch).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button("Change"));
  });

  it("uses the native picker, ignores cancellation and resets to the private folder explicitly", async () => {
    const pickFolder = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce("/native/project");
    window.ogb = { pickFolder } as never;
    vi.mocked(fetch).mockImplementation(async () => response({}));
    render(); click("Change");
    await vi.waitFor(() => expect(pickFolder).toHaveBeenCalledOnce());
    expect(fetch).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(button("Change").disabled).toBe(false)); click("Change");
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    expect(fetch).toHaveBeenLastCalledWith("/api/bots/scout", expect.objectContaining({ body: JSON.stringify({ cwd: "/native/project", applyToMainThread: true }) }));
    await vi.waitFor(() => expect(button("Use private folder").disabled).toBe(false));
    click("Use private folder");
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(fetch).toHaveBeenLastCalledWith("/api/bots/scout", expect.objectContaining({ body: JSON.stringify({ cwd: null, applyToMainThread: true }) }));
  });

  it("loads only extra folders on expansion and retains revoke and retry", async () => {
    const grant = { id: "grant-1", path: "/shared", access: "read" };
    vi.mocked(fetch).mockResolvedValueOnce(response({ workspace: "/memory-workspace", grants: [grant] }))
      .mockResolvedValueOnce(response({ error: "no" }, 500)).mockResolvedValueOnce(response({ workspace: "/memory-workspace", grants: [grant] }))
      .mockResolvedValueOnce(response({})).mockResolvedValueOnce(response({ workspace: "/memory-workspace", grants: [] }));
    render();
    click(t("folderAccess.settingsTitle"));
    await vi.waitFor(() => expect(container.textContent).toContain("/shared"));
    expect(button("Add access").disabled).toBe(false);
    expect(container.textContent?.split(t("folderAccess.settingsHint"))).toHaveLength(2);
    expect(container.textContent).not.toContain("/memory-workspace");
    click("Revoke"); await vi.waitFor(() => expect(container.querySelector('[role="alert"]')).not.toBeNull());
    click("Retry"); await vi.waitFor(() => expect(container.querySelector('[role="alert"]')).toBeNull());
    click("Revoke"); await vi.waitFor(() => expect(container.textContent).not.toContain("/shared"));
    expect(fetch).toHaveBeenCalledWith("/api/bots/scout/folder-access/grant-1", expect.objectContaining({ method: "DELETE" }));
  });

  it("disables directory changes while the bot is working", () => {
    render(bot([], { busy: true }));
    expect(button("Change").disabled).toBe(true);
    expect(button("Use private folder").disabled).toBe(true);
  });
});
