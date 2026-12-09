import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, expect, test, vi } from "vitest";
import { createNativeCliApps } from "./native-cli-apps.ts";
import { makeFakeDriver } from "./testing/fake-driver.ts";
import type { AnyProviderDriver, DriverCreateInput, InstanceConfigMap, RuntimeEvent, SendTurnInput } from "./contracts.ts";

vi.mock("./native-cli-provider.ts", () => ({ createNativeCliInstance: (input: DriverCreateInput<unknown>, driver: AnyProviderDriver) => driver.create(input) }));
const directories: string[] = [];
afterEach(() => { for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true }); });
function fixture(nativeId: string | null = "native-persistent-session") {
  const project = mkdtempSync(join(tmpdir(), "aibot-native-project-")); directories.push(project);
  const fake = makeFakeDriver({ kind: "claudeAgent" }), original = fake.driver.create, send = vi.fn(), interrupt = vi.fn();
  fake.driver.create = async input => {
    const instance = await original(input);
    instance.adapter.sendTurn = async turn => {
      send(turn); queueMicrotask(() => {
        const emit = (value: object) => fake.created.get(input.instanceId)!.emit({ eventId: crypto.randomUUID(), provider: "claudeAgent", createdAt: new Date().toISOString(), threadId: turn.threadId, ...value } as RuntimeEvent);
        emit({ type: "session.started", sessionId: nativeId });
        emit({ type: "content.delta", streamKind: "assistant_text", delta: "Native task finished" });
        emit({ type: "turn.completed", ok: true });
      });
      return { turnId: "owned-native-turn" };
    };
    instance.adapter.interruptTurn = async value => { interrupt(value); };
    return instance;
  };
  const config: InstanceConfigMap = { claude: { driver: "claudeAgent", cliConnected: true, config: { cli: "owned-fixture" } } };
  const apps = createNativeCliApps(() => config, kind => kind === "claudeAgent" ? fake.driver : undefined);
  const parent: SendTurnInput = { threadId: "bot-chat", botId: "bot", text: "User request", system: "Bot persona must not leak", model: "caller-model", resumeCursor: "caller-session" };
  return { apps, project, parent, send, interrupt };
}

test("explicit creation uses the selected project and native rules, saves the session and returns its real ID", async () => {
  const f = fixture();
  const result = await f.apps.run("claude", "First task", f.parent, new AbortController().signal, vi.fn(), undefined, undefined, { create: true, projectPath: f.project });
  expect(result.ok).toBe(true); expect(JSON.parse(result.text)).toMatchObject({ createdConversation: { id: "native-persistent-session", projectPath: f.project, scope: "native-engine" } });
  expect(f.send.mock.calls[0][0]).toMatchObject({ ephemeral: false, sessionReset: true, cwd: f.project, text: "First task" });
  expect(f.send.mock.calls[0][0].system).toBeUndefined(); expect(f.send.mock.calls[0][0].model).toBeUndefined(); expect(f.send.mock.calls[0][0].resumeCursor).toBeUndefined();
});
test("new and existing identities cannot be combined, and projects must be real absolute directories", async () => {
  const f = fixture();
  await expect(f.apps.run("claude", "Do it", f.parent, new AbortController().signal, vi.fn(), undefined, undefined, { create: true, threadId: "existing", projectPath: f.project })).rejects.toThrow(/either/);
  await expect(f.apps.run("claude", "Do it", f.parent, new AbortController().signal, vi.fn(), undefined, undefined, { create: true, projectPath: "relative" })).rejects.toThrow(/absolute/); expect(f.send).not.toHaveBeenCalled();
});
test("an engine that reports a temporary identity is stopped and never retried or replaced", async () => {
  const f = fixture(null);
  const result = await f.apps.run("claude", "First task", f.parent, new AbortController().signal, vi.fn(), undefined, undefined, { create: true, projectPath: f.project });
  expect(result.ok).toBe(false); expect(result.text).toContain("persistent native session"); expect(f.send).toHaveBeenCalledOnce(); expect(f.interrupt).toHaveBeenCalled();
});
