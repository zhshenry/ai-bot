import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, it } from "vitest";
import { launchVerificationServer } from "../../scripts/control-ai-bot.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { hostTimeout } from "../testing/host-timeout.ts";

it("allows only the connecting desktop chat to use a personal view and rejects stale sends", async () => {
  const folder = mkdtempSync(join(tmpdir(), "aibot-personal-fixture-"));
  const binaryPath = join(folder, "fixture.cjs");
  writeFileSync(binaryPath, '#!/usr/bin/env node\nconsole.log("agent-browser 0.45.0");\n', { mode: 0o755 });
  const owner = randomBytes(32).toString("base64url");
  const fixture = await launchVerificationServer({ ...process.env, AI_BOT_TEST_DESKTOP_OWNER_TOKEN: owner },
    undefined, undefined, { binaryPath, executablePath: binaryPath });
  const { url } = fixture.info;
  const api = async (method: string, path: string, body: object | undefined, status = 200, view?: string) => {
    const res = await fetch(url + path, {
      method, headers: { "x-ai-bot-desktop-owner": owner, origin: url, "content-type": "application/json",
        ...(view ? { "x-ai-bot-personal-view": view } : {}) },
      body: JSON.stringify(body),
    });
    const result = await res.json() as any;
    expect(res.status, JSON.stringify(result)).toBe(status);
    return result;
  };
  try {
    const { bot } = await api("POST", "/api/bots", { name: "Account fixture" }, 201);
    const path = "/api/bots/" + bot.id;
    await api("PATCH", path, { computer: "browser", browser: true });
    const scope = { botId: bot.id, threadId: bot.threadId };
    const personal = "/api/browser/personal";
    await api("POST", personal, { ...scope, action: "connect" }, 400);
    await api("POST", personal, { ...scope, action: "connect", profile: "missing" }, 409);
    const direct = await api("POST", personal, { ...scope, action: "connect", profile: null });
    expect(direct.view).toBeTruthy();
    expect((await api("GET", "/api/config", undefined)).browserProfiles ?? []).toEqual([]);
    await api("POST", personal, { ...scope, action: "disconnect", view: direct.view });
    await api("POST", personal, { ...scope, action: "renew", view: direct.view }, 409);
    await api("PATCH", "/api/config", { browserProfiles: [{ id: "mine", name: "Mine", browser: "chrome" }] });
    await api("POST", personal, { ...scope, action: "connect", profile: null }, 409);
    const { view } = await api("POST", personal, { ...scope, action: "connect", profile: "mine" });
    expect(view).toBeTruthy();
    await api("POST", personal, { ...scope, action: "renew", view: "wrong" }, 409);
    await api("POST", personal, { ...scope, action: "renew", view });
    const send = (status: number, key?: string) => api("POST", path + "/messages", {
      text: "Say hello", threadId: bot.threadId, sendId: randomUUID(),
    }, status, key);
    await send(409);
    await send(409, "wrong");
    expect(existsSync(fixture.turnTracePath)).toBe(false);
    await send(202, view);
    await expect.poll(() => existsSync(fixture.turnTracePath), { timeout: hostTimeout(12000) }).toBe(true);
    await api("POST", personal, { ...scope, action: "disconnect", view });
    await send(409, view);
    await api("POST", personal, { ...scope, action: "renew", view }, 409);
  } finally {
    await fixture.close();
    await removeTempDir(folder);
  }
}, hostTimeout(45000));
