import { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, rmdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, expect, test } from "vitest";
import { removeTempDir } from "../testing/cleanup.ts";
import { saveWelinkAttachment } from "./welink-mail-attachments.ts";
import { WelinkMailStore } from "./welink-mail-store.ts";
import type { OfficeProcessResult } from "./cli.ts";

const roots: string[] = [];
afterEach(async () => { for (const root of roots.splice(0)) await removeTempDir(root); });
const owner = { botId: "bot", threadId: "thread", turnId: "turn", interactive: true };
const result: OfficeProcessResult = { stdout: "Downloaded", stderr: "", exitCode: 0, started: true, timedOut: false, cancelled: false, truncated: false };
function fixture() {
  const base = resolve(".aibot-scratch/verify-tools"); mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, "mail-attachments-")); roots.push(root);
  return { root, stage: new WelinkMailStore(root).staging() };
}
test.each(["short", "timeout", "type", "hardlink"])("a %s download never publishes a file and cleans only its own staging folder", async mode => {
  const f = fixture(), untouched = join(f.stage, "unrelated"); writeFileSync(untouched, "keep");
  const attachment = { attachmentId: "native-attachment", name: "fixture.txt", size: 4, ...(mode === "type" ? { contentType: "application/pdf" } : {}) };
  await expect(saveWelinkAttachment(f.root, f.stage, owner, attachment, async path => {
    writeFileSync(path, mode === "short" ? "x" : "test");
    if (mode === "hardlink") linkSync(path, join(f.root, "owned-extra-link"));
    return { ...result, timedOut: mode === "timeout" };
  }, async () => {})).rejects.toMatchObject({ outcome: "unknown" });
  expect(existsSync(join(f.root, "box-uploads"))).toBe(false);
  expect(readdirSync(f.stage)).toEqual(["unrelated"]);
});
test("a junction outside the managed staging tree is rejected without deleting its target", async () => {
  const f = fixture(), outside = mkdtempSync(join(resolve(".aibot-scratch/verify-tools"), "mail-outside-")); roots.push(outside);
  const file = join(outside, "keep.txt"); writeFileSync(file, "keep");
  rmdirSync(f.stage); symlinkSync(outside, f.stage, "junction");
  expect(() => new WelinkMailStore(f.root).staging()).toThrow("storage_unavailable");
  expect(existsSync(file)).toBe(true);
});
test("preflight rejects an oversized attachment or unsafe conversation without calling the CLI", async () => {
  const f = fixture(); let calls = 0;
  const download = async () => { calls++; return result; };
  await expect(saveWelinkAttachment(f.root, f.stage, owner, { attachmentId: "a", name: "a", size: 21 * 1024 * 1024 }, download, async () => {})).rejects.toThrow("attachment_too_large");
  await expect(saveWelinkAttachment(f.root, f.stage, { ...owner, threadId: "../outside" }, { attachmentId: "a", name: "a", size: 4 }, download, async () => {})).rejects.toThrow("unsafe_attachment_path");
  expect(calls).toBe(0);
});
