// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setWelcomingBot, stageIntro } from "@/lib/default-bot";
import { setLocale } from "@/lib/i18n";
import type { Bot, InstanceInfo, Message } from "@/state/store";

vi.mock("../../shared/retired-phone-access.json", () => ({ default: { enabled: true } }));

const f = vi.hoisted(() => ({
  state: {} as Record<string, unknown>, dispatch: vi.fn(), local: false, reduced: false,
  phones: [] as unknown[], found: null as unknown, detect: vi.fn(), requests: [] as string[],
}));
vi.mock("@/state/store", () => ({
  useStore: () => ({ state: f.state, dispatch: f.dispatch }),
  api: async (path: string) => {
    f.requests.push(path);
    if (path === "/api/phones") return { phones: f.phones };
    return {};
  },
}));
vi.mock("./mascot-clock", () => ({ usePrefersReducedMotion: () => f.reduced }));

vi.mock("./onboarding/ConnectAi", async () => {
  const { createElement: h } = await import("react");
  return { ConnectAiDialog: ({ onClose }: { onClose: () => void }) => h("div", { "data-connect-ai": "", onClick: onClose }) };
});
vi.mock("./onboarding/welcome-ai", () => ({ useWelcomeAi: () => null }));

vi.mock("@/lib/setup-import", () => ({
  localSetupImport: () => f.local,
  setupImportApi: { detect: async () => { f.detect(); return f.found; } },
}));
const { HelperIntro } = await import("./HelperIntro");
const { INTRO_TIMING, introLines } = await import("./SimpleHelperIntro");
const { chipAction, setupAction } = await import("./HelperSetup");
const { SIMPLE_BOT_BUBBLE } = await import("./chat-bubble");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const claude = (ready: boolean): InstanceInfo => ({ instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude",
  snapshot: { state: ready ? "available" : "unavailable", authenticated: ready }, models: { default: "m", options: [] } });
const maus = (extra: Partial<Bot> = {}): Bot => ({ id: "maus", threadId: "t", name: "MausBot", title: "", description: "", notifications: true,
  color: "chrome", unread: false, modelSelection: { instanceId: "claude", model: "m" }, messages: [], defaultBot: {}, chiefOfStaff: true, ...extra });
const intro: Message = { id: "intro", role: "bot", kind: "options", at: 1, helperIntro: true, text: "Hey! I'm MausBot. I'm new here.",
  card: { title: "Hey! I'm MausBot. I'm new here.", subtitle: "", options: ["What are my bots up to?"] } };

let host: HTMLDivElement, root: Root;
const lines = () => [...host.querySelectorAll("[data-helper-line]")].map((node) => node.textContent);
const chips = () => [...host.querySelectorAll<HTMLElement>("[data-helper-step]")].map((node) => node.dataset.helperStep);
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => {}); };
const show = async (answered = false) => {
  await act(async () => { root.render(createElement(HelperIntro, { botId: "maus", message: intro, answered })); });
  await settle();
};
const tick = async (ms: number) => {
  await act(async () => { vi.advanceTimersByTime(ms); });
  await settle();
};

beforeEach(() => {
  setLocale("en");
  f.dispatch.mockReset();
  f.detect.mockReset();
  f.local = false;
  f.reduced = false;
  f.phones = [];
  f.found = null;
  f.requests = [];
  f.state = { bots: [maus()], instances: [claude(true)], config: { profile: { name: "" } } };
  stageIntro(null);
  setWelcomingBot(null);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe("what MausBot says first", () => {
  it("as the Chief says only who it is and what it does, never using the person's name", () => {
    const said = [
      "Hey! I'm MausBot. I'm new here.",
      "I'm here to be your Chief of Staff. I can manage your other bots. Task me with anything. I'll make sure it gets to the right bot.",
    ];
    expect(introLines({ name: "MausBot", chief: true })).toEqual(said);
    expect(introLines({ name: "MausBot", chief: true, person: "Ada" })).toEqual(said);
    expect(introLines({ name: "MausBot", chief: true, team: "Acme" })[1]).toBe(`${said[1]} On Acme, I'm here for you and look after your own bots.`);
  });

  it("keeps a helper's lines for a MausBot that is not the Chief", () => {
    expect(introLines({ name: "MausBot", chief: false })[0]).toBe("Hi! I'm MausBot, your helper for everything here.");
    expect(introLines({ name: "MausBot", chief: false, person: "Ada" })[0]).toBe("Hi Ada! I'm MausBot, your helper for everything here.");
    const member = introLines({ name: "MausBot", chief: false, team: "Acme" });
    expect(member[1]).toBe("Ask me how to do anything here. I can set up bots, apps and routines with you. On Acme, I'm here for you and look after your own bots.");
  });

});

describe("in the chat", () => {
  it.each(["en", "zh"] as const)("draws only the greeting and role as the chat's own bubbles in %s", async (locale) => {
    setLocale(locale);
    await show();
    expect(lines()).toEqual(introLines({ name: "MausBot", chief: true }));
    expect(lines()).toHaveLength(2);
    expect(host.querySelector("[data-helper-followup]")).toBeNull();
    const first = host.querySelector<HTMLElement>('[data-helper-line="0"]')!;
    expect(first.dataset.chatBubble, "the chat's own Simple bubble").toBe("simple");
    expect(first.className).toContain(SIMPLE_BOT_BUBBLE);
    expect(chips()).toEqual(["phone"]);
    expect(f.requests.filter(path => path.endsWith("/helper-followup"))).toEqual([]);
  });

  it("keeps a team member's introduction without a workspace or AI status summary", async () => {
    f.state = { ...f.state, bots: [maus({ chiefOfStaff: false, defaultBot: { person: "dana@acme.test" } })], instances: [], config: { team: { name: "Acme" } } };
    await show();
    expect(lines()).toEqual(introLines({ name: "MausBot", chief: false, team: "Acme" }));
    expect(chips()).toEqual([]);
    expect(f.requests.filter(path => path.endsWith("/helper-followup"))).toEqual([]);
  });

  it("shows three chips at most, AI first, and one tapped makes room for the next", async () => {
    f.state = { ...f.state, instances: [claude(false)] };
    await show();
    expect(lines()).toHaveLength(2);
    expect(chips()).toEqual(["ai", "phone"]);
    await act(async () => { host.querySelector<HTMLElement>('[data-helper-step="phone"]')!.click(); });
    expect(f.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "toggleAppSettings", section: "devices" }));
    expect(chips()).toEqual(["ai"]);
  });

  it("opens the Connect an AI dialog in place from its chip, not Settings", async () => {
    f.state = { ...f.state, instances: [claude(false)] };
    await show();
    await act(async () => { host.querySelector<HTMLElement>('[data-helper-step="ai"]')!.click(); });
    expect(host.querySelector("[data-connect-ai]")).not.toBeNull();
    expect(f.dispatch).not.toHaveBeenCalled();
  });

  it("never counts OpenCode's free model as the person's own AI", async () => {
    f.state = { ...f.state, instances: [{ instanceId: "opencodeGo", driverKind: "opencodeGo", displayName: "OpenCode",
      snapshot: { state: "available", authenticated: true, freeFallback: true }, models: { default: "m", options: [] } }] };
    await show();
    expect(lines()).toHaveLength(2);
    expect(chips()[0]).toBe("ai");
  });

  it("does not scan for or offer to import local skills in the welcome", async () => {
    f.local = true;
    f.found = { skills: [{ name: "pdf", source: "claudeCode" }], tools: [] };
    await show();
    expect(chips()).toEqual(["phone"]);
    expect(host.querySelector('[data-helper-step="import"]')).toBeNull();
    expect(f.detect).not.toHaveBeenCalled();
  });

  it("drops the chips once the person has written, and no longer looks for skills", async () => {
    f.local = true;
    await show(true);
    expect(lines()).toHaveLength(2);
    expect(chips()).toEqual([]);
    expect(f.detect).not.toHaveBeenCalled();
    expect(f.requests).toEqual([]);
  });

  it("opens the app's own flow for each chip", () => {
    expect(chipAction("apps")).toEqual({ type: "togglePlugins", open: true, surface: "apps" });
    expect(chipAction("phone")).toMatchObject({ type: "toggleAppSettings", section: "devices" });
  });

  it("says nothing while the Chief step still introduces MausBot", async () => {
    setWelcomingBot("maus");
    await show();
    expect(host.querySelector("[data-helper-intro]")).toBeNull();
  });
});

describe("as a first run lands in the chat", () => {
  it("arrives as two lines and setup chips without creating or typing a follow-up", async () => {
    vi.useFakeTimers();
    stageIntro("maus");
    await show();
    expect(lines()).toEqual([]);
    await tick(INTRO_TIMING.first);
    expect(lines()).toHaveLength(1);
    await tick(INTRO_TIMING.line);
    expect(lines()).toHaveLength(2);
    expect(chips()).toEqual([]);
    await tick(INTRO_TIMING.chips);
    expect(chips()).toEqual(["phone"]);
    await tick(10_000);
    await show();
    expect(lines()).toHaveLength(2);
    expect(host.querySelector("[data-helper-typing]")).toBeNull();
    expect(host.querySelector("[data-helper-followup]")).toBeNull();
    expect(f.requests.filter(path => path.endsWith("/helper-followup"))).toEqual([]);
  });

  it("also stops at two lines with no AI", async () => {
    vi.useFakeTimers();
    f.state = { ...f.state, instances: [claude(false)] };
    stageIntro("maus");
    await show();
    await tick(INTRO_TIMING.first);
    await tick(INTRO_TIMING.line);
    await tick(10_000);
    expect(lines()).toHaveLength(2);
    expect(host.querySelector("[data-helper-typing]")).toBeNull();
    expect(chips()).toEqual(["ai", "phone"]);
    expect(f.requests.filter(path => path.endsWith("/helper-followup"))).toEqual([]);
  });

  it("shows both lines at once with reduced motion without a follow-up request", async () => {
    f.reduced = true;
    stageIntro("maus");
    await show();
    expect(f.requests.filter(path => path.endsWith("/helper-followup"))).toEqual([]);
    expect(lines()).toHaveLength(2);
    expect(chips()).toEqual(["phone"]);
  });
});

describe("saved welcomes and setup actions", () => {
  it("restores the same two bubbles without a second set of welcome questions", async () => {
    await show();
    expect(lines()).toEqual(introLines({ name: "MausBot", chief: true }));
    expect(host.querySelector("[data-helper-ask]")).toBeNull();
    expect(chips()).toEqual(["phone"]);
    expect(f.requests.filter(path => path.endsWith("/helper-followup"))).toEqual([]);
  });

  it("drops the asks and setup once they were answered or dismissed, keeping what it said", async () => {
    await show(true);
    expect(host.querySelector('[data-helper-intro="intro"]')).not.toBeNull();
    expect(host.querySelector("[data-helper-ask]")).toBeNull();
    expect(chips()).toEqual([]);
  });

  it("opens the app's own flow for each setup step", () => {
    expect(setupAction("ai")).toEqual({ type: "toggleAppSettings", open: true, section: "engines" });
    expect(setupAction("bots")).toEqual({ type: "newBot" });
    expect(setupAction("apps")).toEqual({ type: "togglePlugins", open: true, surface: "apps" });
    expect(setupAction("phone")).toMatchObject({ type: "toggleAppSettings", section: "devices" });
  });
});
