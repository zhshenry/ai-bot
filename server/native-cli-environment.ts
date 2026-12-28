import { createHash } from "node:crypto";
import { augmentedPath } from "./env-path.ts";

const inherited = { ...process.env };

export function cliTaskScope(scope: string | undefined, environment?: NodeJS.ProcessEnv) {
  const key = environment?.OPENAI_API_KEY ?? inherited.OPENAI_API_KEY;
  return key ? createHash("sha256").update(JSON.stringify([scope, key])).digest("hex") : scope;
}

export function nativeCliEnvironment(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return { ...inherited, ...overrides, PATH: augmentedPath() };
}
