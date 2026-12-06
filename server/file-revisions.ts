import { createHash, randomUUID } from "node:crypto";
import { constants, promises as fs } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { protectedFileAction } from "./protected-file-action.ts";

const digest = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const hashSchema = z.string().regex(/^[a-f0-9]{64}$/u);
const revisionSchema = z.object({ id: z.uuid(), path: z.string(), createdAt: z.number(), before: hashSchema, after: hashSchema.nullable(), bytes: z.number().int().nonnegative(), mode: z.number().int(), fileId: z.string(), deviceId: z.string() }).strict();
export type FileRevision = z.infer<typeof revisionSchema>;
export const FILE_REVISION_LIMIT = 25 * 1024 * 1024;

export async function inspectRevisionFile(target: string): Promise<{ path: string; sha256: string; bytes: number; file_id: string; device_id: string }> {
  const stat = await fs.lstat(target);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("Choose an ordinary file, not a directory or link.");
  if (stat.nlink !== 1) throw new Error("Protected changes cannot follow hard links.");
  if (stat.size > FILE_REVISION_LIMIT) throw new Error("Protected file changes are limited to 25 MB per file.");
  const identity = await fs.stat(target, { bigint: true });
  return { path: await fs.realpath(target), sha256: digest(await fs.readFile(target)), bytes: stat.size, file_id: identity.ino.toString(), device_id: identity.dev.toString() };
}

export class FileRevisions {
  private readonly queues = new Map<string, Promise<unknown>>();
  private readonly directory: string;
  constructor(directory: string) { this.directory = directory; }

  async exclusive<T>(target: string, action: () => Promise<T>): Promise<T> {
    const key = process.platform === "win32" ? target.toLowerCase() : target;
    const previous = this.queues.get(key) ?? Promise.resolve();
    const next = previous.catch(() => {}).then(action);
    this.queues.set(key, next);
    try { return await next; } finally { if (this.queues.get(key) === next) this.queues.delete(key); }
  }

  private async root(): Promise<void> {
    await fs.mkdir(this.directory, { recursive: true, mode: 0o700 });
    const actual = await fs.realpath(this.directory), expected = path.resolve(this.directory);
    if ((await fs.lstat(this.directory)).isSymbolicLink() || (process.platform === "win32" ? actual.toLowerCase() !== expected.toLowerCase() : actual !== expected)) throw new Error("The recovery directory was redirected.");
  }

  async preserve(target: string, expected: unknown, after: string | null, identity?: { file_id: string; device_id: string }): Promise<FileRevision> {
    if (!hashSchema.safeParse(expected).success) throw new Error("Inspect the file first and supply its exact expected_sha256 before changing it.");
    const file = await inspectRevisionFile(target);
    if (file.sha256 !== expected) throw new Error("The file changed after it was inspected. Inspect it again before changing it.");
    if (identity && (identity.file_id !== file.file_id || identity.device_id !== file.device_id)) throw new Error("The file was replaced after inspection. Inspect it again before changing it.");
    const stat = await fs.stat(file.path);
    await this.root();
    const id = randomUUID(), dataPath = path.join(this.directory, `${id}.bin`);
    await fs.copyFile(file.path, dataPath, constants.COPYFILE_EXCL);
    const saved = await fs.open(dataPath, "r+");
    try { await saved.sync(); } finally { await saved.close(); }
    const backup = await fs.readFile(dataPath);
    const current = await inspectRevisionFile(file.path);
    if (digest(backup) !== file.sha256 || current.sha256 !== file.sha256 || current.file_id !== file.file_id || current.device_id !== file.device_id) throw new Error("The file changed while its recovery copy was being saved. Nothing was changed.");
    const revision: FileRevision = { id, path: file.path, createdAt: Date.now(), before: file.sha256, after, bytes: backup.length, mode: stat.mode & 0o777, fileId: file.file_id, deviceId: file.device_id };
    await fs.writeFile(path.join(this.directory, `${id}.json`), JSON.stringify(revision), { flag: "wx", mode: 0o600, flush: true });
    return revision;
  }

  async list(): Promise<FileRevision[]> {
    await this.root();
    const names = await fs.readdir(this.directory);
    const revisions: FileRevision[] = [];
    for (const name of names.filter(name => /^[a-f0-9-]{36}\.json$/u.test(name))) {
      const file = path.join(this.directory, name);
      if (!(await fs.lstat(file)).isFile() || (await fs.lstat(file)).isSymbolicLink()) throw new Error("Invalid recovery record.");
      revisions.push(revisionSchema.parse(JSON.parse(await fs.readFile(file, "utf8"))));
    }
    return revisions.sort((a, b) => b.createdAt - a.createdAt).slice(0, 1000);
  }

  async get(id: unknown): Promise<{ revision: FileRevision; data: Buffer }> {
    if (!z.uuid().safeParse(id).success) throw new Error("Choose a revision ID returned by list_file_revisions.");
    await this.root();
    const manifest = path.join(this.directory, `${String(id)}.json`), binary = path.join(this.directory, `${String(id)}.bin`);
    for (const target of [manifest, binary]) {
      const stat = await fs.lstat(target);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > FILE_REVISION_LIMIT) throw new Error("Invalid recovery file.");
    }
    const revision = revisionSchema.parse(JSON.parse(await fs.readFile(manifest, "utf8"))), data = await fs.readFile(binary);
    if (revision.id !== id || data.length !== revision.bytes || digest(data) !== revision.before) throw new Error("The recovery copy failed its integrity check.");
    return { revision, data };
  }

  async assertCurrent(revision: FileRevision): Promise<"ready" | "restored"> {
    const stat = await fs.lstat(revision.path).catch(error => { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; });
    if (!stat) {
      if (revision.after === null) return "ready";
      throw new Error("The destination was removed after the operation. Restore it to a separate file instead.");
    }
    const current = await inspectRevisionFile(revision.path);
    if (current.sha256 === revision.before) return "restored";
    if (current.sha256 !== revision.after) throw new Error("The destination changed after this operation. Recovery will not overwrite it.");
    return "ready";
  }

  async replace(revision: FileRevision, data: Buffer): Promise<void> {
    try {
      await protectedFileAction(this.directory, { operation: "write", path: revision.path, expected_sha256: revision.before,
        expected_file_id: revision.fileId, expected_device_id: revision.deviceId, content_base64: data.toString("base64") });
    } catch (error) { throw new Error(`${error instanceof Error ? error.message : "Protected replacement failed."} Recovery revision: ${revision.id}`); }
  }

  async remove(revision: FileRevision): Promise<void> {
    await protectedFileAction(this.directory, { operation: "delete", path: revision.path, expected_sha256: revision.before,
      expected_file_id: revision.fileId, expected_device_id: revision.deviceId });
  }
}

export function fileRevisionDirectory(dataDir: string, workspace: string): string {
  return path.join(dataDir, "file-recovery", createHash("sha256").update(process.platform === "win32" ? workspace.toLowerCase() : workspace).digest("hex"));
}

export const fileRevisionHash = digest;
