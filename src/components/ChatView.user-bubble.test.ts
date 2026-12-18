import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { serializeCitation } from "@/lib/citations";
import type { Bot, InstanceInfo } from "@/state/store";

const fixture = vi.hoisted(() => ({ colorMine: false, advanced: false }));

vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: { ...original.initialState, instances: [{ instanceId: "test", driverKind: "codex", displayName: "Test" } as InstanceInfo] }, dispatch: vi.fn() }) };
});
vi.mock("./DesktopCapabilities", () => ({
  useDesktopCapabilities: () => ({ capabilities: { dictation: { available: false }, host: { packaged: true, platform: "other" }, localComputer: { available: false, reasonCode: "x", message: "" } }, ready: true }),
  useCaptionChrome: () => ({}),
}));
vi.mock("@/lib/thread-preferences", () => ({ useShowThreads: () => false, useShowThreadsChoice: () => false, setShowThreads: vi.fn() }));

vi.mock("@/lib/cloud-guest", () => ({ useCanWriteIn: () => true, useReactor: () => "user" }));
vi.mock("./ModelPicker", () => ({ ModelPicker: () => null }));
vi.mock("./ApprovalModeSelector", () => ({ ApprovalModeSelector: () => null }));
vi.mock("@/lib/user-bubble-preference", () => ({ useColorUserBubbles: () => fixture.colorMine }));

const { ChatView } = await import("./ChatView");
const { userBubbleTone } = await import("@/lib/user-bubble-tone");
const { toOklch } = await import("@/lib/color-contrast");
const { onoColor } = await import("@/lib/ono-mascot");

const bot: Bot = {
  id: "bot", threadId: "selected", name: "Sample", title: "", description: "", color: "yellow",
  notifications: true, unread: false, busy: false, messages: [
    { id: "u", role: "user", kind: "text", at: 1, text: "hello from me" },
    { id: "b", role: "bot", kind: "text", at: 2, text: "hello back" },
  ],
  modelSelection: { instanceId: "test", model: "profile-default" },
  tasks: [{ threadId: "selected", title: "Selected", createdAt: 1, busy: false, activity: "idle", modelSelection: { instanceId: "test", model: "thread-model" }, approvalMode: "ask" }],
};

afterEach(() => { fixture.colorMine = false; fixture.advanced = false; setLocale("en"); vi.unstubAllGlobals(); });

beforeEach(() => {
  vi.stubGlobal("window", {});
});

describe("bot-colored user bubbles", () => {
  it.each(["", "Overall feedback"])("keeps each comment under its source and separate from '%s'", (body) => {
    const quotes = ["Overlay", "Description", "Owner", "Severity"].map((quote, i) => serializeCitation({
      kind: "citation", version: 1, id: String(i), quote, comment: "Note " + i, size: quote.length,
      source: { ownerType: "bot", ownerId: bot.id, threadId: bot.threadId, messageId: "b", start: 0, end: quote.length, prefix: "", suffix: "" },
    }));
    const text = [...quotes, body].join("\n\n");
    const html = renderToStaticMarkup(createElement(ChatView, { bot: { ...bot, messages: [{ ...bot.messages[0], text }] } }));
    expect(html).toMatch(/>Overlay<.*Note 0.*>Description<.*Note 1.*>Owner<.*Note 2.*>Severity<.*Note 3/s);
    expect(html.match(/Note \d/g)).toHaveLength(4);
    if (body) expect(html.indexOf(body)).toBeGreaterThan(html.indexOf("Note 3"));
  });

  it("uses the blue default portrait hue when the saved colour is chrome", () => {
    fixture.colorMine = true;
    const html = renderToStaticMarkup(createElement(ChatView, { bot: { ...bot, color: "chrome", mascotBody: "cursor" } }));
    const background = html.match(/data-look="user-bubble"[^>]*style="[^"]*background-color:([^;]+)/)?.[1];
    expect(background).toBeDefined();
    expect(toOklch(background!).c).toBeGreaterThan(0.1);
    expect(toOklch(background!).h).toBeGreaterThan(230);
    expect(toOklch(background!).h).toBeLessThan(280);
    expect(html.match(/<button[^>]*data-call-button="composer"[^>]*>/)?.[0]).toContain(`background-color:${background}`);
  });

  it("keeps the skin bubble when the setting is off", () => {
    const html = renderToStaticMarkup(createElement(ChatView, { bot }));
    expect(html).toContain("bg-bubble-user");
    expect(html).not.toContain("user-bubble-colored");
    expect(html).toContain("hello from me");
    expect(html.match(/<button[^>]*data-call-button="composer"[^>]*>/)?.[0]).toContain("background-color:var(--color-bubble-user)");
  });

  it("paints the person's bubble in one flat tone of the bot, with readable text", () => {
    fixture.colorMine = true;
    const tone = userBubbleTone("yellow", onoColor("yellow").base);
    const html = renderToStaticMarkup(createElement(ChatView, { bot }));
    expect(html).toContain("user-bubble-colored");
    expect(html).toContain(`background-color:${tone.background}`);
    expect(html).toContain("background-image:none");
    expect(html).not.toContain(tone.gradient);
    expect(html).toContain(`--color-ink:${tone.ink}`);
    expect(html).toContain("hello from me");
    const mine = html.indexOf("user-bubble-colored");
    const reply = html.indexOf("hello back");
    expect(mine).toBeGreaterThan(-1);
    expect(html.slice(reply - 80, reply)).not.toContain(tone.background);
  });

  it("follows a custom portrait tint when the bot's saved colour is different", () => {
    fixture.colorMine = true;
    const tinted: Bot = { ...bot, color: "blue", mascotBody: "ono-ring", mascotBodyColor: "#d84f8b" };
    const html = renderToStaticMarkup(createElement(ChatView, { bot: tinted }));
    const background = html.match(/data-look="user-bubble"[^>]*style="[^"]*background-color:([^;]+)/)?.[1];
    expect(background).toBe(userBubbleTone("blue", "#d84f8b").background);
    expect(background).not.toBe(userBubbleTone("blue").background);
    expect(html.match(/<button[^>]*data-call-button="composer"[^>]*>/)?.[0]).toContain(`background-color:${background}`);
  });

  it("keeps the configured bot colour for an uploaded photo", () => {
    fixture.colorMine = true;
    const photo: Bot = { ...bot, color: "chrome", avatarUrl: "/api/attachments/test-avatar.png", avatarCrop: "circle" };
    const html = renderToStaticMarkup(createElement(ChatView, { bot: photo }));
    const background = html.match(/data-look="user-bubble"[^>]*style="[^"]*background-color:([^;]+)/)?.[1];
    expect(background).toBe(userBubbleTone("chrome").background);
  });
});

it("shows a steered message as an ordinary user bubble in English and Chinese", () => {
  const steered: Bot = {
    ...bot,
    messages: [{ ...bot.messages[0]!, steered: true }, bot.messages[1]!],
  };
  const bubble = (html: string) => {
    const start = html.indexOf('data-look="user-bubble"');
    const end = html.indexOf('data-look="bot-bubble"');
    return html.slice(start, end);
  };
  for (const locale of ["en", "zh"] as const) {
    setLocale(locale);
    const plain = renderToStaticMarkup(createElement(ChatView, { bot }));
    const html = renderToStaticMarkup(createElement(ChatView, { bot: steered }));
    expect(bubble(html)).toBe(bubble(plain));
    expect(html).toContain("hello from me");
    expect(html).not.toContain("sent mid-turn");
    expect(html).not.toContain("在轮次中途发送");
    expect(html).not.toContain("It saw this before its next step");
    expect(html).not.toContain("它在同一轮次里");
  }
});

it.each([["Simple", false], ["Advanced", true]] as const)("finishes the bot's bubble with the sheen and inset line in %s mode, and not the person's", (_mode, advanced) => {
  fixture.advanced = advanced;
  const html = renderToStaticMarkup(createElement(ChatView, { bot }));
  const classOf = (look: string) => html.match(new RegExp(`<div[^>]*data-look="${look}"[^>]*>`))?.[0].match(/class="([^"]*)"/)?.[1]?.split(" ") ?? [];
  expect(classOf("bot-bubble")).toEqual(expect.arrayContaining(["bg-card", "bubble-finish"]));
  expect(classOf("user-bubble")).not.toContain("bubble-finish");
});
