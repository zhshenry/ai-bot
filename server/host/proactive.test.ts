import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AppConfig } from "../config.ts";
import { RoutineManager } from "../routines.ts";
import { Store } from "../store.ts";
import { createProactive, WATCH_NAME } from "./proactive.ts";

const dirs: string[] = [];
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function setup(options: { team?: boolean; cloud?: boolean; driver?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "aibot-proactive-"));
  dirs.push(dir);
  const store = new Store(() => ({ instanceId: "pi-agent", model: "fixture/model" }));
  const chief = store.createBot({ name: "Chief" });
  store.setChiefOfStaff(chief.id);
  let routines: RoutineManager | null = null;
  const make = () => createProactive({
    store, cfg: {} as AppConfig, dataDir: dir, team: options.team ?? false, routines: () => routines,
    registry: { get: () => ({ driverKind: options.driver ?? "pi-agent", adapter: {} as never }) },
    mainThread: botId => store.bot(botId)?.threadId, threadBusy: () => false, notify: () => {}, engineName: () => "Pi", needsYou: () => [],
    hostTimeZone: () => "UTC", decide: () => {}, stale: () => false, release: () => {}, owned: () => {},
    ...(options.cloud !== undefined ? { cloud: options.cloud } : {}),
  });
  const proactive = make();
  routines = new RoutineManager({ file: join(dir, "routines.json"), botState: () => "ready", createTask: () => ({ threadId: "t" }),
    startTurn: async () => {}, checks: proactive.checks });
  return { store, chief, proactive, make, routines };
}

function userRoutine(s: ReturnType<typeof setup>, enabled = true) {
  return s.routines.create({ name: WATCH_NAME, prompt: "Keep my own reminder.", botId: s.chief.id, enabled,
    schedule: { type: "interval", everyMinutes: 15, anchorAt: Date.now() + 60_000 },
    checks: ["calendar", "mail", "runs"], access: "read-and-draft", deliver: "brief" });
}

describe("retired automatic external-app watches", () => {
  it.each([{}, { cloud: false }, { cloud: true }, { team: true }])("never creates a default watch for %j", options => {
    const s = setup(options);
    expect(s.proactive.ensureWatch()).toBeNull();
    expect(s.make().ensureWatch()).toBeNull();
    expect(s.routines.listRoutines()).toEqual([]);
  });

  it("does not recreate the default during periodic checks or a restart", () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const s = setup({ cloud: false });
    s.proactive.start();
    vi.advanceTimersByTime(5 * 60_000);
    s.proactive.stop();
    expect(s.make().ensureWatch()).toBeNull();
    expect(s.routines.listRoutines()).toEqual([]);
  });

  it.each([true, false])("preserves an existing user routine with enabled=%s", enabled => {
    const s = setup();
    const saved = userRoutine(s, enabled);
    expect(s.proactive.ensureWatch()).toBeNull();
    expect(s.make().ensureWatch()).toBeNull();
    expect(s.routines.listRoutines()).toEqual([saved]);
    expect(s.routines.listRuns()).toEqual([]);
  });

  it.each(["pi-agent", "claudeAgent"])("does not read retired mail/calendar apps through %s", async driver => {
    const external = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("unexpected external request"));
    const s = setup({ cloud: false, driver });
    s.store.patchBot(s.chief.id, { connectorScopes: { apps: { gmail: "read", googlecalendar: "read" } } });
    const routine = userRoutine(s);
    await s.proactive.checks.check(routine, { manual: true });
    await s.proactive.checks.check(routine, { manual: false });
    expect(external).not.toHaveBeenCalled();
    expect(s.routines.listRuns()).toEqual([]);
    expect(s.store.messagesFor(s.chief.threadId).filter(message => message.setupSuggestion)).toEqual([]);
    expect(s.routines.listRoutines()).toEqual([routine]);
  });

  it("does not read another bot's apps through an existing briefing routine", async () => {
    const external = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("unexpected external request"));
    const s = setup();
    const other = s.store.createBot({ name: "Scout" });
    const routine = s.routines.create({ name: "Scout brief", prompt: "Watch.", botId: other.id,
      schedule: { type: "interval", everyMinutes: 15, anchorAt: Date.now() + 60_000 }, checks: ["mail"], deliver: "brief" });
    expect(await s.proactive.checks.check(routine, { manual: true })).toEqual({});
    expect(external).not.toHaveBeenCalled();
  });
});
