import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { writeFileAtomic } from "../atomic.ts";
import { isLoopbackHost, isProxied } from "../request-auth.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import type { BrowserEngineKind } from "./config.ts";

const record = z.object({ change: z.uuid(), bots: z.record(z.string(), z.string().nullable()) });
type RecordState = z.infer<typeof record>;
export const browserAccountNotice = "已切换内置浏览器。请在「电脑 → 浏览器」接管并核对原账号，确认后重新发起任务。";

export function browserAccountChecks(dataDir: string, current: () => BrowserEngineKind) {
  const root = join(dataDir, "browser");
  const path = (engine: BrowserEngineKind) => join(root, "account-check-" + engine + ".json");
  function save(engine: BrowserEngineKind, state: RecordState) {
    mkdirSync(root, { recursive: true, mode: 0o700 });
    writeFileAtomic(path(engine), JSON.stringify(state), { mode: 0o600 });
  }
  function read() {
    try { return record.parse(JSON.parse(readFileSync(path(current()), "utf8"))); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw new Error("无法核对内置浏览器的账号确认记录，请联系管理员。");
    }
  }
  function check(bot: string, session: string | null) {
    if (!session) return null;
    const state = read();
    if (!state || !Object.hasOwn(state.bots, bot)) return null;
    const token = createHash("sha256").update(JSON.stringify([state.change, current(), bot, session])).digest("hex");
    return state.bots[bot] === token ? null : { state, token };
  }
  return {
    // Stage only the destination. A failed preference save must leave the active engine's confirmations intact.
    stage(next: BrowserEngineKind, bots: readonly string[]) {
      if (next === current()) throw new Error("浏览器配置已变化，请重新选择。");
      save(next, { change: randomUUID(), bots: Object.fromEntries(bots.map(id => [id, null])) });
    },
    pending(bot: string, session: string | null) { return check(bot, session)?.token; },
    confirm(bot: string, session: string | null, token: string) {
      const pending = check(bot, session);
      if (!pending || token !== pending.token) return false;
      pending.state.bots[bot] = token;
      save(current(), pending.state);
      return true;
    },
  };
}

export function browserAccountRoutes(checks: ReturnType<typeof browserAccountChecks>, binding: (bot: string) => {
  session: string | null; ready: boolean;
} | null): RouteHandler {
  return async ({ path, method, auth, url, req, res, readBody, json }) => {
    if (path !== "/api/browser/account-check" || (method !== "GET" && method !== "POST")) return PASS;
    if (auth.kind !== "loopback" || auth.trust || auth.companionDevice || !auth.scopes.includes("admin")
      || !isLoopbackHost(req.headers.host) || isProxied(req)) {
      return json(res, 403, { error: "请在本机 AI Bot 中核对浏览器账号。" });
    }
    res.setHeader("cache-control", "no-store");
    const post = method === "POST";
    if (post && !/^application\/json(?:\s*;|$)/i.test(String(req.headers["content-type"]))) {
      return json(res, 415, { error: "请使用 JSON 提交确认。" });
    }
    const body = post ? await readBody(req, 1024) : null;
    const bot = post ? body?.bot : url.searchParams.get("bot");
    const target = typeof bot === "string" && bot ? binding(bot) : null;
    if (!target) return json(res, 404, { error: "未找到该 Bot。" });
    if (!post) {
      const token = checks.pending(bot, target.session);
      return json(res, 200, token ? { required: true, token } : { required: false });
    }
    if (!target.ready || typeof body.token !== "string" || !checks.confirm(bot, target.session, body.token)) {
      return json(res, 409, { error: "请等待任务结束，并在当前内置浏览器中重新核对账号。" });
    }
    return json(res, 200, { required: false });
  };
}
