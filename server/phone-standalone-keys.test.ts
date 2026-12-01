import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { expect, it } from "vitest";

import { launchVerificationServer } from "../scripts/control-ai-bot.ts";

const PHONE = { "x-ai-bot-companion": "1", "x-ai-bot-companion-device": "phone-1" };

async function provider() {
  const heard: string[] = [];
  const server = createServer((req, res) => {
    heard.push(String(req.headers.authorization ?? ""));
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [{ id: "fixture-model" }] }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { heard, server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1` };
}

it("legacy companion requests cannot save credentials, read saved keys, or redirect a key test", async () => {
  const saved = await provider();
  const elsewhere = await provider();
  const fixture = await launchVerificationServer();
  const send = async (method: string, path: string, body: unknown, headers: Record<string, string> = PHONE) =>
    (await fetch(`${fixture.info.url}${path}`, { method, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) })).status;
  const disk = () => JSON.parse(readFileSync(join(fixture.info.dataDir, "config.json"), "utf8"));
  try {
    expect(await send("PUT", "/api/config", { signIn: { admins: ["x@y.z"] } })).toBe(403);
    expect(disk().signIn?.admins ?? []).toEqual([]);
    expect(await send("PUT", "/api/config?secretStorage=external", { mistral: { key: "phone-key" } })).toBe(403);
    expect(disk().mistral?.key).toBeUndefined();

    expect(await send("PUT", "/api/config", { openaiCompat: { url: saved.url, key: "saved-key" } }, {})).toBe(200);
    expect(await send("POST", "/api/keys/test", { provider: "openaiCompat", url: elsewhere.url })).toBe(403);
    expect(await send("POST", "/api/keys/test", { provider: "openaiCompat", key: "pasted-key", url: elsewhere.url })).toBe(403);
    expect(elsewhere.heard).toEqual([]);
    expect(saved.heard).not.toContain("Bearer pasted-key");

    // The computer itself still tests its saved key against an address it names.
    expect(await send("POST", "/api/keys/test", { provider: "openaiCompat", url: elsewhere.url }, {})).toBe(200);
    expect(elsewhere.heard).toEqual(["Bearer saved-key"]);
  } finally {
    await fixture.close();
    saved.server.close();
    elsewhere.server.close();
  }
}, 120_000);
