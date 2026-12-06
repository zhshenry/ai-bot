import { afterEach, expect, it } from "vitest";
import { link, mkdtemp, mkdir, readFile, readdir, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, relative } from "node:path";
import { hostFileRelay } from "./host-file-tools.ts";

const roots: string[] = [];
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }); });
async function fixture() {
  const root = await realpath(await mkdtemp(join(tmpdir(), "aibot-protected-files-")));roots.push(root);
  const data = join(root, "data"), workspace = join(data, "workspaces", "fixture"), approved = join(root, "approved");
  await mkdir(workspace, { recursive: true });await mkdir(approved);
  let writable = true;
  const relay = hostFileRelay(root, [data], { workspace: async () => workspace, check: async (target, write) => {
    if (relative(approved, resolve(target)).startsWith("..") || write && !writable) throw new Error("Folder access refused");
  } });
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await relay({ name, arguments: args })!;
    return { error: result.isError === true, text: result.content.map(part => part.text).join("") };
  };
  const inspect = async (paths: string[]) => JSON.parse((await call("inspect_files", { paths })).text).files as Array<{ path: string; sha256: string; bytes: number }>;
  return { root, data, approved, call, inspect, revoke: () => { writable = false; } };
}

it("deletes exactly an inspected batch, retains private copies and restores original bytes", async () => {
  const fx = await fixture(), a = join(fx.approved, "a.txt"), b = join(fx.approved, "b.txt");
  await writeFile(a, "original a");await writeFile(b, "original b");
  const result = await fx.call("trash_files", { files: await fx.inspect([a, b]) });
  expect(result.error).toBe(false);
  expect(await readdir(fx.approved)).toEqual([]);
  const removed = JSON.parse(result.text).removed as Array<{ path: string; revision_id: string }>;
  expect(removed.map(file => file.path)).toEqual([a, b]);
  expect((await fx.call("restore_file_revision", { revision_id: removed[0]!.revision_id, path: b })).error).toBe(true);
  expect((await fx.call("restore_file_revision", { revision_id: removed[0]!.revision_id, path: a })).error).toBe(false);
  expect(await readFile(a, "utf8")).toBe("original a");
  expect((await fx.call("restore_file_revision", { revision_id: removed[0]!.revision_id, path: a })).text).toContain("already restored");
  expect((await fx.call("list_file_revisions")).text).not.toContain(".bin");
});

it("rejects changed, duplicate and unapproved deletion targets before deleting any file", async () => {
  const fx = await fixture(), a = join(fx.approved, "a.txt"), b = join(fx.approved, "b.txt");
  await writeFile(a, "a");await writeFile(b, "b");
  const files = await fx.inspect([a, b]);
  await writeFile(b, "new b");
  expect((await fx.call("trash_files", { files })).error).toBe(true);
  expect(await readFile(a, "utf8")).toBe("a");
  expect((await fx.call("trash_files", { files: [files[0], files[0]] })).error).toBe(true);
  expect((await fx.call("inspect_files", { paths: [join(fx.root, "outside.txt")] })).error).toBe(true);
});

it("keeps overwritten bytes recoverable, rejects missing preconditions and never overwrites a newer edit on restore", async () => {
  const fx = await fixture(), target = join(fx.approved, "document.txt");
  await writeFile(target, "original");
  expect((await fx.call("write_file", { path: target, content: "new", overwrite: true })).error).toBe(true);
  expect(await readFile(target, "utf8")).toBe("original");
  const [file] = await fx.inspect([target]);
  expect((await fx.call("write_file", { path: target, content: "new", overwrite: true, expected_sha256: file!.sha256 })).error).toBe(false);
  const { revisions } = JSON.parse((await fx.call("list_file_revisions")).text);
  await writeFile(target, "a later user edit");
  expect((await fx.call("restore_file_revision", { revision_id: revisions[0].id, path: target })).error).toBe(true);
  expect(await readFile(target, "utf8")).toBe("a later user edit");
  const recovered = join(fx.approved, "recovered.txt");
  expect((await fx.call("restore_file_revision", { revision_id: revisions[0].id, path: target, destination_path: recovered })).error).toBe(false);
  expect(await readFile(recovered, "utf8")).toBe("original");
  expect((await fx.call("restore_file_revision", { revision_id: revisions[0].id, path: target, destination_path: recovered })).error).toBe(true);
  expect(await readFile(target, "utf8")).toBe("a later user edit");
  fx.revoke();
  expect((await fx.call("trash_files", { files: await fx.inspect([target]) })).error).toBe(true);
});

it("rejects a different file at a confirmed path even when its contents are identical", async () => {
  const fx = await fixture(), target = join(fx.approved, "original.txt"), replacement = join(fx.approved, "replacement.txt");
  await writeFile(target, "same bytes");await writeFile(replacement, "same bytes");
  const files = await fx.inspect([target]);
  await rm(target);await rename(replacement, target);
  expect((await fx.call("trash_files", { files })).error).toBe(true);
  expect(await readFile(target, "utf8")).toBe("same bytes");
});

it("does not mutate a file when recovery storage cannot be created", async () => {
  const fx = await fixture(), target = join(fx.approved, "document.txt");
  await writeFile(target, "original");await writeFile(join(fx.data, "file-recovery"), "blocked storage");
  const [file] = await fx.inspect([target]);
  expect((await fx.call("write_file", { path: target, content: "new", overwrite: true, expected_sha256: file!.sha256 })).error).toBe(true);
  expect(await readFile(target, "utf8")).toBe("original");
});

it("keeps private recovery data and another Bot's revisions outside ordinary file access", async () => {
  const fx = await fixture(), target = join(fx.approved, "document.txt");
  await writeFile(target, "private original");
  const result = await fx.call("trash_files", { files: await fx.inspect([target]) });
  const revision = JSON.parse(result.text).removed[0].revision_id;
  const another = hostFileRelay(fx.root, [fx.data], { workspace: async () => join(fx.data, "workspaces", "another"), check: async () => {} });
  const foreign = await another({ name: "restore_file_revision", arguments: { revision_id: revision } })!;
  expect(foreign.isError).toBe(true);
  expect((await fx.call("list_files", { path: join(fx.data, "file-recovery") })).error).toBe(true);
  expect((await fx.call("list_file_revisions")).text).toContain(revision);
});

it("refuses directories and directory links rather than recursively removing them", async () => {
  const fx = await fixture(), outside = join(fx.root, "outside");await mkdir(outside);
  await writeFile(join(outside, "keep.txt"), "keep");
  await symlink(outside, join(fx.approved, "redirect"), process.platform === "win32" ? "junction" : "dir");
  expect((await fx.call("inspect_files", { paths: [join(fx.approved, "redirect")] })).error).toBe(true);
  expect(await readFile(join(outside, "keep.txt"), "utf8")).toBe("keep");
});

it("refuses a file linked to another location before changing either name", async () => {
  const fx = await fixture(), outside = join(fx.root, "keep.txt"), target = join(fx.approved, "alias.txt");
  await writeFile(outside, "keep");await link(outside, target);
  expect((await fx.call("inspect_files", { paths: [target] })).error).toBe(true);
  expect((await fx.call("write_file", { path: target, content: "change", overwrite: true, expected_sha256: "0".repeat(64) })).error).toBe(true);
  expect(await readFile(outside, "utf8")).toBe("keep");expect(await readFile(target, "utf8")).toBe("keep");
});
