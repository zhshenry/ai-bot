import { promises as fs } from "node:fs";
import path from "node:path";
import type { ApplicationPrivateFiles } from "./application-private-files.ts";
import type { HostFileAccess } from "./host-file-access-client.ts";
import { FileRevisions, inspectRevisionFile } from "./file-revisions.ts";

export const FILE_RECOVERY_TOOLS = new Set(["inspect_files", "trash_files", "list_file_revisions", "restore_file_revision"]);

export async function runFileRecovery(name: string, args: Record<string, unknown>, revisions: FileRevisions, policy: ApplicationPrivateFiles, access: HostFileAccess): Promise<string> {
  const checked = async (value: unknown, write: boolean) => {
    if (typeof value !== "string" || !path.isAbsolute(value) || value.split(/[\\/]/u).includes("..") || /[\0\r\n]/u.test(value)) throw new Error("Give the exact full file path returned by inspect_files.");
    await policy.assert(value);await access.check(value, write);
    const file = await inspectRevisionFile(value);
    await policy.assert(file.path);await access.check(file.path, write);
    return file;
  };
  if (name === "inspect_files") {
    if (!Array.isArray(args.paths) || args.paths.length < 1 || args.paths.length > 50) throw new Error("Inspect between 1 and 50 ordinary files.");
    const files = [];
    for (const target of args.paths) files.push(await checked(target, false));
    return JSON.stringify({ files });
  }
  if (name === "list_file_revisions") return JSON.stringify({ revisions: await revisions.list() });
  if (name === "restore_file_revision") {
    const { revision, data } = await revisions.get(args.revision_id);
    if (typeof args.path !== "string" || !path.isAbsolute(args.path) || args.path.split(/[\\/]/u).includes("..")) throw new Error("Include the exact original path from list_file_revisions in the confirmation.");
    const originalPath = path.resolve(args.path);
    if (process.platform === "win32" ? originalPath.toLowerCase() !== revision.path.toLowerCase() : originalPath !== revision.path) throw new Error("The confirmed original path does not match this recovery revision.");
    if (args.destination_path !== undefined) {
      if (typeof args.destination_path !== "string" || !path.isAbsolute(args.destination_path) || args.destination_path.split(/[\\/]/u).includes("..")) throw new Error("Choose a new approved absolute recovery destination.");
      await policy.assert(args.destination_path);await access.check(args.destination_path, true);
      await fs.writeFile(args.destination_path, data, { flag: "wx", mode: revision.mode, flush: true });
      return `Saved recovered revision ${revision.id} to ${args.destination_path}. The original destination was not changed.`;
    }
    await policy.assert(revision.path);await access.check(revision.path, true);
    return revisions.exclusive(revision.path, async () => {
      if (await revisions.assertCurrent(revision) === "restored") return `Revision ${revision.id} is already restored at ${revision.path}.`;
      const currentRevision = revision.after !== null ? await revisions.preserve(revision.path, revision.after, revision.before) : undefined;
      await access.check(revision.path, true);
      if (await revisions.assertCurrent(revision) !== "ready") throw new Error("The recovery destination changed.");
      if (revision.after === null) await fs.writeFile(revision.path, data, { flag: "wx", mode: revision.mode, flush: true });
      else if (currentRevision && process.platform === "win32") await revisions.replace(currentRevision, data);
      else {
        const temporary = `${revision.path}.${revision.id}.restore`;
        await fs.writeFile(temporary, data, { flag: "wx", mode: revision.mode, flush: true });
        try { await fs.rename(temporary, revision.path); }
        finally { await fs.unlink(temporary).catch(() => {}); }
      }
      return `Restored revision ${revision.id} to ${revision.path}.`;
    });
  }
  if (name !== "trash_files" || !Array.isArray(args.files) || args.files.length < 1 || args.files.length > 50) throw new Error("Choose between 1 and 50 inspected files to remove.");
  const files: Awaited<ReturnType<typeof inspectRevisionFile>>[] = [];
  const seen = new Set<string>();
  for (const value of args.files) {
    if (!value || typeof value !== "object" || typeof value.sha256 !== "string") throw new Error("Every file needs the exact path and sha256 returned by inspect_files.");
    const file = await checked(value.path, true), key = process.platform === "win32" ? file.path.toLowerCase() : file.path;
    if (seen.has(key) || file.sha256 !== value.sha256 || file.bytes !== value.bytes || file.file_id !== value.file_id || file.device_id !== value.device_id) throw new Error("The deletion list contains a duplicate or changed file. Inspect the files again.");
    seen.add(key);files.push(file);
  }
  const removed: Array<{ path: string; revision_id: string }> = [];
  try {
    for (const file of files) await revisions.exclusive(file.path, async () => {
      await access.check(file.path, true);
      const revision = await revisions.preserve(file.path, file.sha256, null, file);
      if ((await checked(file.path, true)).sha256 !== revision.before) throw new Error("The file changed before deletion.");
      if (process.platform === "win32") await revisions.remove(revision);
      else await fs.unlink(file.path);
      removed.push({ path: file.path, revision_id: revision.id });
    });
  } catch (error) {
    throw new Error(`${error instanceof Error ? error.message : "Deletion stopped."} Recoverable files already removed: ${JSON.stringify(removed)}`);
  }
  return JSON.stringify({ removed, recovery: "Original bytes are retained. Use restore_file_revision to restore a file after confirmation." });
}
