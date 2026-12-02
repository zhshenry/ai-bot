import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function archiveRetiredGroupContext(dataDir: string): void {
  const archive = join(dataDir, "retired-group-context");
  for (const name of ["section-contexts.json", "team-memory.json"]) {
    const source = join(dataDir, name), target = join(archive, name);
    if (!existsSync(source) || existsSync(target)) continue;
    mkdirSync(archive, { recursive: true, mode: 0o700 });
    writeFileSync(target, readFileSync(source), { flag: "wx", mode: 0o600 });
  }
}
