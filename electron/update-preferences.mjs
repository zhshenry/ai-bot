import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function readUpdatePreferences(directory) {
  try {
    const saved = JSON.parse(readFileSync(join(directory, "update-preferences.json"), "utf8"));
    return { autoUpdate: saved.autoUpdate !== false, allowPrerelease: saved.allowPrerelease === true };
  } catch {
    return { autoUpdate: true, allowPrerelease: false };
  }
}

export function saveUpdatePreferences(directory, preferences) {
  if (typeof preferences?.autoUpdate !== "boolean" || typeof preferences?.allowPrerelease !== "boolean") throw new TypeError("Expected boolean update preferences.");
  const { autoUpdate, allowPrerelease } = preferences;
  mkdirSync(directory, { recursive: true });
  const file = join(directory, "update-preferences.json");
  writeFileSync(`${file}.tmp`, JSON.stringify({ autoUpdate, allowPrerelease }) + "\n", { mode: 0o600 });
  renameSync(`${file}.tmp`, file);
}
