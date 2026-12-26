// Adapted from Orca's `src/main/acp/capabilities/acp-fork-support.ts` and
// `src/main/acp/conversation-copy/acp-conversation-copy.ts` (`main` branch),
// https://github.com/stablyai/orca, MIT License, Copyright (c) 2026 Lovecast Inc.
// See third_party/orca/LICENSE for the full license text.

export interface AcpForkSessionInput {
  sessionId: string;
  cwd: string;
  mcpServers?: readonly unknown[];
  timeoutMs?: number;
}

export interface AcpForkSessionResult {
  sessionId: string;
  raw: unknown;
}

export type AcpRpcRequest = (method: string, params: unknown, timeoutMs?: number) => Promise<unknown>;

/** ACP `initialize` advertises `session/fork` via `agentCapabilities.sessionCapabilities.fork` (true or an object). */
export function supportsAcpSessionFork(initializeResult: unknown): boolean {
  if (!initializeResult || typeof initializeResult !== "object") return false;
  const agentCapabilities = (initializeResult as { agentCapabilities?: unknown }).agentCapabilities;
  if (!agentCapabilities || typeof agentCapabilities !== "object") return false;
  const sessionCapabilities = (agentCapabilities as { sessionCapabilities?: unknown }).sessionCapabilities;
  if (!sessionCapabilities || typeof sessionCapabilities !== "object") return false;
  const fork = (sessionCapabilities as { fork?: unknown }).fork;
  return fork === true || (typeof fork === "object" && fork !== null);
}

function cacheKey(cliPath: string, cliVersion: string): string {
  return `${cliPath.trim()}\0${cliVersion.trim()}`;
}

/** Caches observed `session/fork` capability per `(cliPath, cliVersion)` so CLI upgrades invalidate stale results. */
export class AcpForkSupportCache {
  readonly #entries = new Map<string, boolean>();

  get(cliPath: string, cliVersion: string): boolean | undefined {
    return this.#entries.get(cacheKey(cliPath, cliVersion));
  }

  set(cliPath: string, cliVersion: string, supported: boolean): void {
    this.#entries.set(cacheKey(cliPath, cliVersion), supported);
  }

  recordInitialize(cliPath: string, cliVersion: string, initializeResult: unknown): boolean {
    const supported = supportsAcpSessionFork(initializeResult);
    this.set(cliPath, cliVersion, supported);
    return supported;
  }

  deleteForCli(cliPath: string): void {
    const prefix = `${cliPath.trim()}\0`;
    for (const key of this.#entries.keys()) {
      if (key.startsWith(prefix)) this.#entries.delete(key);
    }
  }

  clear(): void {
    this.#entries.clear();
  }
}

/** Invokes ACP `session/fork` and verifies the returned sessionId is non-empty and distinct from the source. */
export async function forkAcpSession(
  request: AcpRpcRequest,
  input: AcpForkSessionInput,
): Promise<AcpForkSessionResult> {
  const sourceSessionId = input.sessionId.trim();
  const cwd = input.cwd.trim();
  if (!sourceSessionId) throw new Error("ACP session/fork requires a non-empty source sessionId.");
  if (!cwd) throw new Error("ACP session/fork requires a working directory.");

  const raw = await request(
    "session/fork",
    {
      sessionId: sourceSessionId,
      cwd,
      mcpServers: input.mcpServers ? [...input.mcpServers] : [],
    },
    input.timeoutMs,
  );

  const nextId = raw && typeof raw === "object" && typeof (raw as { sessionId?: unknown }).sessionId === "string"
    ? (raw as { sessionId: string }).sessionId.trim()
    : "";

  if (!nextId) {
    throw new Error("ACP session/fork did not return a new sessionId.");
  }
  if (nextId === sourceSessionId) {
    throw new Error("ACP session/fork returned the source sessionId instead of creating a new session.");
  }

  return { sessionId: nextId, raw };
}
