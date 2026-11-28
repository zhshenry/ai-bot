import { augmentedPath } from "./env-path.ts";

const inherited = { ...process.env };

export function nativeCliEnvironment(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return { ...inherited, ...overrides, PATH: augmentedPath() };
}
