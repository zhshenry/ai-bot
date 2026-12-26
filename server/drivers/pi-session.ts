import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { DATA_DIR } from "../config.ts";
import type { SendTurnInput } from "../contracts.ts";
import { engineHomes } from "../engine-homes/engine-homes.ts";
import { nativeHistoryPath } from "../native-conversation-files.ts";
import { nativeCliConfig } from "../native-cli-config.ts";
import { piAgentDir } from "./pi-agent-dir.ts";

/** Explicit box grants bypass audience filtering: never grant the shared sessions root. */
export function piSessionDir(turn: Pick<SendTurnInput, "threadId" | "botId">, instanceId: string): string {
  const audience = engineHomes.scope();
  if (engineHomes.active() && audience === null) throw new Error("Pi session requires an audience context");
  const key = createHash("sha256").update(JSON.stringify([instanceId, turn.botId ?? null, turn.threadId])).digest("hex");
  return join(DATA_DIR, "pi-sessions", audience ?? "local", key);
}

export function piTurnArgs(dir: string, ephemeral=false): string[] {
  if (ephemeral) return ["--mode", "rpc", "--no-session"];
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return ["--mode", "rpc", "--session-dir", dir];
}

// Pi 1.6.0 groups native sessions by this encoded absolute working directory.
export function piNativeSessionDir(agentDir: string, cwd: string): string {
  const safe = `--${resolve(cwd).replace(/^[/\\]/, "").replace(/[/\\:]/g, "-")}--`;
  return join(resolve(agentDir), "sessions", safe);
}

export function piNativeSessionConfirmed(file: string | null, directory: string): boolean {
  try { return !!file?.endsWith(".jsonl") && realpathSync(dirname(file)) === realpathSync(directory); }
  catch { return false; }
}

export function piToolScopeReady(path: string, scope: unknown): boolean {
  try {
    const receipt = JSON.parse(readFileSync(path, "utf8"));
    return receipt.ok === true && JSON.stringify(receipt.toolScope) === JSON.stringify(scope);
  } catch { return false; }
}

export function piSessionLocation(turn: SendTurnInput, env: NodeJS.ProcessEnv, native: boolean, instanceId: string) {
  if (turn.nativeExistingThread && (!native || turn.sessionReset || turn.resumeCursor !== turn.nativeExistingThread.id)) throw new Error("Native Pi continuation requires its exact bound session file.");
  const nativePath = turn.nativeExistingThread ? nativeHistoryPath(nativeCliConfig("piAgent", env).directory, turn.nativeExistingThread.id) : null;
  const sessionDir = nativePath ? dirname(nativePath) : native && turn.ephemeral === false
    ? piNativeSessionDir(piAgentDir(env), turn.cwd ?? process.cwd()) : piSessionDir(turn, instanceId);
  return { nativePath, sessionDir, sessionPath: nativePath ?? piSessionPath(turn, sessionDir) };
}

/** Never resume another audience's or conversation's session, even with a stale cursor. Such a cursor (an older one, or
 * one from a conversation moved to another computer) starts a new session rather than failing every turn of the
 * conversation. */
export function piSessionPath(turn: Pick<SendTurnInput, "resumeCursor" | "sessionReset">, dir: string): string | null {
  if (turn.sessionReset || typeof turn.resumeCursor !== "string") return null;
  if (dirname(resolve(turn.resumeCursor)) !== resolve(dir)) return null;
  return turn.resumeCursor;
}
