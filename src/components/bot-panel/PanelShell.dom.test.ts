// @vitest-environment happy-dom
// The Simple bot panel in a real DOM, where effects run and focus moves: named links, Escape and focus, and the chat
// header's pill that opens it.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot, BotSettingsSection } from "@/state/store";
import { t } from "@/lib/i18n";

const fixture = vi.hoisted(() => ({ dispatch: vi.fn(), openComputer: vi.fn(), settingsOpen: false, bots: [] as Bot[], team: null as null | { admin: boolean; me: { email: string } } }));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return {
    ...original,
    useStore: () => ({ state: { ...original.initialState, settingsOpen: fixture.settingsOpen, bots: fixture.bots }, dispatch: fixture.dispatch, flushBotPatches: () => Promise.resolve(null) }),
  };
});
vi.mock("@/state/team-people", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/team-people")>(),
  useTeamPeople: () => fixture.team,
}));

vi.mock("../DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("../DesktopCapabilities")>(),
  useCaptionChrome: () => ({ dragProps: {}, padClass: "" }),
}));
vi.mock("../Avatar", () => ({ BotAvatar: () => null, MausAvatar: () => null }));
vi.mock("../AvatarImageGenerator", () => ({ AvatarImageGenerator: () => null }));
vi.mock("@/lib/use-organization-branding", () => ({ useOrganizationBranding: () => null }));
const stub = (name: string) => (props: Record<string, unknown>) =>
  createElement("div", { [`data-stub-${name}`]: true, "data-editing-instructions": props.editingInstructions === true ? "true" : undefined });
vi.mock("./DetailsTab", () => ({
  DetailsTab: ({ onOpen, onOpenFiles }: { onOpen: (page: string) => void; onOpenFiles: () => void }) =>
    createElement("div", { "data-stub-details": true },
      ...["memory", "skills", "folder", "execution"].map((page) => createElement("button", {
        key: page, "data-panel-page": page, onClick: () => page === "folder" ? onOpenFiles() : onOpen(page),
      }, page))),
}));
vi.mock("./LibraryTab", () => ({ LibraryTab: stub("library") }));
vi.mock("./ComputerTab", () => ({ ComputerTab: stub("computer"), useOpenComputer: () => fixture.openComputer }));
vi.mock("./pages", () => ({
  MemoryPage: () => createElement("div", { "data-stub-page": "memory" }),
  PageBody: ({ page, editingInstructions }: { page: string; editingInstructions?: boolean }) =>
    createElement("div", { "data-stub-page": page, "data-editing-instructions": editingInstructions === true ? "true" : undefined },
      createElement("section", { "data-panel-card": "approval" })),
  pageSurfaceCls: "",
}));

const { BotPanel } = await import("./PanelShell");
const { openBotSettings } = await import("./panel-link");
const { ChatHeadPill } = await import("../ChatHeadPill");

const bot: Bot = {
  id: "scout", threadId: "thread-scout", name: "Scout", title: "Researcher", description: "", soul: "",
  notifications: true, color: "green", unread: false, messages: [],
  modelSelection: { instanceId: "claude", model: "claude-opus-5-5" },
};
const onClose = vi.fn();
const derived = { activeState: "idle", patch: vi.fn(), botRoutines: [] } as never;

let host: HTMLDivElement;
let root: Root;
// The panel sits inside BotSettingsDialog's <aside role="dialog">, as it does in the app.
const render = (linkedSection: BotSettingsSection | null) =>
  flushSync(() => root.render(createElement("aside", { role: "dialog" }, createElement(BotPanel, { bot, derived, linkedSection, onClose }))));
// Passive effects and the renders they schedule.
const settle = async () => {
  for (let i = 0; i < 3; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const tab = () => host.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute("data-panel-tab") ?? null;
const page = () => document.querySelector("[data-panel-page-view]")?.getAttribute("data-panel-page-view") ?? null;
const click = (element: Element | null) => {
  if (!element) throw new Error("nothing to click");
  flushSync(() => element.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
};
const press = (element: Element | null, key: string) => {
  if (!element) throw new Error("nothing to press");
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  flushSync(() => element.dispatchEvent(event));
  return event;
};
const menu = () => document.querySelector("[data-sidebar-popover-menu]");
const moreButton = () => host.querySelector("[data-panel-share]")?.closest("button") ?? null;
// What BotSettingsDialog's window listener would do with the key: close the whole panel.
const dialogCloses = vi.fn();
const onWindowKey = (event: KeyboardEvent) => {
  if (event.key === "Escape" && !event.defaultPrevented) dialogCloses();
};

beforeEach(() => {
  fixture.dispatch.mockReset();
  fixture.openComputer.mockReset();
  fixture.bots = [];
  fixture.team = null;
  onClose.mockReset();
  dialogCloses.mockReset();
  window.addEventListener("keydown", onWindowKey);
  // Menus close at once instead of animating out.
  document.documentElement.dataset.reducedMotion = "true";
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  window.removeEventListener("keydown", onWindowKey);
  flushSync(() => root.unmount());
  host.remove();
  // A link without a page lands where its section does, so no test sees another's page.
  openBotSettings(vi.fn(), "overview");
});

describe("named links into the bot panel", () => {
  it("opens the working-folder editor above Settings without opening the computer", () => {
    render("identity");
    const trigger = host.querySelector<HTMLButtonElement>('[data-panel-page="folder"]')!;
    const scroll = host.querySelector<HTMLElement>("[data-panel-scroll]")!;
    scroll.scrollTop = 160;
    trigger.focus();
    click(trigger);
    expect([tab(), page()]).toEqual(["settings", "folder"]);
    const dialog = document.querySelector('[aria-modal="true"]')!;
    expect(dialog.classList.contains("h-[544px]")).toBe(true);
    expect(dialog.classList.contains("max-h-[min(760px,calc(100dvh-2rem))]")).toBe(true);
    expect(dialog.className).toContain("[scrollbar-gutter:stable]");
    expect(host.querySelector('[data-stub-page="settings"]')).not.toBeNull();
    expect(fixture.dispatch).not.toHaveBeenCalled();
    expect(fixture.openComputer).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    press(document.querySelector('[data-panel-page-view="folder"]'), "Escape");
    expect(page()).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(scroll.scrollTop).toBe(160);
    expect(dialogCloses).not.toHaveBeenCalled();
  });
  it("opens on the page a link names, and moves there when a link arrives while it is open", async () => {
    openBotSettings(fixture.dispatch, "access", { page: "memory" });
    render("access");
    await settle();
    expect(page()).toBe("memory");

    flushSync(() => openBotSettings(fixture.dispatch, "access", { page: "folder" }));
    await settle();
    expect([tab(), page()]).toEqual(["settings", "folder"]);
    expect(fixture.openComputer).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    flushSync(() => openBotSettings(fixture.dispatch, "access", { page: "mcp" }));
    await settle();
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "togglePlugins", open: true, surface: "mcp" });
    expect(page()).not.toBe("apps");

    flushSync(() => openBotSettings(fixture.dispatch, "access"));
    await settle();
    expect([tab(), page()]).toEqual(["computer", null]);
  });

  it("follows the same link again after the panel has moved on", async () => {
    openBotSettings(fixture.dispatch, "access");
    render("access");
    await settle();
    expect(tab()).toBe("computer");

    click(host.querySelector('[data-panel-tab="settings"]'));
    expect(tab()).toBe("settings");

    flushSync(() => openBotSettings(fixture.dispatch, "access"));
    render("access");
    await settle();
    expect(tab()).toBe("computer");
  });

  it("opens Bot settings with the Instructions editor for a soul link, and closes it when the panel moves on", async () => {
    openBotSettings(fixture.dispatch, "soul");
    render("soul");
    await settle();
    expect([tab(), page()]).toEqual(["settings", null]);
    expect(host.querySelector('[data-stub-page="settings"]')?.getAttribute("data-editing-instructions")).toBe("true");
    expect(host.querySelector("[data-panel-back]")).toBeNull();
    press(host.querySelector('[data-stub-page="settings"]'), "Escape");
    expect(host.querySelector('[data-stub-page="settings"]')?.getAttribute("data-editing-instructions")).toBeNull();
    expect(dialogCloses).not.toHaveBeenCalled();
    click(host.querySelector('[data-panel-tab="library"]'));
    expect([tab(), page()]).toEqual(["library", null]);
    click(host.querySelector('[data-panel-tab="settings"]'));
    expect(host.querySelector('[data-stub-page="settings"]')?.getAttribute("data-editing-instructions")).toBeNull();
  });

  it("opens a permissions link in an editor above Settings", async () => {
    openBotSettings(fixture.dispatch, "permissions");
    render("permissions");
    await settle();
    expect([tab(), page()]).toEqual(["settings", "approvals"]);
    expect(document.querySelector('[aria-modal="true"]')).not.toBeNull();
  });

  it("routes low-frequency editors to Settings and routines to Activity", async () => {
    for (const [section, targetTab, targetPage] of [["usage", "settings", null], ["history", "settings", "more"], ["voice", "settings", "more"], ["visibility", "settings", "visibility"], ["overview", "activity", null], ["routines", "activity", null]] as const) {
      openBotSettings(fixture.dispatch, section);
      render(section);
      await settle();
      expect([tab(), page()], section).toEqual([targetTab, targetPage]);
    }
  });
});

describe("the panel's tabs", () => {
  it("open on Activity with routines and no configuration rows", async () => {
    render(null);
    await settle();
    expect([...host.querySelectorAll('[role="tab"]')].map((element) => [element.getAttribute("data-panel-tab"), element.textContent]))
      .toEqual([["activity", "Activity"], ["library", "Library"], ["computer", "Computer"], ["settings", "Settings"]]);
    expect(tab()).toBe("activity");
    expect(host.querySelector('[data-panel-tabpanel="activity"] [data-panel-card="routines"]')).not.toBeNull();
    expect(host.querySelector('[data-stub-page="settings"], [data-stub-details]')).toBeNull();
    expect(host.querySelector('[data-panel-gear], [data-panel-back]')).toBeNull();
    const strip = host.querySelector('[role="tablist"]')!.parentElement!.className.split(" ");
    expect(host.querySelector("[data-panel-avatar]")!.closest(".sticky")).toBe(host.querySelector('[role="tablist"]')!.parentElement);
    expect(strip).toEqual(expect.arrayContaining(["sticky", "top-0", "bg-(--side-panel-surface)", "after:from-(--side-panel-surface)"]));
    expect(strip).toEqual(expect.arrayContaining(["mb-1.5", "after:h-1.5"]));
    expect(host.querySelector('[role="tablist"]')!.classList.contains("pb-1")).toBe(true);
    expect(host.querySelector('[role="tab"]')!.parentElement!.className.split(" ")).toEqual(expect.arrayContaining(["rounded-full", "bg-ink/[0.05]"]));
    expect(host.querySelector('[role="tab"]')!.className.split(" ")).toEqual(expect.arrayContaining(["h-[26px]", "text-[13px]", "bg-ink/[0.1]", "font-medium"]));
    for (const id of ["library", "computer", "settings"]) {
      click(host.querySelector(`[data-panel-tab="${id}"]`));
      expect(tab()).toBe(id);
      expect(host.querySelector(id === "settings" ? '[data-stub-page="settings"]' : `[data-stub-${id}]`), id).not.toBeNull();
    }
  });

  it("moves focus across all four tabs with arrow and boundary keys", async () => {
    render(null);
    await settle();
    for (const [key, next] of [["ArrowLeft", "settings"], ["Home", "activity"], ["ArrowRight", "library"], ["ArrowRight", "computer"], ["End", "settings"], ["ArrowRight", "activity"]] as const) {
      press(host.querySelector('[role="tab"][aria-selected="true"]'), key);
      expect(tab()).toBe(next);
      expect(document.activeElement).toBe(host.querySelector(`[data-panel-tab="${next}"]`));
    }
  });

  it.each(["memory", "skills", "execution"])("opens %s above Settings and returns to its context", async (id) => {
    render("identity");
    await settle();
    click(host.querySelector(`[data-panel-page="${id}"]`));
    expect(page()).toBe(id);
    const dialog = document.querySelector('[aria-modal="true"]')!;
    expect(dialog.querySelector("footer")?.textContent.includes(t("memoryPage.description"))).toBe(false);
    if (id === "memory") {
      expect(dialog.querySelector("footer")?.textContent).toBe(t("common.done"));
      expect(dialog.querySelector('header [role="tooltip"]')?.textContent).toBe(t("memoryPage.description"));
    } else expect(dialog.querySelector("header")?.textContent.includes(t("memoryPage.description"))).toBe(false);
    expect(document.querySelector("[data-panel-page-view]")?.textContent).not.toContain(t("memoryPage.description"));
    expect(tab()).toBe("settings");
    expect(host.querySelector("[data-panel-avatar]")).not.toBeNull();
    expect(host.querySelector("[data-panel-name-row]")).not.toBeNull();
    expect(host.querySelector('[role="tablist"]')).not.toBeNull();
    expect(host.querySelectorAll("#bot-settings-title")).toHaveLength(1);
    expect(document.querySelector('[data-panel-page-view] [data-stub-page]')?.getAttribute("data-stub-page")).toBe(id);

    click(dialog.querySelector(id === "memory" ? "footer button" : 'button[aria-label="Close"]'));
    expect([tab(), page()]).toEqual(["settings", null]);
    expect(host.querySelector("[data-stub-details]")).not.toBeNull();
    expect(host.querySelector("[data-panel-avatar]")).not.toBeNull();

    click(host.querySelector(`[data-panel-page="${id}"]`));
    press(document.querySelector("[data-panel-page-view]"), "Escape");
    click(host.querySelector('[data-panel-tab="computer"]'));
    expect([tab(), page()]).toEqual(["computer", null]);
    expect(host.querySelector("[data-stub-computer]")).not.toBeNull();
  });

  it("returns to execution records when a new receipt arrives after changing tabs", async () => {
    const show = (id: string) => flushSync(() => root.render(createElement("aside", { role: "dialog" }, createElement(BotPanel, {
      bot, derived, linkedSection: null, execution: true, executionTarget: { id, at: 1, botId: bot.id }, onClose,
    }))));
    show("first");
    await settle();
    expect([tab(), page()]).toEqual(["settings", "execution"]);
    const avatar = host.querySelector("[data-panel-avatar]");
    press(document.querySelector("[data-panel-page-view]"), "Escape");
    click(host.querySelector('[data-panel-tab="computer"]'));
    expect([tab(), page()]).toEqual(["computer", null]);
    show("second");
    await settle();
    expect([tab(), page()]).toEqual(["settings", "execution"]);
    expect(host.querySelector("[data-panel-avatar]")).toBe(avatar);
    expect(press(document.querySelector("[data-panel-page-view]"), "Escape").defaultPrevented).toBe(true);
    expect([tab(), page()]).toEqual(["settings", null]);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("the panel's top", () => {
  it("keeps the round Share and Close actions without a separate settings button", async () => {
    render(null);
    await settle();
    const top = [...host.querySelectorAll("button")].slice(0, 2);
    expect(top.map((button) => button.getAttribute("aria-label") ?? button.getAttribute("title"))).toEqual(["Share", "Close settings"]);
    for (const button of top) expect(button.querySelector("span, svg")).not.toBeNull();
    click(moreButton());
    expect([...menu()!.querySelectorAll("[data-menu-key]")].map((row) => row.getAttribute("data-menu-key"))).toEqual(["as-template", "copy", "download"]);
    press(moreButton(), "Escape");
    click(top[1]!);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("opens Settings directly after visiting any other tab", async () => {
    render(null);
    await settle();
    for (const id of ["activity", "library", "computer"]) {
      click(host.querySelector(`[data-panel-tab="${id}"]`));
      click(host.querySelector('[data-panel-tab="settings"]'));
      expect([tab(), page()]).toEqual(["settings", null]);
      expect(host.querySelector('[data-stub-page="settings"]')).not.toBeNull();
      expect(host.querySelector("[data-panel-back]")).toBeNull();
    }
  });

  it("puts the name right under the avatar, with no call button beside it", async () => {
    render(null);
    await settle();
    const row = host.querySelector("[data-panel-name-row]")!;
    expect(row.querySelector("[data-panel-rename]")!.textContent).toBe("Scout");
    expect(host.querySelector("[data-panel-avatar]")!.nextElementSibling).toBe(row);
    expect(host.querySelector("[data-call-button]")).toBeNull();
  });
});

describe("the chat header's pill", () => {
  const withTasks: Bot = { ...bot, tasks: [
    { threadId: "thread-scout", title: "Plan the launch", createdAt: 1 },
    { threadId: "other", title: "Background work", createdAt: 0, unread: true, openedBy: { botId: "chief", name: "Chief", at: 0 } },
  ] };
  const pill = (props: Partial<Parameters<typeof ChatHeadPill>[0]> = {}) => {
    const header = document.createElement("div");
    document.body.append(header);
    const headerRoot = createRoot(header);
    const onToggle = vi.fn();
    flushSync(() => headerRoot.render(createElement(ChatHeadPill, { bot: withTasks, avatar: { state: "idle" }, privacy: null, onToggle, ...props })));
    return { header, onToggle, done: () => { flushSync(() => headerRoot.unmount()); header.remove(); } };
  };

  it("names the bot, opens the bot panel, and dots another conversation that needs a look", () => {
    const { header, onToggle, done } = pill();
    try {
      const button = header.querySelector<HTMLButtonElement>("[data-chathead-pill]")!;
      expect(button.textContent).toBe("Scout");
      expect(button.getAttribute("aria-label")).toBe("Open Scout's profile");
      expect(button.getAttribute("aria-expanded")).toBe("false");
      expect(button.hasAttribute("aria-controls")).toBe(false);
      expect(header.querySelector("[data-chathead-chevron]")).not.toBeNull();
      expect(header.querySelector("[data-chathead-elsewhere]")!.getAttribute("aria-label")).toBe("Other activity (1)");
      click(button);
      expect(onToggle).toHaveBeenCalledOnce();
    } finally {
      done();
    }
  });

  it("says the panel is open and points at it, then hides the hover chevron", () => {
    fixture.settingsOpen = true;
    const { header, done } = pill();
    try {
      const button = header.querySelector<HTMLButtonElement>("[data-chathead-pill]")!;
      expect(button.getAttribute("aria-expanded")).toBe("true");
      expect(button.getAttribute("aria-controls")).toBe("bot-panel");
      expect(header.querySelector("[data-chathead-chevron]")).toBeNull();
    } finally {
      fixture.settingsOpen = false;
      done();
    }
  });

  it("names the conversation on screen when it is not the bot's main one", () => {
    const { header, done } = pill({ bot: { ...withTasks, mainThreadId: "other" } });
    try {
      const button = header.querySelector<HTMLButtonElement>("[data-chathead-pill]")!;
      expect(header.querySelector("[data-chathead-conversation]")!.textContent).toBe("Plan the launch");
      expect(button.getAttribute("aria-label")).toBe("Open Scout's profile, Plan the launch");
      expect(header.querySelector("[data-chathead-chevron]")).toBeNull();
    } finally {
      done();
    }
    const untitled = pill({ bot: { ...withTasks, mainThreadId: "other", tasks: [{ ...withTasks.tasks![0]!, title: "New thread" }, withTasks.tasks![1]!] } });
    try {
      expect(untitled.header.querySelector("[data-chathead-conversation]")!.textContent).toBe("Untitled chat");
    } finally {
      untitled.done();
    }
  });

  it("has no dot when the other conversations are quiet, and says who can read a team chat", () => {
    const quiet = pill({ bot: { ...withTasks, tasks: withTasks.tasks!.map((task) => ({ ...task, unread: false })) }, privacy: { kind: "private" } });
    try {
      expect(quiet.header.querySelector("[data-chathead-elsewhere]")).toBeNull();
      expect(quiet.header.querySelector('[data-chathead-privacy="private"]')!.textContent).toBe("Private · only you");
    } finally {
      quiet.done();
    }
  });
});

describe("Escape in the bot panel", () => {
  const onPage = async () => {
    openBotSettings(fixture.dispatch, "skills");
    render("skills");
    await settle();
    expect(page()).toBe("skills");
  };

  it("goes back from a drill-in page instead of closing the panel, though the panel sits in a dialog", async () => {
    await onPage();
    const back = document.querySelector<HTMLElement>("[data-panel-page-view]");
    back?.focus();
    const event = press(back, "Escape");
    expect(event.defaultPrevented).toBe(true);
    expect([tab(), page()]).toEqual(["settings", null]);
    expect(dialogCloses).not.toHaveBeenCalled();
    // On a tab, Escape is the dialog's: it closes the panel.
    press(host.querySelector('[data-panel-tab="settings"]'), "Escape");
    expect(dialogCloses).toHaveBeenCalledTimes(1);
  });

  it("closes the Share menu first, on a tab and on a page, and only the next Escape reaches the panel", async () => {
    render(null);
    await settle();
    moreButton()?.focus();
    click(moreButton());
    expect(menu()).not.toBeNull();
    press(moreButton(), "Escape");
    expect(menu()).toBeNull();
    expect(dialogCloses).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(moreButton());

    flushSync(() => root.unmount());
    root = createRoot(host);
    await onPage();
    moreButton()?.focus();
    click(moreButton());
    expect(menu()).not.toBeNull();
    press(moreButton(), "Escape");
    expect(menu()).toBeNull();
    expect(page()).toBe("skills");
    press(moreButton(), "Escape");
    expect([tab(), page()]).toEqual(["settings", null]);
    expect(dialogCloses).not.toHaveBeenCalled();
  });
});

describe("focus around the hero", () => {
  const avatar = () => host.querySelector<HTMLElement>("[data-panel-avatar]");
  const card = () => host.querySelector("[data-panel-avatar-editor]");

  it("moves focus into the avatar editor, and back to the avatar however it closes", async () => {
    render(null);
    await settle();
    avatar()!.focus();
    click(avatar());
    await settle();
    expect(card()).not.toBeNull();
    expect(document.activeElement?.getAttribute("data-avatar-tab")).toBe("bot");

    const event = press(document.activeElement, "Escape");
    expect(event.defaultPrevented).toBe(true);
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(avatar());
    expect(dialogCloses).not.toHaveBeenCalled();

    click(avatar());
    await settle();
    click(host.querySelector("[data-panel-scrim]"));
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(avatar());
    // Focus is back where Escape is heard: the next one is the dialog's.
    press(document.activeElement, "Escape");
    expect(dialogCloses).toHaveBeenCalledTimes(1);
  });

  it.each([["data-panel-rename", "Enter"], ["data-panel-rename", "Escape"], ["data-panel-label", "Enter"], ["data-panel-label", "Escape"]])(
    "gives focus back to the %s button after %s, so the next Escape still works",
    async (attr, key) => {
      render(null);
      await settle();
      click(host.querySelector(`[${attr}]`));
      const input = host.querySelector<HTMLInputElement>(`[${attr}-input]`);
      expect(document.activeElement).toBe(input);
      press(input, key);
      await settle();
      expect(host.querySelector(`[${attr}-input]`)).toBeNull();
      expect(document.activeElement).toBe(host.querySelector(`[${attr}]`));
      expect(dialogCloses).not.toHaveBeenCalled();
      press(document.activeElement, "Escape");
      expect(dialogCloses).toHaveBeenCalledTimes(1);
    },
  );
});

describe("one body for every bot", () => {
  const roundBot: Bot = { ...bot, mascotBody: "circle" };
  const everywhere = () => host.querySelector("[data-avatar-body-everywhere]");
  const openEditor = async (shown: Bot) => {
    flushSync(() => root.render(createElement("aside", { role: "dialog" }, createElement(BotPanel, { bot: shown, derived, linkedSection: null, onClose }))));
    await settle();
    click(host.querySelector("[data-panel-avatar]"));
    await settle();
  };

  it("gives this bot's body to every other bot that wears another one", async () => {
    fixture.bots = [roundBot, { ...bot, id: "ada", mascotBody: "cursor" }, { ...bot, id: "bob" }, { ...bot, id: "cara", mascotBody: "circle" }];
    await openEditor(roundBot);
    expect(everywhere()?.textContent).toBe("Give this body to the other bots (2)");
    click(everywhere());
    expect(fixture.dispatch.mock.calls.map(([action]) => action)).toEqual([
      { type: "updateBot", botId: "ada", patch: { mascotBody: "circle" } },
      { type: "updateBot", botId: "bob", patch: { mascotBody: "circle" } },
    ]);
  });

  it("on a Team Cloud, leaves out the bots this person may not restyle", async () => {
    fixture.team = { admin: false, me: { email: "me@example.test" } };
    fixture.bots = [
      roundBot,
      { ...bot, id: "edits", yourAccess: "edit" },
      { ...bot, id: "chats", yourAccess: "chat" },
      { ...bot, id: "my-mausbot", yourAccess: "chat", defaultBot: { person: "me@example.test" } },
      { ...bot, id: "their-mausbot", yourAccess: "chat", defaultBot: { person: "ada@example.test" } },
    ] as Bot[];
    await openEditor(roundBot);
    expect(everywhere()?.textContent).toBe("Give this body to the other bots (2)");
    click(everywhere());
    expect(fixture.dispatch.mock.calls.map(([action]) => action.botId)).toEqual(["edits", "my-mausbot"]);
  });

  it("is not offered once every bot wears this body, or while the bot shows a picture", async () => {
    fixture.bots = [roundBot, { ...bot, id: "cara", mascotBody: "circle" }];
    await openEditor(roundBot);
    expect(everywhere()).toBeNull();
    flushSync(() => root.unmount());
    root = createRoot(host);
    fixture.bots = [roundBot, { ...bot, id: "ada" }];
    await openEditor({ ...roundBot, avatarUrl: "/avatars/scout.png", avatarCrop: "circle" });
    expect(everywhere()).toBeNull();
  });
});
