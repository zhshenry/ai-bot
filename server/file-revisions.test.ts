import { afterEach, expect, it } from "vitest";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FileRevisions, fileRevisionHash, inspectRevisionFile } from "./file-revisions.ts";

const roots: string[] = [];
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }); });
async function fixture() {
  const root = await realpath(await mkdtemp(join(tmpdir(), "aibot-file-revisions-")));roots.push(root);
  const target = join(root, "original.txt"), history = join(root, "recovery");
  await writeFile(target, "original");
  return { target, history, store: new FileRevisions(history) };
}

it("preserves exact old bytes and binds the revision to the expected next contents", async () => {
  const { target, store } = await fixture();
  const file = await inspectRevisionFile(target);
  const revision = await store.preserve(target, file.sha256, fileRevisionHash(Buffer.from("new")));
  expect((await store.get(revision.id)).data.toString()).toBe("original");
  expect(await store.assertCurrent(revision)).toBe("restored");
  await writeFile(target, "new");expect(await store.assertCurrent(revision)).toBe("ready");
  await writeFile(target, "someone else's edit");
  await expect(store.assertCurrent(revision)).rejects.toThrow("changed");
  expect(await readFile(target, "utf8")).toBe("someone else's edit");
});

it("refuses stale inspection, missing preconditions, corrupted copies and non-record IDs", async () => {
  const { target, store, history } = await fixture();
  const file = await inspectRevisionFile(target);
  await expect(store.preserve(target, undefined, null)).rejects.toThrow("Inspect");
  await writeFile(target, "changed");
  await expect(store.preserve(target, file.sha256, null)).rejects.toThrow("changed");
  const revision = await store.preserve(target, (await inspectRevisionFile(target)).sha256, null);
  await writeFile(join(history, `${revision.id}.bin`), "tampered");
  await expect(store.get(revision.id)).rejects.toThrow("integrity");
  await expect(store.get("../../another-bot")).rejects.toThrow("revision ID");
});

it.runIf(process.platform === "win32")("checks the locked file again when separate writers race to replace it", async () => {
  const { target, store, history } = await fixture(), other = new FileRevisions(history);
  const file = await inspectRevisionFile(target);
  const [a, b] = await Promise.all([store.preserve(target, file.sha256, fileRevisionHash(Buffer.from("a"))), other.preserve(target, file.sha256, fileRevisionHash(Buffer.from("b")))]);
  const outcomes = await Promise.allSettled([store.replace(a, Buffer.from("a")), other.replace(b, Buffer.from("b"))]);
  expect(outcomes.filter(outcome => outcome.status === "fulfilled")).toHaveLength(1);
  expect(["a", "b"]).toContain(await readFile(target, "utf8"));
  expect((await store.get(a.id)).data.toString()).toBe("original");
  expect((await other.get(b.id)).data.toString()).toBe("original");
});
