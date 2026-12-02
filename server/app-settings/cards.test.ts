import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { SETTINGS_CARD_IDS } from "../../shared/app-settings.ts";
import { APP_SETTINGS_TOOL_DEFINITION } from "../drivers/agents-app-settings-tool.ts";
import { transcriptText } from "../replies.ts";
import type { BotRecord, Message } from "../store.ts";
import { SETTINGS_CARDS } from "./cards.ts";
import { createAppSettings, WRITE_BUDGET } from "./host.ts";

const ADDRESS = "macmini.tail1234.ts.net";
const SECRETS = [ADDRESS, "http://", "https://", "/pair#code=", "ABCD-EFGH-IJKL", "aibot_pair_"];
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

function fixture(options: { owner?: boolean; guest?: boolean; group?: boolean; here?: boolean; on?: true | null; cards?: false } = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), "settings-cards-"));
  dirs.push(dataDir);
  const messages: Array<Message & { threadId: string }> = [];
  const store = {
    appendMessage: (threadId: string, message: Record<string, unknown>) => {
      const row = { ...message, id: `m${messages.length + 1}`, threadId } as Message & { threadId: string };
      messages.push(row);
      return row as never;
    },
    bot: (id: string) => (id === "kiwi" ? ({ id: "kiwi", name: "Kiwi", color: "green", threadId: "t-kiwi" } as unknown as BotRecord) : undefined),
    messagesFor: () => messages as never,
    patchMessage: () => null,
  };
  const host = createAppSettings({
    store: store as never, dataDir, entries: [],
    turnOwner: () => (options.owner === false ? null : "owner"),
    guestDriven: () => options.guest === true,
    requestCredential: async () => ({ status: 500, body: {} }),
    connectorThread: () => (options.group ? { group: { id: "g", name: "Room" } as never } : null),
    language: () => "en",
    ...(options.cards === false ? {} : { cards: { here: () => options.here !== false, on: () => options.on ?? null } }),
  });
  const show = (card: unknown, generation = "g1") => host.handle({ action: "show_card", card }, { botId: "kiwi", threadId: "t-kiwi", generation });
  return { show, messages };
}


describe("app_settings show_card", () => {
  it("refuses unavailable or malformed ids without appending a row", async () => {
    const { show, messages } = fixture();
    for (const card of ["other-computers", "phone-pairing", "vault", "", undefined, 7, { id: "ai-sign-in" }, "__proto__", "constructor"]) {
      const answer = await show(card);
      expect(answer.status, String(card)).toBe(404);
      expect(String(answer.body.error)).toContain("Cards: ai-sign-in.");
    }
    expect(messages).toEqual([]);
  });

  it("posts only fixed action metadata and never reports sign-in state to the bot", async () => {
    const { show, messages } = fixture({ on: true });
    const answer = await show("ai-sign-in");
    expect(answer.status).toBe(200);
    expect(messages).toEqual([{ id: "m1", threadId: "t-kiwi", role: "bot", kind: "text", text: SETTINGS_CARDS["ai-sign-in"].text, settingsCard: { id: "ai-sign-in" } }]);
    expect(answer.body.text).toBe("Card shown: AI sign-in. Only the user can change it; you cannot, and you never see what the card shows. " + SETTINGS_CARDS["ai-sign-in"].guide);
    for (const on of [true, null] as const) {
      const result = await fixture({ on }).show("ai-sign-in");
      expect(String(result.body.text)).not.toMatch(/is (on|off) now|not known/);
    }
  });

  it("does not embed a control in a room and gives its current editing location", async () => {
    const { show, messages } = fixture({ group: true });
    const answer = await show("ai-sign-in");
    expect(answer.status).toBe(200);
    expect(String(answer.body.text)).toContain("No card shown:");
    expect(String(answer.body.text)).toContain("Settings → AI → Model connections");
    expect(messages).toEqual([]);
  });

  it("keeps credential material out of responses, stored rows and model replay", async () => {
    const { show, messages } = fixture();
    const answer = await show("ai-sign-in");
    const row = messages[0]!;
    const replayed = transcriptText(row, new Map());
    for (const text of [JSON.stringify(answer.body), JSON.stringify(row), replayed]) {
      for (const secret of SECRETS) expect(text, secret).not.toContain(secret);
    }
    expect(Object.keys(row).sort()).toEqual(["id", "kind", "role", "settingsCard", "text", "threadId"]);
    expect(replayed).toContain(SETTINGS_CARDS["ai-sign-in"].text);
    expect(replayed).toMatch(/^\[Records from a settings control /);
  });

  it("shows no control when the current client cannot host it", async () => {
    for (const options of [{ here: false }, { cards: false as const }]) {
      const { show, messages } = fixture(options);
      const answer = await show("ai-sign-in");
      expect(answer.status).toBe(200);
      expect(String(answer.body.text)).toContain("No card shown:");
      expect(String(answer.body.text)).toContain("Settings → AI");
      expect(messages).toEqual([]);
    }
  });

  it("requires the owner's own turn and refuses guest-driven requests", async () => {
    for (const options of [{ owner: false }, { guest: true }]) {
      const { show, messages } = fixture(options);
      expect((await show("ai-sign-in")).status).toBe(403);
      expect(messages).toEqual([]);
    }
  });

  it("retains the per-turn write budget", async () => {
    const { show, messages } = fixture();
    for (let index = 0; index < WRITE_BUDGET; index++) expect((await show("ai-sign-in")).status).toBe(200);
    expect((await show("ai-sign-in")).status).toBe(429);
    expect(messages).toHaveLength(WRITE_BUDGET);
  });

  it("offers only registered cards with no action to read or change the control", () => {
    const { properties } = APP_SETTINGS_TOOL_DEFINITION.inputSchema;
    expect(properties.card.enum).toEqual(["ai-sign-in"]);
    expect(Object.keys(SETTINGS_CARDS)).toEqual([...SETTINGS_CARD_IDS]);
    expect(properties.card.description).toBe("show_card: ai-sign-in " + SETTINGS_CARDS["ai-sign-in"].when + ".");
    expect(properties.action.enum).toContain("show_card");
    expect(APP_SETTINGS_TOOL_DEFINITION.description).toContain("Find and inspect settings");
    expect(properties.action.enum).toContain("set");
  });
});
