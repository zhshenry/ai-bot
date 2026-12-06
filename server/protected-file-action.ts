import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, promises as fs } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { SERVER_ROOT } from "./proxy-paths.ts";

function protectedFileRunnerPath(): string {
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  const candidates = [
    ...(resources ? [join(resources, "file-guard", "aibot-file-guard.exe")] : []),
    join(SERVER_ROOT, "..", "file-guard", "aibot-file-guard.exe"),
    join(SERVER_ROOT, "..", "native", "file-guard", "win32-x64", "aibot-file-guard.exe"),
    fileURLToPath(new URL("../.aibot-scratch/build/native/file-guard/win32-x64/aibot-file-guard.exe", import.meta.url)),
  ];
  const found = candidates.find(existsSync);
  if (!found) throw new Error("The protected file runner is unavailable. No unchecked file operation was attempted.");
  return found;
}

export async function protectedFileAction(directory: string, action: { operation: "write" | "delete"; path: string; expected_sha256: string; expected_file_id: string; expected_device_id: string; content_base64?: string }): Promise<void> {
  const manifest = join(directory, `${randomUUID()}.file-action`);
  await fs.writeFile(manifest, JSON.stringify(action), { flag: "wx", mode: 0o600, flush: true });
  try {
    const result = await promisify(execFile)(protectedFileRunnerPath(), ["--file-action", manifest], { windowsHide: true, timeout: 30_000, maxBuffer: 64 * 1024 });
    if ((JSON.parse(result.stdout) as { ok?: boolean }).ok !== true) throw new Error("The protected file operation was not confirmed.");
  } catch (error) {
    const stderr = (error as { stderr?: unknown }).stderr;
    throw new Error(typeof stderr === "string" && stderr.trim() ? stderr.trim() : "The protected file operation could not run. No unchecked file operation was attempted.");
  } finally { await fs.unlink(manifest); }
}
