import "../testing/scrub-ambient-aibot-env.ts";

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { inBotShell } from "./bot-shell.ts";
import { openClient } from "./client.ts";
import { cliConfigDir, SavedServers } from "./saved-servers.ts";

const home = mkdtempSync(join(tmpdir(), "aibot-saved-"));
afterAll(() => removeTempDir(home));

const server = { url: "http://127.0.0.1:8799", environmentId: "env-1", label: "Studio", sessionId: "s1", scopes: ["admin", "client"], expiresAt: 1 };

describe("saved servers", () => {
  it("lives under the command's own HOME or XDG_CONFIG_HOME, never the process's", () => {
    expect(cliConfigDir({ HOME: "/h" }, "win32")).toBe(join("/h", ".config", "aibot"));
    expect(cliConfigDir({ HOME: "/h", XDG_CONFIG_HOME: "/x" }, "linux")).toBe(join("/x", "aibot"));
    expect(cliConfigDir({ USERPROFILE: "C:\\u", APPDATA: "C:\\a" }, "win32")).toBe(join("C:\\a", "aibot"));
    expect(cliConfigDir({}, "linux")).toBeNull();
  });

  it("sends a saved session only to the exact address it was made at, and never from a bot's shell", async () => {
    const env = { HOME: join(home, "send") };
    const saved = new SavedServers({ env, platform: "linux" });
    saved.save("local", server, "aibot_sess_saved");
    const request = vi.fn(async () => ({}));
    const headers = () => (request.mock.calls.at(-1) as unknown as [string, RequestInit, string]);

    const current = await openClient({}, { env, request, saved }, true);
    expect(current).toMatchObject({ baseUrl: server.url, explicit: true, identity: { kind: "saved", name: "local" } });
    await current.json("/api/bots");
    expect(new Headers(headers()[1].headers).get("authorization")).toBe("Bearer aibot_sess_saved");

    const elsewhere = await openClient({ url: "http://127.0.0.1:18799" }, { env, request, saved }, true);
    await elsewhere.json("/api/bots");
    expect(elsewhere.identity).toEqual({ kind: "none" });
    expect(new Headers(headers()[1].headers).has("authorization")).toBe(false);

    const named = await openClient({ port: "8799" }, { env, request, saved }, true);
    expect(named.identity).toMatchObject({ kind: "saved" });

    // In a bot's shell main.ts passes no saved servers at all, so the person's session is never read.
    expect(inBotShell({ AI_BOT_DESKTOP_PARENT: "1" })).toBe(true);
    expect(inBotShell({ AI_BOT_HOOK_TOKEN_FILE: "/tmp/x" })).toBe(true);
    expect(inBotShell({ AI_BOT_COMMS_TOKEN: "t" })).toBe(true);
    expect(inBotShell({ AI_BOT_ENGINE_TAG: "0123456789abcdef0123456789abcdef" })).toBe(true);
    expect(inBotShell({ HOME: "/h", AI_BOT_PORT: "8799", AI_BOT_DATA_DIR: "/d" })).toBe(false);
  });
});
