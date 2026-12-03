import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function readUpdatePreferences(directory) {
  try {
    return { allowPrerelease: JSON.parse(readFileSync(join(directory, "update-preferences.json"), "utf8")).allowPrerelease === true };
  } catch {
    return { allowPrerelease: false };
  }
}

export function saveUpdatePreferences(directory, allowPrerelease) {
  if (typeof allowPrerelease !== "boolean") throw new TypeError("Expected a boolean update preference.");
  mkdirSync(directory, { recursive: true });
  const file = join(directory, "update-preferences.json");
  writeFileSync(`${file}.tmp`, JSON.stringify({ allowPrerelease }) + "\n", { mode: 0o600 });
  renameSync(`${file}.tmp`, file);
}
