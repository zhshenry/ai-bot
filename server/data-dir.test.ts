// Modified for AI Bot: independent default data folder.
import { join } from "node:path";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";

import { defaultDataDir, testRunSignal } from "./data-dir.ts";

const REAL = join("/fake-account", "person");
const ELSEWHERE = join("/fake-temp", "aibot-test-home-1");
const resolved = (env: Record<string, string | undefined>, home: string) => defaultDataDir(env, () => home, () => REAL);

describe("the default data folder", () => {
  it("uses .aibot even when older product folders exist, and honors explicit directories", () => {
    const home = mkdtempSync(join(tmpdir(), "ai-bot-data-compat-"));
    try {
      const current = join(home, ".aibot");
      for (const name of [".onobot", ".ai-bot", ".aibot", ".opengrokbot"]) mkdirSync(join(home, name));
      expect(defaultDataDir({}, () => home, () => null)).toBe(current);
      expect(defaultDataDir({ AI_BOT_DATA_DIR: "explicit-new" }, () => home)).toBe("explicit-new");
      expect(defaultDataDir({ ONOBOT_DATA_DIR: "explicit-legacy" }, () => home)).toBe("explicit-legacy");
      mkdirSync(current);
      expect(defaultDataDir({}, () => home, () => null)).toBe(current);
    } finally { rmSync(home, { recursive: true, force: true }); }
  });
  it("is .aibot under the home in a normal run, whatever the home is", () => {
    expect(resolved({}, REAL)).toBe(join(REAL, ".aibot"));
    expect(resolved({ NODE_ENV: "production" }, REAL)).toBe(join(REAL, ".aibot"));
    expect(resolved({ AI_BOT_BENCH: "0" }, REAL)).toBe(join(REAL, ".aibot"));
  });

  it("never asks for the account's home in a normal run", () => {
    expect(defaultDataDir({}, () => REAL, () => { throw new Error("read the account's home"); })).toBe(join(REAL, ".aibot"));
  });

  it.each([{ VITEST: "true" }, { NODE_ENV: "test" }, { AI_BOT_BENCH: "1" }])("refuses the real home's folder in a test or benchmark run: %o", (env) => {
    expect(() => resolved(env, REAL)).toThrow(/AI_BOT_DATA_DIR is not set.*before the process starts/);
    expect(() => resolved(env, join(REAL, "."))).toThrow(/refusing to use the real data folder/);
  });

  it("names what marked the run", () => {
    expect(() => resolved({ AI_BOT_BENCH: "1" }, REAL)).toThrow(/^AI_BOT_BENCH=1 marks/);
    expect(testRunSignal({ NODE_ENV: "test" })).toBe("NODE_ENV=test");
    expect(testRunSignal({ NODE_ENV: "development", AI_BOT_BENCH: "" })).toBeNull();
  });

  it("accepts a redirected home in a test run, and one inside the real home", () => {
    expect(resolved({ VITEST: "true" }, ELSEWHERE)).toBe(join(ELSEWHERE, ".aibot"));
    expect(resolved({ NODE_ENV: "test" }, join(REAL, "AppData", "Local", "Temp", "aibot-test-home-1"))).toBe(join(REAL, "AppData", "Local", "Temp", "aibot-test-home-1", ".aibot"));
  });

  it("takes AI_BOT_DATA_DIR as given in every kind of run, and treats an empty one as unset", () => {
    expect(resolved({ AI_BOT_BENCH: "1", AI_BOT_DATA_DIR: join(REAL, "bench-data") }, REAL)).toBe(join(REAL, "bench-data"));
    expect(resolved({ AI_BOT_DATA_DIR: "" }, ELSEWHERE)).toBe(join(ELSEWHERE, ".aibot"));
    expect(() => resolved({ AI_BOT_BENCH: "1", AI_BOT_DATA_DIR: "" }, REAL)).toThrow(/AI_BOT_DATA_DIR is not set/);
  });

  it("does not refuse where the account has no home entry", () => {
    expect(defaultDataDir({ NODE_ENV: "test" }, () => REAL, () => null)).toBe(join(REAL, ".aibot"));
  });
});
