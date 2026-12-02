import { describe, expect, it } from "vitest";
import { canonicalClientState, canonicalStoredFormat, isRetiredCompanionHeader, isStoredSessionCredential, migrateClientStorage, storedSessionCookie } from "./storage-identity.mjs";
import { normalizeRuntimeEnvironment } from "./runtime-identity.cjs";

function storage(initial: Record<string, string>, quota = false) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    get length() { return data.size; },
    key: (index: number) => [...data.keys()][index] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { if (quota) throw new Error("quota"); data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
}

describe("stored identity migration", () => {
  it("reads existing session credentials while rejecting retired companion transports", () => {
    expect(isStoredSessionCredential("omb_sess_saved")).toBe(true);
    expect(isStoredSessionCredential("aibot_sess_current")).toBe(true);
    expect(isStoredSessionCredential("Bearer attacker")).toBe(false);
    const cookies = new Map([["omb_session_1_env", "saved"]]);
    expect(storedSessionCookie(cookies, "aibot_session_1_env")).toBe("saved");
    cookies.set("aibot_session_1_env", "current");
    expect(storedSessionCookie(cookies, "aibot_session_1_env")).toBe("current");
    for (const header of ["x-omb-companion", "x-ai-bot-companion-device"]) expect(isRetiredCompanionHeader(header)).toBe(true);
    expect(isRetiredCompanionHeader("authorization")).toBe(false);
  });
  it("keeps drafts and preferences, prefers current values, and removes retired layout toggles", () => {
    const value = storage({ "omb-drafts": "draft", "openmausbot.callMode.v1": "talk", "omb-theme": "old", "aibot-theme": "current", "omb-advanced-mode": "1", unrelated: "keep" });
    migrateClientStorage(value);
    expect(Object.fromEntries(value.data)).toEqual({ "aibot-drafts": "draft", "aibot.callMode.v1": "talk", "aibot-theme": "current", unrelated: "keep" });
    migrateClientStorage(value);
    expect(value.length).toBe(4);
  });

  it("preserves the original value when storage refuses the replacement", () => {
    const value = storage({ "omb-drafts": "draft" }, true);
    migrateClientStorage(value);
    expect(Object.fromEntries(value.data)).toEqual({ "omb-drafts": "draft" });
  });

  it("normalizes known backup state while keeping unknown fields for the caller to reject", () => {
    expect(canonicalClientState({ "omb-skin": "midnight", "aibot-skin": "daylight", "openmausbot.sidebarToolsLayout": "old", unknown: "reject" }))
      .toEqual({ "aibot-skin": "daylight", unknown: "reject" });
    expect(canonicalStoredFormat("openmaus.package")).toBe("aibot.package");
    expect(canonicalStoredFormat("openmaus.unknown")).toBe("openmaus.unknown");
  });

  it("normalizes the old environment before delegation without retaining duplicate secrets", () => {
    const value: Record<string, string | undefined> = { OMB_PORT: "9000", OMB_DATA_DIR: "/old", AI_BOT_DATA_DIR: "/current", OMB_OPENAI_API_KEY: "fixture", OPENMAUSBOT_TOKEN: "discard", PATH: "/bin" };
    expect(normalizeRuntimeEnvironment(value)).toEqual({ AI_BOT_PORT: "9000", AI_BOT_DATA_DIR: "/current", AI_BOT_OPENAI_API_KEY: "fixture", PATH: "/bin" });
  });

  it("normalizes Windows spellings without retaining old control-plane secrets", () => {
    const value = { omb_cloud_ready_token: "old", AI_BOT_CLOUD_READY_TOKEN: "current", OpenMausBot_Token: "retired", MausBot_Key: "retired" };
    expect(normalizeRuntimeEnvironment(value)).toEqual({ AI_BOT_CLOUD_READY_TOKEN: "current" });
  });
});
