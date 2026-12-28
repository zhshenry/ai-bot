import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { expect, it } from "vitest";

import { launchVerificationServer } from "../../scripts/control-ai-bot.ts";
import { hostTimeout } from "../testing/host-timeout.ts";
import { browserAccountChecks, browserAccountNotice } from "./account-check.ts";

it.runIf(process.platform === "win32" && process.arch === "x64")("stops existing browser routines and interactive turns before using an unconfirmed partition", async () => {
  const owner = randomBytes(32).toString("base64url");
  const fixture = await launchVerificationServer({ ...process.env, AI_BOT_TEST_DESKTOP_OWNER_TOKEN: owner });
  const { url, dataDir } = fixture.info;
  const api = async (method: string, path: string, body?: object, status = 200) => {
    const result = await fetch(url + path, {
      method, headers: { "x-ai-bot-desktop-owner": owner, origin: url, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const value = await result.json() as any;
    expect(result.status, JSON.stringify(value)).toBe(status);
    return value;
  };
  try {
    const { bot } = await api("POST", "/api/bots", { name: "Monitor" }, 201);
    await api("PATCH", "/api/bots/" + bot.id, { computer: "browser", browser: true });
    const { routine } = await api("POST", "/api/routines", {
      name: "Quota", prompt: "Read the quota page", botId: bot.id,
      schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3600000 },
    }, 201);
    browserAccountChecks(dataDir, () => "chrome").stage("agent-browser", [bot.id]);
    const path = "/api/browser/account-check";
    const status = await api("GET", path + "?bot=" + bot.id);
    expect(status.required).toBe(true);
    await api("POST", path, { bot: bot.id, token: status.token }, 409);
    await api("POST", "/api/routines/" + routine.id + "/run", undefined, 201);
    await expect.poll(async () => (await api("GET", "/api/routines")).runs[0]?.error, {
      timeout: hostTimeout(10000),
    }).toContain(browserAccountNotice);
    await api("POST", "/api/bots/" + bot.id + "/messages", { text: "Check my quota." }, 202);
    await expect.poll(async () => JSON.stringify((await api("GET", "/api/threads/" + bot.threadId + "/messages")).messages), {
      timeout: hostTimeout(10000),
    }).toContain(browserAccountNotice);
    expect(existsSync(fixture.turnTracePath)).toBe(false);
    expect((await api("GET", path + "?bot=" + bot.id)).required).toBe(true);
  } finally { await fixture.close(); }
}, hostTimeout(40000));
