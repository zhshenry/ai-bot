import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, expect, test } from "vitest";
import { removeTempDir } from "../testing/cleanup.ts";
import { mailHash, WelinkMailStore } from "./welink-mail-store.ts";

const cleanups: string[] = [];
afterEach(async () => { for (const path of cleanups.splice(0)) await removeTempDir(path); });
const owner = { botId: "bot-a", threadId: "thread-a", turnId: "turn-a", interactive: true };
const input = { to: ["a@example.test"], cc: [], bcc: [], subject: "PRIVATE_SUBJECT", text: "PRIVATE_BODY" };
function fixture() { const root = resolve(".aibot-scratch/verify-tools"); mkdirSync(root, { recursive: true }); const dir = mkdtempSync(join(root, "mail-store-")); cleanups.push(dir); return { dir, store: new WelinkMailStore(dir) }; }
test("concurrent identical calls have a durable reservation before one submission", async () => {
  const f = fixture(); let calls = 0, release!: () => void;
  const gate = new Promise<void>(done => { release = done; });
  const invoke = async () => { calls++; expect(f.store.list(owner, "source", 10)[0].state).toBe("submitting"); await gate; return { state: "cli-reported-success" as const }; };
  const first = f.store.submit(owner, "source", input, invoke), second = f.store.submit(owner, "source", input, invoke);
  await Promise.resolve(); release(); const results = await Promise.all([first, second]);
  expect(calls).toBe(1); expect(results[0].id).toBe(results[1].id);
  const raw = readdirSync(f.store.root()).map(file => readFileSync(join(f.store.root(), file), "utf8")).join("");
  expect(raw).not.toContain("PRIVATE_BODY"); expect(raw).not.toContain("PRIVATE_SUBJECT");
});
test("restart never replays a reserved attempt or lets another round replace its unknown outcome", async () => {
  const f = fixture(); let calls = 0;
  const first = await f.store.submit(owner, "source", input, async () => { calls++; throw Error("Connection lost"); });
  const file = readdirSync(f.store.root()).find(name => name.startsWith("operation-"))!;
  const saved = JSON.parse(readFileSync(join(f.store.root(), file), "utf8")); saved.state = "submitting"; writeFileSync(join(f.store.root(), file), JSON.stringify(saved));
  const next = new WelinkMailStore(f.dir);
  expect(await next.submit(owner, "source", input, async () => { calls++; return { state: "cli-reported-success" }; })).toMatchObject({ id: first.id, state: "unknown" });
  await expect(next.submit({ ...owner, turnId: "turn-b" }, "source", input, async () => { calls++; return { state: "cli-reported-success" }; })).rejects.toThrow("unresolved_submission");
  expect(calls).toBe(1);
  expect(next.list({ ...owner, botId: "bot-b" }, "source", 10)).toEqual([]);
  expect(next.list(owner, "different-source", 10)).toEqual([]);
});
test("failed durable storage starts no CLI operation", async () => {
  const f = fixture(); let calls = 0;
  const key = mailHash([owner.botId, owner.threadId, owner.turnId, "source", mailHash(input)]);
  mkdirSync(join(f.store.root(), `operation-${key}.json`));
  await expect(f.store.submit(owner, "source", input, async () => { calls++; return { state: "cli-reported-success" }; })).rejects.toThrow("storage_unavailable");
  expect(calls).toBe(0);
});
