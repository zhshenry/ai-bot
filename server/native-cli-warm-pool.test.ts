import { afterEach, describe, expect, it, vi } from "vitest";
import type { AnyProviderDriver, DriverCreateInput, InstanceConfigMap, RuntimeEvent, SendTurnInput } from "./contracts.ts";
import { createNativeCliApps } from "./native-cli-apps.ts";
import { createNativeCliWarmPool, nativeCliWarmFingerprint } from "./native-cli-warm-pool.ts";
import { switchConnector } from "./connector-packages/runtime.ts";
import { makeFakeDriver } from "./testing/fake-driver.ts";

vi.mock("./native-cli-provider.ts", () => ({
  createNativeCliInstance: (input: DriverCreateInput<unknown>, driver: AnyProviderDriver) => driver.create(input),
}));

const parent: SendTurnInput = {
  botId: "main-bot",
  threadId: "main-chat",
  cwd: "C:/fixture/project",
  approvalMode: "ask",
  text: "Person's request",
  model: "pi-main-model",
};

function setupWarm(options?: { stall?: boolean; warmDrivers?: ReadonlySet<string>; warmIdleMs?: number }) {
  const fake = makeFakeDriver({ kind: "claudeAgent" });
  const baseCreate = fake.driver.create;
  const send = vi.fn();
  const respond = vi.fn();
  const interrupt = vi.fn();
  let createdCount = 0;
  let lastCreatedInstanceId = "";

  fake.driver.create = async (input) => {
    createdCount += 1;
    lastCreatedInstanceId = input.instanceId;
    const instance = await baseCreate(input);
    const created = fake.created.get(input.instanceId)!;
    const emit = (event: Record<string, unknown>) =>
      created.emit({
        eventId: crypto.randomUUID(),
        provider: "claudeAgent",
        createdAt: new Date().toISOString(),
        ...event,
      } as RuntimeEvent);
    instance.adapter.sendTurn = async (turn) => {
      send(turn);
      if (!options?.stall) {
        queueMicrotask(() => {
          emit({ type: "content.delta", threadId: turn.threadId, streamKind: "assistant_text", delta: `run-${createdCount}` });
          emit({ type: "turn.completed", threadId: turn.threadId, ok: true });
        });
      }
      return { turnId: `cli-turn-${createdCount}` };
    };
    instance.adapter.respondToRequest = async (...args) => {
      respond(...args);
      return "allowed-once";
    };
    instance.adapter.interruptTurn = async (...args) => {
      interrupt(...args);
    };
    return instance;
  };

  const configs: InstanceConfigMap = {
    claude: { driver: "claudeAgent", cliConnected: true, config: { cli: "fixture-cli" }, environment: {} },
  };
  const apps = createNativeCliApps(
    () => configs,
    (kind) => (kind === "claudeAgent" ? fake.driver : undefined),
    undefined,
    {
      warmDrivers: options?.warmDrivers ?? new Set(["claudeAgent"]),
      warmIdleMs: options?.warmIdleMs ?? 60_000,
    },
  );

  return {
    apps,
    fake,
    configs,
    send,
    respond,
    interrupt,
    createdCount: () => createdCount,
    lastCreatedInstanceId: () => lastCreatedInstanceId,
  };
}

afterEach(() => {
  switchConnector("claude", undefined);
  vi.useRealTimers();
});

describe("nativeCliWarmFingerprint", () => {
  it("normalizes environment key ordering while distinguishing config, cwd, session, approval and mcp changes", () => {
    const base = {
      instanceId: "claude",
      driverKind: "claudeAgent",
      cli: "C:/Tools/claude.exe",
      environment: { B: "2", A: "1" },
      cwd: "C:/work",
      sessionId: "sess-1",
      approvalMode: "ask",
      mcpFingerprint: "[]",
    };
    expect(nativeCliWarmFingerprint(base)).toBe(
      nativeCliWarmFingerprint({ ...base, environment: { A: "1", B: "2" } }),
    );
    expect(nativeCliWarmFingerprint(base)).not.toBe(nativeCliWarmFingerprint({ ...base, cli: "C:/Tools/claude-v2.exe" }));
    expect(nativeCliWarmFingerprint(base)).not.toBe(nativeCliWarmFingerprint({ ...base, environment: { A: "1", B: "3" } }));
    expect(nativeCliWarmFingerprint(base)).not.toBe(nativeCliWarmFingerprint({ ...base, cwd: "C:/other" }));
    expect(nativeCliWarmFingerprint(base)).not.toBe(nativeCliWarmFingerprint({ ...base, sessionId: "sess-2" }));
    expect(nativeCliWarmFingerprint(base)).not.toBe(nativeCliWarmFingerprint({ ...base, approvalMode: "full" }));
    expect(nativeCliWarmFingerprint(base)).not.toBe(nativeCliWarmFingerprint({ ...base, mcpFingerprint: '["linear"]' }));
  });
});

describe("createNativeCliWarmPool", () => {
  it("reuses idle instances on matching key, isolates concurrent checkouts, and evicts on TTL / maxEntries / invalidate", async () => {
    vi.useFakeTimers();
    const disposed: number[] = [];
    let seq = 0;
    const make = async () => {
      const id = ++seq;
      return {
        id,
        dispose: async () => {
          disposed.push(id);
        },
      } as unknown as Awaited<ReturnType<AnyProviderDriver["create"]>>;
    };

    const pool = createNativeCliWarmPool({ maxIdleMs: 500, maxEntries: 2 });

    const first = await pool.checkout("claude", "k1", make);
    expect(first.reused).toBe(false);
    // Concurrent checkout with identical key must NOT share an active instance.
    const concurrent = await pool.checkout("claude", "k1", make);
    expect(concurrent.reused).toBe(false);
    expect(concurrent.instance).not.toBe(first.instance);
    expect(pool.size()).toEqual({ idle: 0, checkedOut: 2 });

    await first.release(true);
    expect(pool.size()).toEqual({ idle: 1, checkedOut: 1 });

    // Next sequential checkout reuses the released idle instance.
    const third = await pool.checkout("claude", "k1", make);
    expect(third.reused).toBe(true);
    expect(third.instance).toBe(first.instance);

    // release(false) disposes immediately.
    await concurrent.release(false);
    expect(disposed).toEqual([2]);

    // Invalidation while checked out disposes as soon as the active checkout releases.
    await pool.evictInstance("claude");
    expect(disposed).toEqual([2]);
    await third.release(true);
    expect(disposed).toEqual([2, 1]);

    // LRU cap and idle TTL.
    const a = await pool.checkout("codex", "a", make);
    await a.release(true);
    vi.advanceTimersByTime(100);
    const b = await pool.checkout("codex", "b", make);
    await b.release(true);
    vi.advanceTimersByTime(100);
    const c = await pool.checkout("codex", "c", make);
    await c.release(true);
    // Oldest idle entry (#3) evicted immediately due to maxEntries=2.
    expect(disposed).toEqual([2, 1, 3]);

    // Remaining idle entries expire after maxIdleMs.
    await vi.advanceTimersByTimeAsync(600);
    expect(disposed).toEqual([2, 1, 3, 4, 5]);
    expect(pool.size()).toEqual({ idle: 0, checkedOut: 0 });
    await pool.disposeAll();
  });

  it("refuses reuse when the entry's connector guard turns false", async () => {
    let valid = true;
    const disposed: number[] = [];
    let seq = 0;
    const make = async () => {
      const id = ++seq;
      return { dispose: async () => { disposed.push(id); } } as unknown as Awaited<ReturnType<AnyProviderDriver["create"]>>;
    };
    const pool = createNativeCliWarmPool({ maxIdleMs: 10_000 });
    const first = await pool.checkout("claude", "k", make, () => valid);
    await first.release(true);
    valid = false;
    const second = await pool.checkout("claude", "k", make, () => true);
    expect(second.reused).toBe(false);
    expect(disposed).toEqual([1]);
    await second.release(false);
    expect(disposed).toEqual([1, 2]);
  });
});

describe("createNativeCliApps warm reuse, streaming progress, and session-grant passthrough", () => {
  it("reuses a warm CLI instance across identical turns and disposes immediately on env change or connector switch", async () => {
    const { apps, configs, fake, createdCount } = setupWarm();
    try {
      const r1 = await apps.run("claude", "Task 1", parent, new AbortController().signal, vi.fn());
      const r2 = await apps.run("claude", "Task 2", parent, new AbortController().signal, vi.fn());
      expect(r1).toEqual({ ok: true, text: "run-1" });
      expect(r2).toEqual({ ok: true, text: "run-1" });
      expect(createdCount()).toBe(1);
      expect(fake.disposed).toEqual([]);

      // Switching connector immediately evicts the idle warm instance.
      switchConnector("claude", { instance: "next", tools: ["session"], config: { service: "claude", source: "cli" } });
      await vi.waitFor(() => expect(fake.disposed).toEqual(["claude"]));

      const r3 = await apps.run("claude", "Task 3", parent, new AbortController().signal, vi.fn());
      expect(r3).toEqual({ ok: true, text: "run-2" });
      expect(createdCount()).toBe(2);

      // Changing environment forces a new fingerprint and fresh instance.
      configs.claude.environment = { CUSTOM_FLAG: "1" };
      const r4 = await apps.run("claude", "Task 4", parent, new AbortController().signal, vi.fn());
      expect(r4).toEqual({ ok: true, text: "run-3" });
      expect(createdCount()).toBe(3);
    } finally {
      await apps.dispose?.();
    }
    expect(fake.disposed.length).toBe(3);
  });

  it("rejects warm reuse across Bot identities and retires stale configurations", async () => {
    const { apps, configs, fake, createdCount } = setupWarm();
    const run = (botId:string)=>apps.run("claude","delegate",{...parent,botId},new AbortController().signal,vi.fn());
    try {
      await run("alice"); await run("bob"); await run("alice");
      expect(createdCount()).toBe(2);
      configs.claude.environment={PROFILE:"changed"};
      await run("alice");
      expect(createdCount()).toBe(3);
      await vi.waitFor(()=>expect(fake.disposed).toHaveLength(2));
    } finally { await apps.dispose?.(); }
    expect(fake.disposed).toHaveLength(3);
  });

  it("forwards item.updated, truncated item.output, and turn.progress with rate limiting and disconnect gating", async () => {
    const { apps, configs, fake, send } = setupWarm({ stall: true });
    const activity = vi.fn();
    try {
      const pending = apps.run("claude", "Long task", parent, new AbortController().signal, vi.fn(), undefined, activity);
      await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
      const child = fake.created.get("claude")!;
      const threadId = send.mock.calls[0]![0].threadId;
      const base = { provider: "claudeAgent", threadId, createdAt: new Date().toISOString() } as const;

      child.emit({ ...base, eventId: "s1", type: "item.started", itemType: "tool", itemId: "t1", title: "Bash" });
      child.emit({ ...base, eventId: "u1", type: "item.updated", itemType: "tool", itemId: "t1", tokens: 42 });
      // Rapid second update within throttle window is dropped.
      child.emit({ ...base, eventId: "u2", type: "item.updated", itemType: "tool", itemId: "t1", tokens: 84 });

      const huge = `${"a".repeat(2_500)}TAIL_MARKER`;
      child.emit({ ...base, eventId: "o1", type: "item.output", itemType: "tool", itemId: "t1", text: huge });
      child.emit({ ...base, eventId: "p1", type: "turn.progress", activity: "command", itemId: "t1", detail: "running tests" });
      child.emit({ ...base, eventId: "c1", type: "item.completed", itemType: "tool", itemId: "t1", ok: true, output: "done" });

      // Disconnect blocks subsequent streaming updates.
      configs.claude.cliConnected = false;
      child.emit({ ...base, eventId: "p2", type: "turn.progress", activity: "edit", itemId: "t2", file: "secret.ts" });
      child.emit({ ...base, eventId: "done", type: "turn.completed", ok: true });

      const result = await pending;
      expect(result.ok).toBe(false);

      const types = activity.mock.calls.map(([event]) => event.type);
      expect(types).toEqual(["item.started", "item.updated", "item.output", "turn.progress", "item.completed"]);

      const outputEvent = activity.mock.calls.find(([event]) => event.type === "item.output")![0];
      expect(outputEvent.text.length).toBe(2_000);
      expect(outputEvent.text.endsWith("TAIL_MARKER")).toBe(true);

      const progressEvent = activity.mock.calls.find(([event]) => event.type === "turn.progress")![0];
      expect(progressEvent).toMatchObject({ activity: "command", itemId: "t1", detail: "running tests" });
    } finally {
      await apps.dispose?.();
    }
  });

  it("propagates sourceApp and forwards always=true only when allowSession is enabled and explicit approval is not required", async () => {
    const { apps, fake, send, respond } = setupWarm({ stall: true });
    const answer = vi.fn().mockResolvedValue({ behavior: "allow", always: true });
    try {
      const pending = apps.run("claude", "Inspect", parent, new AbortController().signal, answer);
      await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
      const child = fake.created.get("claude")!;
      const threadId = send.mock.calls[0]![0].threadId;
      const base = { provider: "claudeAgent", threadId, createdAt: new Date().toISOString() } as const;

      // Eligible for session grant.
      child.emit({
        ...base,
        eventId: "req1",
        type: "request.opened",
        requestId: "r-session",
        requestType: "permission",
        tool: "Read",
        summary: "Read file",
        allowSession: true,
      });
      await vi.waitFor(() =>
        expect(respond).toHaveBeenCalledWith(threadId, "r-session", { behavior: "allow", always: true }),
      );
      expect(answer).toHaveBeenCalledWith(expect.objectContaining({ sourceApp: "Claude Code CLI", allowSession: true }));

      // Requires explicit approval: must strip always=true even if caller returned it.
      child.emit({
        ...base,
        eventId: "req2",
        type: "request.opened",
        requestId: "r-explicit",
        requestType: "permission",
        tool: "Bash",
        summary: "Escalated command",
        allowSession: true,
        requiresExplicitApproval: true,
      });
      await vi.waitFor(() =>
        expect(respond).toHaveBeenCalledWith(threadId, "r-explicit", { behavior: "allow" }),
      );

      child.emit({ ...base, eventId: "done", type: "turn.completed", ok: true });
      expect((await pending).ok).toBe(true);
    } finally {
      await apps.dispose?.();
    }
  });
});
