import { afterEach, describe, expect, it, vi } from "vitest";
import { rmSync } from "node:fs";
import { Store } from "../store.ts";
import { DATA_DIR } from "../config.ts";
import { closeMessageDb } from "../message-db.ts";
import { createTaskRoutes, type TaskRouteDeps } from "./tasks.ts";
import type { RouteHandler } from "./table.ts";

afterEach(() => { closeMessageDb();rmSync(DATA_DIR, { recursive: true, force: true }); });

function fixture() {
  const store = new Store(() => ({ instanceId: "pi-agent", model: "fixture-model" }));
  const bot = store.createBot(), original = bot.threadId;
  const route = createTaskRoutes({ store, publicBot: (value: unknown) => value, wireBot: (value: unknown) => value, wireTask: (value: unknown) => value, pageSize: () => undefined, threadBusy: () => false, cloudThreadRefusal: () => null,
    sharedWorkspaceFullAccessEnabled: () => false } as unknown as TaskRouteDeps);
  const call = async (method: string, suffix = "", body: unknown = {}) => {
    const path = `/api/bots/${bot.id}/tasks${suffix}`, json = vi.fn();
    await route({ path, method, url: new URL(`http://localhost${path}`), auth: { kind: "loopback", scopes: ["admin"] },
      req: {}, res: {}, json, readBody: async () => body } as unknown as Parameters<RouteHandler>[0]);
    return { status: json.mock.calls[0]?.[1], body: json.mock.calls[0]?.[2] };
  };
  return { store, bot, original, call };
}

describe("one continuous main chat per bot", () => {
  it("returns the same canonical chat on every old new-chat request", async () => {
    const { store, bot, original, call } = fixture();
    for (let n = 0; n < 3; n++) {
      const result = await call("POST");
      expect(result.status).toBe(200);expect(result.body.task.threadId).toBe(original);
    }
    expect(store.tasks(bot.id)).toHaveLength(1);
  });

  it("refuses forking, switching to archived legacy chats and deleting or archiving the main chat", async () => {
    const { store, bot, original, call } = fixture(), legacy = store.createTask(bot.id)!;
    store.ensureContinuousChat(bot.id);
    expect((await call("POST", `/${original}/forks`)).status).toBe(410);
    expect((await call("POST", `/${legacy.threadId}`)).status).toBe(409);
    expect((await call("DELETE", `/${original}`)).status).toBe(409);
    expect((await call("PATCH", `/${original}`, { archivedAt: Date.now() })).status).toBe(409);
    expect(store.bot(bot.id)?.threadId).toBe(original);expect(store.tasks(bot.id)).toHaveLength(2);
    expect(store.messagesFor(original).length).toBeGreaterThan(0);
  });
});
