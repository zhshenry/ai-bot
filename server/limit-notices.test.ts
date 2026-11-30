import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { LimitNotices, UNNAMED_STRETCH_MS, limitNoticeText, signedOutNoticeText } from "./limit-notices.ts";
import { UNNAMED_LIMIT_MS } from "./limit-resets.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function notices(now: { at: number }) {
  const dir = mkdtempSync(join(tmpdir(), "aibot-limit-notices-"));
  dirs.push(dir);
  return { file: join(dir, "limit-notices.json"), make: () => new LimitNotices(join(dir, "limit-notices.json"), () => now.at) };
}

describe("one notice per bot for each stretch of a limit", () => {
  it("says it once while the limit lasts, again after it reset, and remembers it across a restart", () => {
    const now = { at: 1_000_000 };
    const { make } = notices(now);
    const ledger = make();
    const resetsAt = now.at + 60 * 60_000;
    expect(ledger.first("kai", "codex", resetsAt)).toBe(true);
    for (let turn = 0; turn < 5; turn += 1) expect(ledger.first("kai", "codex", resetsAt)).toBe(false);
    expect(ledger.first("rosa", "codex", resetsAt), "another bot hears it once too").toBe(true);
    expect(make().first("kai", "codex", resetsAt), "after a restart").toBe(false);
    now.at = resetsAt + 1;
    expect(ledger.first("kai", "codex", now.at + 60_000), "a new stretch").toBe(true);
  });

  it("keeps a limit that named no reset one stretch through the retry after its hour, and ends it when the engine works", () => {
    const now = { at: 5_000_000 };
    const ledger = notices(now).make();
    expect(ledger.first("kai", "codex")).toBe(true);
    now.at += UNNAMED_LIMIT_MS + 60_000;
    expect(ledger.first("kai", "codex"), "the hourly retry, refused again").toBe(false);
    now.at += UNNAMED_LIMIT_MS + 60_000;
    expect(ledger.first("kai", "codex"), "still refusing: the same stretch").toBe(false);
    ledger.ended("kai", "codex");
    expect(ledger.first("kai", "codex")).toBe(true);
    now.at += UNNAMED_STRETCH_MS + 1;
    expect(ledger.first("kai", "codex"), "no refusal for the whole stretch: a new one").toBe(true);
  });
});

describe("the notice", () => {
  it("says a scheduled line again only once its interval has passed, whatever was refused in between", () => {
    const now = { at: 1_000 };
    const ledger = notices(now).make();
    expect(ledger.due("every", "signed-out", 1_000)).toBe(true);
    expect(ledger.due("every", "signed-out", 1_000)).toBe(false);
    now.at += 999;
    expect(ledger.due("every", "signed-out", 1_000)).toBe(false);
    now.at += 1;
    expect(ledger.due("every", "signed-out", 1_000)).toBe(true);
  });

  it("does not let an older, longer mark silence a scheduled line", () => {
    const now = { at: 1_000 };
    const ledger = notices(now).make();
    expect(ledger.first("every", "signed-out", now.at + 30 * 24 * 60 * 60_000)).toBe(true);
    expect(ledger.due("every", "signed-out", 1_000), "a thirty-day mark is no schedule").toBe(true);
    expect(ledger.due("every", "signed-out", 1_000)).toBe(false);
  });

  it("names up to three bots waiting for sign-in", () => {
    const base = { engine: "Claude", bot: "Kai", where: "on the Cloud" };
    expect(signedOutNoticeText({ ...base, stuck: ["Kai"] })).toBe("Claude is signed out on the Cloud. Sign in again in Settings → AI to keep using it. Until then Kai can't run.");
    expect(signedOutNoticeText({ ...base, stuck: ["Kai", "Rosa"] })).toContain("Until then Kai and Rosa can't run.");
    expect(signedOutNoticeText({ ...base, stuck: ["Kai", "Rosa", "Lin"] })).toContain("Until then Kai, Rosa and Lin can't run.");
    expect(signedOutNoticeText({ ...base, stuck: ["Kai", "Rosa", "Lin", "Ada", "Bo"] })).toContain("Until then Kai, Rosa, Lin and 2 more can't run.");
    expect(signedOutNoticeText({ ...base, stuck: [] })).toBe("Claude is signed out on the Cloud. Sign in again in Settings → AI to keep using it.");
  });

  it("reports limits and offers a manual model change without promising a backup", () => {
    expect(limitNoticeText({ engine: "Pi primary", bot: "Kai" })).toBe("Pi primary reached its limit, so Kai waits. You can choose another model in its settings.");
    expect(limitNoticeText({ engine: "Pi primary", bot: "Kai", credits: true })).toContain("extra usage credits are used up, so Kai waits.");
    expect(limitNoticeText({ engine: "Pi primary", bot: "Kai", resetsAt: Date.now() + 60_000 }, "UTC")).toMatch(/limit until .+, so Kai waits until then/);
  });
});
