import { createHash } from "node:crypto";
import type { ProviderInstance } from "./contracts.ts";

export interface NativeCliWarmFingerprintInput {
  instanceId: string;
  driverKind: string;
  cli: string;
  environment: Readonly<Record<string, string>>;
  botId?: string;
  ephemeral?: boolean;
  cwd?: string;
  sessionId?: string;
  approvalMode?: string;
  mcpFingerprint?: string;
}

/** Deterministic SHA-256 pool key; environment keys are sorted so insertion order never misses. */
export function nativeCliWarmFingerprint(input: NativeCliWarmFingerprintInput): string {
  const env = Object.keys(input.environment)
    .sort()
    .map((key) => [key, input.environment[key]]);
  return createHash("sha256")
    .update(JSON.stringify([
      input.instanceId,
      input.driverKind,
      input.cli,
      env,
      input.botId ?? "",
      input.ephemeral ?? null,
      input.cwd ?? "",
      input.sessionId ?? "",
      input.approvalMode ?? "",
      input.mcpFingerprint ?? "",
    ]))
    .digest("hex");
}

export interface NativeCliWarmPoolOptions {
  maxIdleMs?: number;
  maxEntries?: number;
}

export interface WarmCheckout {
  instance: ProviderInstance;
  reused: boolean;
  /** Keep the instance warm when `keep` is true and the entry was not invalidated while checked out. */
  release(keep: boolean): Promise<void>;
}

export interface NativeCliWarmPool {
  checkout(
    instanceId: string,
    key: string,
    create: () => Promise<ProviderInstance>,
    guard?: () => boolean,
  ): Promise<WarmCheckout>;
  evictInstance(instanceId: string): Promise<void>;
  evictKey(key: string): Promise<void>;
  disposeAll(): Promise<void>;
  size(): { idle: number; checkedOut: number };
}

interface PoolEntry {
  instanceId: string;
  key: string;
  instance: ProviderInstance;
  guard?: () => boolean;
  checkedOut: boolean;
  stale: boolean;
  lastUsedAt: number;
  idleTimer: ReturnType<typeof setTimeout> | null;
}

const DEFAULT_MAX_IDLE_MS = 60_000;
const DEFAULT_MAX_ENTRIES = 8;

export function createNativeCliWarmPool(options: NativeCliWarmPoolOptions = {}): NativeCliWarmPool {
  const maxIdleMs = Math.max(50, options.maxIdleMs ?? DEFAULT_MAX_IDLE_MS);
  const maxEntries = Math.max(1, options.maxEntries ?? DEFAULT_MAX_ENTRIES);
  const entries = new Set<PoolEntry>();
  let disposed = false;

  const clearTimer = (entry: PoolEntry) => {
    if (entry.idleTimer) {
      clearTimeout(entry.idleTimer);
      entry.idleTimer = null;
    }
  };

  const disposeEntry = async (entry: PoolEntry) => {
    clearTimer(entry);
    entry.stale = true;
    if (!entries.delete(entry)) return;
    await entry.instance.dispose().catch(() => {});
  };

  const trimIdle = async () => {
    const idle = [...entries].filter((entry) => !entry.checkedOut && !entry.stale);
    if (idle.length <= maxEntries) return;
    idle.sort((a, b) => a.lastUsedAt - b.lastUsedAt);
    const excess = idle.slice(0, idle.length - maxEntries);
    await Promise.all(excess.map((entry) => disposeEntry(entry)));
  };

  const armIdle = (entry: PoolEntry) => {
    clearTimer(entry);
    entry.idleTimer = setTimeout(() => {
      void disposeEntry(entry);
    }, maxIdleMs);
    entry.idleTimer.unref?.();
  };

  return {
    async checkout(instanceId, key, create, guard) {
      if (disposed) throw new Error("The CLI pool is closed.");
      let existing: PoolEntry | undefined;
      for (const entry of entries) {
        if (entry.checkedOut || entry.stale || entry.instanceId !== instanceId) continue;
        if (entry.guard && !entry.guard()) {
          void disposeEntry(entry);
          continue;
        }
        if (entry.key === key && !existing) existing = entry;
      }

      const reused = existing !== undefined;
      let entry: PoolEntry;
      if (existing) {
        clearTimer(existing);
        existing.checkedOut = true;
        existing.guard = guard ?? existing.guard;
        entry = existing;
      } else {
        const instance = await create();
        if(disposed || (guard && !guard())){ await instance.dispose(); throw new Error("The CLI connection changed during startup."); }
        entry = {
          instanceId,
          key,
          instance,
          guard,
          checkedOut: true,
          stale: disposed,
          lastUsedAt: Date.now(),
          idleTimer: null,
        };
        entries.add(entry);
      }

      let released = false;
      return {
        instance: entry.instance,
        reused,
        async release(keep: boolean) {
          if (released) return;
          released = true;
          const stillValid = keep && !disposed && !entry.stale && (!entry.guard || entry.guard());
          if (!stillValid) {
            await disposeEntry(entry);
            return;
          }
          entry.checkedOut = false;
          entry.lastUsedAt = Date.now();
          armIdle(entry);
          await trimIdle();
        },
      };
    },

    async evictInstance(instanceId: string) {
      const toDispose: PoolEntry[] = [];
      for (const entry of entries) {
        if (entry.instanceId !== instanceId) continue;
        entry.stale = true;
        if (!entry.checkedOut) toDispose.push(entry);
      }
      await Promise.all(toDispose.map((entry) => disposeEntry(entry)));
    },

    async evictKey(key: string) {
      const toDispose: PoolEntry[] = [];
      for (const entry of entries) {
        if (entry.key !== key) continue;
        entry.stale = true;
        if (!entry.checkedOut) toDispose.push(entry);
      }
      await Promise.all(toDispose.map((entry) => disposeEntry(entry)));
    },

    async disposeAll() {
      disposed = true;
      const toDispose: PoolEntry[] = [];
      for (const entry of entries) {
        entry.stale = true;
        clearTimer(entry);
        if (!entry.checkedOut) toDispose.push(entry);
      }
      await Promise.all(toDispose.map((entry) => disposeEntry(entry)));
    },

    size() {
      let idle = 0;
      let checkedOut = 0;
      for (const entry of entries) {
        if (entry.checkedOut) checkedOut += 1;
        else if (!entry.stale) idle += 1;
      }
      return { idle, checkedOut };
    },
  };
}
