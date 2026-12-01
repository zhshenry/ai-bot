import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { FolderAccessGrant, FolderAccessMode } from "../shared/folder-access.ts";
import { ApplicationPrivateFiles } from "./application-private-files.ts";
import { writeFileAtomic } from "./atomic.ts";

export const FOLDER_ACCESS_FILE = "folder-access.json";
export const FOLDER_ACCESS_REQUIRED = "This folder is outside your approved folders. Call request_folder_access for the smallest folder you need, then wait for the person's confirmation. Changing the working directory does not grant access.";
const grantSchema = z.object({ id: z.uuid(), botId: z.string().regex(/^[\w-]{1,128}$/u), path: z.string().min(1).max(4096), access: z.enum(["read", "write"]), createdAt: z.number(), dev: z.string(), ino: z.string() }).strict();
const fileSchema = z.object({ version: z.literal(1), grants: z.array(grantSchema).max(10000) }).strict();
type SavedGrant = z.infer<typeof grantSchema>;
const denied = (message: string, status = 403) => Object.assign(new Error(message), { status });
export const folderPathKey = (value: string) => process.platform === "win32" ? path.resolve(value).toLowerCase() : path.resolve(value);
export function folderContains(root: string, target: string): boolean {
  const relative = path.relative(folderPathKey(root), folderPathKey(target));
  return relative === "" || !path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`);
}
export function absoluteFolderPath(value: unknown): string {
  if (typeof value !== "string" || !value || value.length > 4096 || /[\p{Cc}\p{Cs}]/u.test(value) || !path.isAbsolute(value)
    || value.split(/[\\/]/u).includes("..") || process.platform === "win32" && !/^(?:[A-Za-z]:[\\/]|\\\\[^\\]+\\[^\\]+)/u.test(value)) throw denied("Choose a folder using its full path.", 400);
  return path.resolve(value);
}
function realFilePath(value: string): string {
  try { return realpathSync.native(value); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    const parent = path.dirname(value);
    if (parent === value) throw error;
    return path.join(realFilePath(parent), path.basename(value));
  }
}

export class FolderAccessStore {
  private readonly file: string;
  private readonly dataDir: string;
  readonly privateFiles: ApplicationPrivateFiles;
  constructor(dataDir: string, home: string) {
    this.dataDir = dataDir;
    this.file = path.join(dataDir, FOLDER_ACCESS_FILE);
    this.privateFiles = new ApplicationPrivateFiles(home, [dataDir]);
  }
  private read(): SavedGrant[] {
    if (!existsSync(this.file)) return [];
    try {
      const stat = lstatSync(this.file);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 4 * 1024 ** 2) throw new Error();
      return fileSchema.parse(JSON.parse(readFileSync(this.file, "utf8"))).grants;
    } catch { throw denied("Saved folder permissions could not be read. Restore the permissions file before changing access.", 503); }
  }
  private write(grants: SavedGrant[]): void {
    this.read();
    mkdirSync(this.dataDir, { recursive: true, mode: 0o700 });
    writeFileAtomic(this.file, JSON.stringify({ version: 1, grants }), { mode: 0o600 });
  }
  list(botId: string): FolderAccessGrant[] {
    return this.read().filter(grant => grant.botId === botId).map(({ id, path: folder, access, createdAt }) => ({ id, path: folder, access, createdAt }));
  }
  async folder(value: unknown) {
    const requested = absoluteFolderPath(value);
    await this.privateFiles.assert(requested);
    const folder = realpathSync.native(requested), stat = statSync(folder, { bigint: true });
    await this.privateFiles.assert(folder);
    if (!stat.isDirectory()) throw denied("Choose a folder rather than a file.", 400);
    return { path: folder, dev: String(stat.dev), ino: String(stat.ino) };
  }
  async grant(botId: string, value: string, access: FolderAccessMode, expected?: { dev: string; ino: string }, authorized = () => true): Promise<FolderAccessGrant> {
    if (!/^[\w-]{1,128}$/u.test(botId) || !["read", "write"].includes(access)) throw denied("Invalid folder permission.", 400);
    const folder = await this.folder(value);
    if (!authorized()) throw denied("Only the local owner can approve folder access.");
    if (expected && (folder.dev !== expected.dev || folder.ino !== expected.ino)) throw denied("The folder changed. Request access again.", 409);
    const current = this.read(), existing = current.find(grant => grant.botId === botId && folderPathKey(grant.path) === folderPathKey(folder.path));
    const grant: SavedGrant = { id: existing?.id ?? randomUUID(), botId, ...folder, access: existing?.access === "write" ? "write" : access, createdAt: Date.now() };
    if (!existing && current.filter(grant => grant.botId === botId).length >= 200) throw denied("Remove an existing folder permission before adding another.", 409);
    this.write([...current.filter(item => item.id !== grant.id), grant]);
    return this.list(botId).find(item => item.id === grant.id)!;
  }
  revoke(botId: string, id: string): void {
    this.write(this.read().filter(grant => grant.botId !== botId || grant.id !== id));
  }
  async assert(botId: string, target: string, write: boolean): Promise<void> {
    if (!/^[\w-]{1,128}$/u.test(botId)) throw denied(FOLDER_ACCESS_REQUIRED);
    target = realFilePath(absoluteFolderPath(target));
    await this.privateFiles.assert(target);
    const roots = [path.join(this.dataDir, "workspaces", botId), path.join(this.dataDir, "task-workspaces", botId)];
    for (const root of roots) {
      if (!existsSync(root) || lstatSync(root).isSymbolicLink()) continue;
      const actual = realpathSync.native(root), expected = path.join(realpathSync.native(this.dataDir), path.relative(this.dataDir, root));
      if (folderPathKey(actual) === folderPathKey(expected) && folderContains(actual, target)) return;
    }
    for (const grant of this.read().filter(grant => grant.botId === botId && (!write || grant.access === "write"))) {
      if (!folderContains(grant.path, target)) continue;
      try {
        const stat = statSync(grant.path, { bigint: true });
        if (folderPathKey(realpathSync.native(grant.path)) === folderPathKey(grant.path) && String(stat.dev) === grant.dev && String(stat.ino) === grant.ino) return;
      } catch {}
    }
    throw denied(FOLDER_ACCESS_REQUIRED);
  }
}
