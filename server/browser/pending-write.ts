import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function pathFor(dataDir: string, operation: readonly unknown[]) {
  const digest = createHash("sha256").update(JSON.stringify(operation)).digest("hex");
  return join(dataDir, "browser", "pending-writes", `${digest}.json`);
}

export function hasPendingWrites(dataDir: string, ignoreTemporaryChrome = false): boolean {
  const dir = join(dataDir, "browser", "pending-writes");
  try {
    return readdirSync(dir).some(name => {
      if (!name.endsWith(".json")) return false;
      if (!ignoreTemporaryChrome) return true;
      try {
        const entry = JSON.parse(readFileSync(join(dir, name), "utf8"));
        return entry?.temporaryChrome !== true || !Number.isSafeInteger(entry.at) || !/^[a-f0-9]{64}$/.test(entry.scope);
      } catch { return true; }
    });
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ENOENT";
  }
}

/** Only the first sender may dispatch. A crash between creation and acknowledgement leaves the operation blocked. */
export function reserveWrite(dataDir: string, operation: readonly unknown[], scope?: string, temporaryChrome?: boolean): boolean {
  try {
    mkdirSync(join(dataDir, "browser", "pending-writes"), { recursive: true, mode: 0o700 });
    const path = pathFor(dataDir, operation);
    if (existsSync(path + ".confirmed")) return false;
    writeFileSync(path, JSON.stringify({ at: Date.now(), scope, temporaryChrome: temporaryChrome || undefined }), { flag: "wx", flush: true, mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}

export function pendingWebReview(dataDir: string, scope: string) {
  const dir = join(dataDir, "browser", "pending-writes");
  try {
    for (const name of readdirSync(dir)) {
      if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
      const path = join(dir, name);
      let raw: string;
      let entry;
      try {
        raw = readFileSync(path, "utf8");
        entry = JSON.parse(raw);
      } catch { continue; }
      if (entry?.scope !== scope || !Number.isSafeInteger(entry.at) || !Number.isFinite(new Date(entry.at).getTime())) continue;
      return {
        at: new Date(entry.at).toISOString(), reference: name.slice(0, 12),
        confirm() {
          if (readFileSync(path, "utf8") !== raw) return;
          // Keep the operation blocked after a person verifies its success, even on another scheduled run.
          renameSync(path, path + ".confirmed");
        },
      };
    }
  } catch { return; }
}

export function acknowledgeWrite(dataDir: string, operation: readonly unknown[], scope?: string): boolean {
  const path = pathFor(dataDir, operation);
  try {
    if (JSON.parse(readFileSync(path, "utf8")).scope !== scope) return false;
    unlinkSync(path);
    return true;
  } catch {
    return false;
  }
}
