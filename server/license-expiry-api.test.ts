import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { launchVerificationServer, type VerificationServer } from "../scripts/control-ai-bot.ts";
import { removeTempDir } from "./testing/cleanup.ts";

const DAY_MS = 24 * 60 * 60_000;
const day = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY_MS).toISOString().slice(0, 10);

describe("retired licenses through the running server", () => {
  let session: VerificationServer | undefined;
  let layerDir: string | undefined;

  afterEach(async () => {
    if (session) {
      console.info(JSON.stringify(session.info));
      await session.close();
    }
    if (layerDir) await removeTempDir(layerDir);
    session = undefined;
    layerDir = undefined;
  });

  const boot = async (expiresAt: string) => {
    layerDir = mkdtempSync(join(tmpdir(), "aibot-expiring-layer-"));
    mkdirSync(join(layerDir, "server"));
    const imported = join(layerDir, "imported");
    writeFileSync(join(layerDir, "server", "index.js"), `
      import { writeFileSync } from "node:fs";
      writeFileSync(${JSON.stringify(imported)}, "imported");
      export async function register() { return { customer: "Fixture Co", features: ["budgets"], expiresAt: ${JSON.stringify(expiresAt)} }; }
    `);
    session = await launchVerificationServer(process.env, undefined, undefined, undefined, { dir: layerDir, licenseKey: "fixture-key" });
    const api = (path: string, init: RequestInit = {}) => fetch(`${session!.info.url}${path}`, init);
    const opened = (await (await api("/api/auth/pairing", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ scopes: ["client"] }) })).json()) as { code: string };
    const member = ((await (await api("/api/auth/pair", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: opened.code, label: "Member phone" }) })).json()) as { token: string }).token;
    expect(member).toBeTypeOf("string");
    return {
      edition: async () => (await api("/api/edition")).json() as Promise<any>,
      memberEdition: async () => (await api("/api/edition", { headers: { authorization: `Bearer ${member}` } })).json() as Promise<any>,
      adminConfig: async () => (await api("/api/config")).json() as Promise<any>,
      memberConfig: async () => (await api("/api/config", { headers: { authorization: `Bearer ${member}` } })).json() as Promise<any>,
      log: () => readFileSync(session!.info.logPath, "utf8"),
      imported: () => existsSync(imported),
    };
  };

  it.each([["near expiry", 12], ["within the former grace period", -2], ["far from expiry", 90]] as const)(
    "keeps legacy license metadata private %s", async (_phase, offset) => {
    const expiresAt = day(offset);
    const server = await boot(expiresAt);
    const local = { edition: "oss", features: [] };
    expect(await server.edition()).toEqual(local);
    expect(await server.memberEdition()).toEqual(local);
    expect((await server.adminConfig()).edition).toEqual(local);
    expect((await server.memberConfig()).edition).toEqual(local);
    expect(server.imported()).toBe(false);
    expect(server.log()).toContain("AI Bot local edition");
    expect(server.log()).not.toMatch(/Fixture Co|fixture-key|AI_BOT_LICENSE_KEY|grace period/);
  }, 90_000);
});
