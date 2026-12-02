import { readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";

let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;
let remote: Server;
let remoteUrl: string;
let remoteCalls = 0;
const id = "00000000-0000-4000-8000-000000000001";
const key = "bak_retired_remote_fixture_key";
const saved = new Map<string, string>();

beforeAll(async () => {
  remote = createServer((_req, res) => { remoteCalls++; res.writeHead(200).end("{}"); });
  await new Promise<void>((resolve) => remote.listen(0, "127.0.0.1", resolve));
  remoteUrl = `http://127.0.0.1:${(remote.address() as { port: number }).port}`;
  fixture = await launchVerificationServer({});
  saved.set("remote-teammates.json", JSON.stringify({ version: 1, teammates: [{ id, name: "Retired fixture", base: remoteUrl, botId: "remote-bot", key, createdAt: 1 }] }));
  saved.set("remote-teammate-work.json", JSON.stringify({ version: 1, work: {}, conversations: {} }));
  for (const [file, text] of saved) writeFileSync(join(fixture.info.dataDir, file), text);
}, 90_000);

afterAll(async () => {
  await fixture?.close();
  if (remote?.listening) await new Promise<void>((resolve, reject) => remote.close((error) => error ? reject(error) : resolve()));
});

it.each([
  ["GET", "/api/remote-teammates"], ["POST", "/api/remote-teammates"],
  ["GET", `/api/remote-teammates/${id}`], ["DELETE", `/api/remote-teammates/${id}`],
  ["POST", `/api/remote-teammates/${id}/check`],
])("retires %s %s without connecting or changing saved records", async (method, path) => {
  const response = await fetch(`${fixture.info.url}${path}`, {
    method, headers: { origin: fixture.info.url, "content-type": "application/json" },
    ...(method === "POST" ? { body: JSON.stringify({ name: "Retired fixture", address: remoteUrl, botId: "remote-bot", key }) } : {}),
  });
  expect(response.status).toBe(410);
  expect(await response.json()).toMatchObject({ code: "remote_teammates_retired" });
  expect(remoteCalls).toBe(0);
  for (const [file, text] of saved) expect(readFileSync(join(fixture.info.dataDir, file), "utf8")).toBe(text);
});

it("keeps the ordinary local bot list available", async () => {
  const response = await fetch(`${fixture.info.url}/api/bots`);
  expect(response.status).toBe(200);
  const { bots } = await response.json() as { bots: unknown[] };
  expect(bots.length).toBeGreaterThan(0);
});
