import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const LEGACY_WORKSPACE_READ_ONLY = "This record belongs to a retired shared workspace. Its history can be read or exported, but it cannot run.";

export function legacyWorkspaceHistory(dataDir: string) {
  const read = (name: string): Record<string, any> => {
    const file = join(dataDir, name);
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat) return {};
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Cannot read historical workspace permissions: ${name}`);
    const value: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`Cannot read historical workspace permissions: ${name}`);
    return value as Record<string, any>;
  };
  const ownership = read("cloud-owner.json");
  const owners = new Set<string>([...(ownership.adoptedKeys ?? []), ...(ownership.provenKeys ?? [])]);
  if (typeof ownership.machineId === "string") owners.add(`p_${createHash("sha256").update(`cloud-owner:${ownership.machineId}`).digest("base64url").slice(0, 22)}`);
  for (const key of ownership.revokedKeys ?? []) owners.delete(key);
  const threads = new Set(Object.entries(read("thread-starters.json")).filter(([, person]) => !owners.has(person)).map(([id]) => id));
  for (const id of Object.keys(read("conversation-shares.json"))) threads.add(id);
  const authors = read("lending-routines.json");
  const routines = new Set(Object.entries(authors.writers ?? {}).filter(([, person]) => typeof person !== "string" || !owners.has(person)).map(([id]) => id));
  return { thread: (id: string) => threads.has(id), routine: (id: string) => routines.has(id) };
}
