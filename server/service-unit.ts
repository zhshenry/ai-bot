import { dirname } from "node:path";

/** An npx cache can be pruned without notice; a persistent process must use a permanent installation. */
export function unstableInstallWarning(script: string): string | null {
  const normalized = script.replace(/\\/g, "/");
  return /\/_npx\//.test(normalized)
    ? `this command runs from an npx cache (${dirname(script)}), which npm may delete at any time. Use a permanent local AI Bot installation.`
    : null;
}

export function sentinelCommand(spec: { node: string; script: string; dataDir: string; out: string }): string[] {
  return [spec.node, ...(spec.script.endsWith(".ts") ? ["--experimental-strip-types"] : []), spec.script, "sentinel", "--once", "--data-dir", spec.dataDir, "--out", spec.out];
}

export type SentinelInstallCheck =
  | { status: "ok"; unit: string; node: string; script: string }
  | { status: "stale"; unit: string; node: string; script: string; missing: string[] }
  | { status: "not_installed" | "unreadable"; unit: string }
  | { status: "unsupported" };

export function checkSentinelInstall(_platform: NodeJS.Platform, _home: string, _fs: { exists(path: string): boolean; read(path: string): string }): SentinelInstallCheck {
  return { status: "unsupported" };
}
