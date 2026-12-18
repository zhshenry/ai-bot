import { describe, expect, it, vi } from "vitest";
import type { PrivateMessageChannel } from "../im-channels/private-channel.ts";
import type { WeixinLogin } from "../im-channels/weixin-login.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createImChannelRoutes } from "./im-channels.ts";
import type { RouteContext } from "./table.ts";

describe("Feishu channel administration", () => {
  const owner: RequestAuth = { kind: "loopback", scopes: ["admin", "client"] };
  const admin: RequestAuth = { kind: "session", via: "bearer", scopes: ["admin"], session: { id: "fixture", tokenHash: "fixture", label: "fixture", scopes: ["admin"], createdAt: 0, lastSeenAt: 0, expiresAt: 999999 } };
  function fixture(supported = true) {
    const channel = { status: vi.fn(() => ({ supported, hasSecret: true, appId: "cli_fixture" })), configure: vi.fn(async () => {}), pair: vi.fn(), disconnect: vi.fn() };
    const route = createImChannelRoutes(channel as unknown as PrivateMessageChannel);
    async function call(auth: RequestAuth, method = "GET", path = "/api/im-channels/feishu", body?: unknown) {
      const json = vi.fn(); await route({ path, method, auth, req: {}, res: {}, json, readBody: async () => body } as unknown as RouteContext); return json.mock.calls[0];
    }
    return { channel, call };
  }
  it.each([
    { kind: "loopback", trust: "service", scopes: ["admin", "client"] },
    { kind: "session", scopes: ["client"] },
    { kind: "session", scopes: [] },
  ])("refuses non-owner settings access: %j", async auth => {
    const f = fixture(); for (const method of ["GET", "PUT", "DELETE"]) expect((await f.call(auth as RequestAuth, method, undefined, { appId: "id", appSecret: "secret" }))?.[1]).toBe(403);
    expect(f.channel.configure).not.toHaveBeenCalled(); expect(f.channel.disconnect).not.toHaveBeenCalled();
  });
  it("rejects extra credential fields and malformed pairing codes", async () => {
    const f = fixture(); expect((await f.call(owner, "PUT", undefined, { appId: "id", appSecret: "secret", botId: "injected" }))?.[1]).toBe(400);
    expect((await f.call(owner, "POST", "/api/im-channels/feishu/pair", { code: "bad" }))?.[1]).toBe(400);
    expect(f.channel.configure).not.toHaveBeenCalled(); expect(f.channel.pair).not.toHaveBeenCalled();
  });
  it("accepts owner or admin configuration and exposes only public status", async () => {
    const f = fixture(); const result = await f.call(owner, "PUT", undefined, { appId: "id", appSecret: "fixture-secret" });
    expect(result?.[1]).toBe(200); expect(JSON.stringify(result)).not.toContain("fixture-secret"); expect(f.channel.configure).toHaveBeenCalledWith("id", "fixture-secret");
    expect((await f.call(admin))?.[1]).toBe(200);
  });
  it("limits QQ group pairing and result subscriptions to owner settings", async () => {
    const channel = { status: () => ({ supported: true }), notifyAccount: vi.fn(), pair: vi.fn() };
    const route = createImChannelRoutes(channel as unknown as PrivateMessageChannel, "qq");
    async function request(auth: RequestAuth, path: string, body: unknown) {
      const json = vi.fn();
      await route({ path: "/api/im-channels/qq/" + path, method: path === "pair" ? "POST" : "PATCH", auth, req: {}, res: {}, json, readBody: async () => body } as unknown as RouteContext);
      return json.mock.calls[0]?.[1];
    }
    const dto = { accountId: "f4f44646-818d-40f1-97f1-dfdfb061daaf", botId: "bot" };
    expect(await request({ kind: "loopback", trust: "service", scopes: ["admin"] }, "notifications", dto)).toBe(403);
    expect(await request(owner, "notifications", { ...dto, openId: "forged" })).toBe(400);
    expect(channel.notifyAccount).not.toHaveBeenCalled();
    expect(await request(owner, "notifications", dto)).toBe(200);
    expect(channel.notifyAccount).toHaveBeenCalledWith(dto.accountId, dto.botId);
    expect(await request(owner, "pair", { code: "123456", groupBotId: "main" })).toBe(200);
    expect(channel.pair).toHaveBeenCalledWith("123456", "main");
  });
  it("refuses unsupported team workspaces before changing credentials", async () => { const f = fixture(false); expect((await f.call(owner, "PUT", undefined, {}))?.[1]).toBe(409); expect(f.channel.configure).not.toHaveBeenCalled(); });
  it.each(["weixin", "qq", "feishu"] as const)("protects %s configuration and QR operations from service callers", async id => {
    const channel = { status: () => ({ supported: true }), configure: vi.fn(), disconnect: vi.fn() }, login = { start: vi.fn(), status: vi.fn(), pin: vi.fn(), cancel: vi.fn() };
    const route = createImChannelRoutes(channel as unknown as PrivateMessageChannel, id, login as unknown as WeixinLogin), json = vi.fn();
    for (const path of ["", "/login", "/login/pin", "/pair", "/tables"]) await route({ path: `/api/im-channels/${id}${path}`, method: "POST", auth: { kind: "loopback", trust: "service", scopes: ["admin"] }, req: {}, res: {}, json } as unknown as RouteContext);
    expect(json.mock.calls.every(call => call[1] === 403)).toBe(true); expect(login.start).not.toHaveBeenCalled(); expect(login.pin).not.toHaveBeenCalled();
  });
});
