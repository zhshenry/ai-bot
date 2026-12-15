import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import type { WelinkMailOwner } from "../../shared/welink-mail.ts";
import { boxUploadsDir } from "../bot-box/plan.ts";
import type { OfficeProcessResult } from "./cli.ts";
import { assertMailProcess, WelinkMailError } from "./welink-mail-data.ts";

const MAX_ATTACHMENT = 20 * 1024 * 1024;
function contained(root: string, path: string) {
  const value = relative(realpathSync(root), realpathSync(path));
  if (value.startsWith("..") || isAbsolute(value) || realpathSync(path).startsWith("\\\\")) throw new WelinkMailError("unsafe_attachment_path");
}
export async function saveWelinkAttachment(dataDir: string, stagingRoot: string, owner: WelinkMailOwner, attachment: { attachmentId: string; name: string; size: number; contentType?: string }, download: (path: string) => Promise<OfficeProcessResult>, assert: () => Promise<void>) {
  if (attachment.size > MAX_ATTACHMENT) throw new WelinkMailError("attachment_too_large");
  for (const id of [owner.botId, owner.threadId]) if (!/^[a-z0-9_-]{1,128}$/i.test(id)) throw new WelinkMailError("unsafe_attachment_path");
  const stage = mkdtempSync(join(stagingRoot, "download-")); contained(stagingRoot, stage);
  const file = join(stage, "content.bin");
  let started = false;
  let publication: { root: string; folder: string } | undefined;
  try {
    await assert(); started = true; const process = await download(file); await assert(); assertMailProcess(process);
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size !== attachment.size || stat.size > MAX_ATTACHMENT) throw new WelinkMailError("attachment_incomplete");
    contained(stage, file);
    const bytes = readFileSync(file), hash = createHash("sha256").update(bytes).digest("hex");
    const claimed = attachment.contentType?.toLowerCase();
    const detected = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? "image/png" : bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])) ? "image/jpeg" : bytes.subarray(0, 5).toString() === "%PDF-" ? "application/pdf" : null;
    if (claimed && ["image/png", "image/jpeg", "application/pdf"].includes(claimed) && detected !== claimed) throw new WelinkMailError("attachment_type_mismatch");
    const uploads = boxUploadsDir(dataDir, owner.botId, owner.threadId); mkdirSync(uploads, { recursive: true, mode: 0o700 }); contained(dataDir, uploads);
    const folder = mkdtempSync(join(uploads, "welink-")); publication = { root: uploads, folder }; contained(uploads, folder);
    const name = attachment.name.replace(/[\\/:*?"<>|]/g, "_").replace(/[\s.]+$/g, "").slice(0, 120) || "attachment.bin";
    const destination = join(folder, `mail-${name}`); await assert(); contained(uploads, folder); contained(stage, file); renameSync(file, destination); publication = undefined;
    return { kind: "welink-mail-file", path: destination, name: attachment.name, size: bytes.length, sha256: hash, detectedType: detected, contentTypeVerified: detected !== null, automaticallyOpened: false };
  } catch (error) { throw new WelinkMailError(error instanceof WelinkMailError ? error.code : "attachment_failed", started ? "unknown" : "not_started"); }
  finally {
    if (publication) { try { contained(publication.root, publication.folder); rmdirSync(publication.folder); } catch {} }
    try { contained(stagingRoot, stage); rmSync(stage, { recursive: true, force: true }); } catch {}
  }
}
