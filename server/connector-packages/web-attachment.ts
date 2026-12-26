import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { uploadableFiles } from "../browser-upload.ts";

export type StagedWebAttachment = ReturnType<typeof stageWebAttachment>;

export function stageWebAttachment(path: string, roots: readonly string[]) {
  const files = uploadableFiles([path], roots);
  if ("error" in files) throw Error("Invalid attachment");
  const real = files.files[0]!;
  if (statSync(real).size > 4 * 1024 * 1024) throw Error("Attachment too large");
  const bytes = readFileSync(real);
  const info = { name: basename(real), bytes: bytes.byteLength, sha256: createHash("sha256").update(bytes).digest("hex") };
  const dir = mkdtempSync(join(tmpdir(), "managed-web-"));
  const copy = join(dir, info.name);
  const dispose = () => rmSync(dir, { recursive: true, force: true });
  try {
    writeFileSync(copy, bytes, { mode: 0o600, flag: "wx" });
    return { path: copy, info, encoded: bytes.toString("base64"), dispose,
      matches: () => statSync(real).size === info.bytes && readFileSync(real).equals(bytes) && readFileSync(copy).equals(bytes) };
  } catch (error) { dispose(); throw error; }
}
