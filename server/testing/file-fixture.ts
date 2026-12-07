import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative } from "node:path";

export function fileFixtureRoot(prefix: string): string {
  return realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
}

export function fileFixtureEnv(home: string, data: string): Record<string, string> {
  const canonicalHome = realpathSync.native(home);
  const canonicalData = realpathSync.native(data);
  const owned = relative(canonicalHome, canonicalData);
  if (!owned || isAbsolute(owned) || owned === ".." || owned.startsWith("..\\") || owned.startsWith("../")) {
    throw new Error("File fixture data must be inside its own home");
  }
  return { HOME: canonicalHome, USERPROFILE: canonicalHome, AI_BOT_DATA_DIR: canonicalData, AI_BOT_PROTECTED_DATA_DIR: canonicalData };
}
