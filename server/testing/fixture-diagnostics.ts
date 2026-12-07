import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export function writeFixtureFailure(name: string, details: Record<string, unknown>): string {
  const directory = fileURLToPath(new URL("../../.aibot-scratch/verify-evidence/ci-vitest/diagnostics/", import.meta.url));
  mkdirSync(directory, { recursive: true });
  const id = createHash("sha256").update(name).digest("hex").slice(0, 16);
  const file = join(directory, `${id}-${process.pid}-${Date.now()}.json`);
  writeFileSync(file, JSON.stringify({ test: name, candidate: process.env.GITHUB_SHA, at: new Date().toISOString(), ...details },
    (_key, value) => typeof value === "string" ? value.slice(-64_000) : value, 2) + "\n");
  console.error(`FIXTURE_FAILURE ${file}`);
  return file;
}
