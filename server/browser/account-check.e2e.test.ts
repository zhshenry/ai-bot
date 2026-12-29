import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

import { launchVerificationServer } from "../../scripts/control-ai-bot.ts";
import { hostTimeout } from "../testing/host-timeout.ts";

it.runIf(process.platform === "win32" && process.arch === "x64")("keeps ordinary routines and interactive browsing available with stale confirmation records", async () => {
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
    mkdirSync(join(dataDir, "browser"), { recursive: true });
    const record = join(dataDir, "browser", "account-check-agent-browser.json");
    const before = JSON.stringify({ change: "00000000-0000-4000-a000-000000000000", bots: { [bot.id]: null } });
    writeFileSync(record, before);
    const path = "/api/browser/account-check";
    await api("GET", path + "?bot=" + bot.id, undefined, 404);
    await api("POST", path, { bot: bot.id, token: "stale" }, 404);
    expect(readFileSync(record, "utf8")).toBe(before);
    await api("POST", "/api/routines/" + routine.id + "/run", undefined, 201);
    const trace = () => existsSync(fixture.turnTracePath) ? readFileSync(fixture.turnTracePath, "utf8") : "";
    await expect.poll(trace, { timeout: hostTimeout(12000) }).toContain("Read the quota page");
    await api("POST", "/api/bots/" + bot.id + "/messages", { text: "Check my quota." }, 202);
    await expect.poll(trace, { timeout: hostTimeout(12000) }).toContain("Check my quota.");
  } finally { await fixture.close(); }
}, hostTimeout(40000));
