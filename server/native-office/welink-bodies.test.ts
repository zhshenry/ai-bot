import { mkdtempSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { removeTempDir } from "../testing/cleanup.ts";
import { referencesWelinkBody, segment, WelinkBodies } from "./welink-bodies.ts";

const binding = { account: "user-a", executable: "fixture" };
const owner = { botId: "bot-a", turnId: "turn-a", threadId: "conversation", interactive: true };

test("card cache survives restart, isolates owners, expires, evicts per account and clears on demand", async () => {
  const root = resolve(".aibot-scratch/verify-tools");
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(join(root, "welink-body-"));
  let now = 100;
  const create = () => new WelinkBodies(dir, () => now, 400);
  let cache = create();
  try {
    const text = "private card text".repeat(12);
    const entry = { kind: "im" as const, text, capturedAt: now };
    const key = cache.put(binding, owner, entry)!;
    const other = { ...binding, account: "user-b" };
    const second = cache.put(other, owner, entry)!;
    expect(cache.put(binding, owner, entry)).toBe(key);
    cache.close();
    expect(readFileSync(join(dir, "native-office", "welink-bodies.sqlite")).includes(text)).toBe(false);
    cache = create();
    expect(cache.get(binding, owner, key)).toEqual(entry);
    for (const field of ["botId", "threadId", "turnId"]) expect(cache.get(binding, { ...owner, [field]: "other" }, key)).toBeUndefined();
    expect(cache.get(other, owner, key)).toBeUndefined();
    expect(cache.get({ ...binding, executable: "changed" }, owner, key)).toBeUndefined();
    const next = cache.put(binding, owner, { ...entry, capturedAt: ++now })!;
    expect(cache.get(binding, owner, next)?.text).toBe(text);
    expect(cache.get(binding, owner, key)).toBeUndefined();
    expect(cache.get(other, owner, second)).toEqual(entry);
    now += 7 * 86400_000;
    expect(cache.get(binding, owner, next)).toBeUndefined();
    cache.prune();
    const last = cache.put(binding, owner, { ...entry, capturedAt: now })!;
    cache.clear();
    expect(cache.get(binding, owner, last)).toBeUndefined();
  } finally { cache.close(); await removeTempDir(dir); }
});

test("only the structured WeLink body reference on the source row unlocks expansion", () => {
  const key = "wb_" + "a".repeat(32);
  const row = { kind: "welink-messages", items: [{ bodyKey: key }] };
  expect(referencesWelinkBody(JSON.stringify({ content: [{ type: "text", text: JSON.stringify(row) }] }), key)).toBe(true);
  expect(referencesWelinkBody(JSON.stringify({ ...row, items: [{ preview: key }] }), key)).toBe(false);
  expect(referencesWelinkBody(JSON.stringify({ ...row, kind: "unrelated" }), key)).toBe(false);
  expect(referencesWelinkBody(JSON.stringify({ ok: false, result: row }), key)).toBe(false);
});

test("card pages never split a surrogate pair or accept a mid-character offset", () => {
  const text = "a".repeat(1999) + "🌊";
  expect(segment(text, 0, 1)?.nextOffset).toBe(1999);
  expect(segment(text, 1999, 1)).toMatchObject({ text: "🌊", nextOffset: null });
  expect(segment(text, 2000, 1)).toBeUndefined();
  expect(segment(text, 2002, 1)).toBeUndefined();
});
