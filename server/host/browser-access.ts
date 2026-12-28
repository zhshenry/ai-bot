import type { ServerResponse } from "node:http";
import type { Audience } from "../audience.ts";
import { browserRestartRefusal } from "../browser-live.ts";
import { BROWSER_UPLOAD_TOOL } from "../browser-runtime.ts";
import { BrowserUploadRefusal, uploadableFiles } from "../browser-upload.ts";
import { browserAccountChecks, browserAccountNotice, browserAccountRoutes } from "../browser/account-check.ts";
import { browserEngineKind, type BrowserEngineKind } from "../browser/config.ts";
import { chromeTarget } from "../browser/engines.ts";
import type { FormTurn } from "../browser/form-recovery.ts";
import { builtInBrowserEnabled, DATA_DIR, type AppConfig } from "../config.ts";
import { json, type readBody } from "../harness/http.ts";
import { isLoopbackHost, isProxied, type RequestAuth } from "../request-auth.ts";
import { createBrowserViewerRoutes, type BrowserViewerRouteDeps } from "../routes/browser-viewers.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import type { BotRecord, Store } from "../store.ts";
import type { createBrowserHost } from "./browser.ts";

type BrowserAccess = {
  host: ReturnType<typeof createBrowserHost>;
  cfg: AppConfig;
  desktop: boolean;
  store(): Store;
  botBusy(id: string): boolean;
  unavailable(botId: string, threadId: string): boolean;
  canView(auth: RequestAuth, botId: string): boolean;
  waitingOnBrowser(id: string): boolean;
};

type BrowserCall = {
  res: ServerResponse;
  body: Awaited<ReturnType<typeof readBody>>;
  botId: string;
  threadId: string;
  audience: Audience;
  personal: boolean;
  browserSession?: string;
  requireActive(): void;
  take(session: string, signal: AbortSignal): Promise<string | null>;
  claim(resource: string): boolean;
  used(session: string): void;
  roots(botId: string, threadId: string): string[];
  name(threadId: string, path: string): string | null;
  context(bot: BotRecord): FormTurn;
};

export function createBrowserAccess(deps: BrowserAccess) {
  const { cfg, host } = deps;
  const { currentBrowserSession, usesMyChrome, temporaryChrome, personalIntegration, connectPersonalChrome, usedBrowserSessions,
    browserIntegration, browserLive, browserRuntime, browserSessionsOf, uploadPaths } = host;
  const browserAccounts = browserAccountChecks(DATA_DIR, () => browserEngineKind(cfg));
  const checkBrowserSwitch = deps.desktop && process.platform === "win32" && process.arch === "x64";
  function accountSession(bot: Pick<BotRecord, "id" | "browserProfile">) {
    return checkBrowserSwitch && !usesMyChrome(bot.browserProfile) ? currentBrowserSession(bot.id, bot.browserProfile) : null;
  }
  function browserAccountPending(bot: Pick<BotRecord, "id" | "browserProfile">) {
    return !!browserAccounts.pending(bot.id, accountSession(bot));
  }

  const accountRoute = browserAccountRoutes(browserAccounts, id => {
    const bot = deps.store().bot(id);
    if (!bot) return null;
    const session = accountSession(bot);
    const spec = session && usedBrowserSessions.get(session);
    const ready = !!spec && !temporaryChrome.current(id, bot.threadId) && !bot.busy && !deps.botBusy(id)
      && bot.browser !== false && builtInBrowserEnabled(cfg) && !!chromeTarget(session, spec) === (browserEngineKind(cfg) === "chrome");
    return { session, ready };
  });

  async function prepareBrowserSwitch(next: BrowserEngineKind) {
    const change = await host.prepareBrowserSwitch(next);
    try {
      if (checkBrowserSwitch && process.env.AI_BOT_RESOURCES_PATH) browserAccounts.stage(next, deps.store().bots.map(bot => bot.id));
      return change;
    } catch (error) {
      await change.rollback();
      throw error;
    }
  }

  const personalRoute: RouteHandler = async ({ path, method, auth, req, res, readBody, json }) => {
    if (path !== "/api/browser/personal" || method !== "POST") return PASS;
    res.setHeader("cache-control", "no-store");
    if (auth.kind !== "loopback" || auth.trust || auth.companionDevice || !auth.scopes.includes("admin")
      || !isLoopbackHost(req.headers.host) || isProxied(req) || !/^application\/json(?:\s*;|$)/i.test(String(req.headers["content-type"]))) {
      return json(res, 403, { error: "仅可在本机 AI Bot 中连接个人 Chrome。" });
    }
    const { botId, threadId, profile, action, view } = await readBody(req, 2048) ?? {};
    if (typeof botId !== "string" || typeof threadId !== "string") return json(res, 400, { error: "请选择对话。" });
    if (action === "connect" && typeof profile === "string") {
      if (!await temporaryChrome.retryCleanup()) return json(res, 409, { error: "上次连接尚未完全断开，请关闭 Chrome 中的调试连接后重试。" });
      const task = deps.store().taskByThread(botId, threadId);
      const lease = task && !task.imChannel && !task.outside && !deps.unavailable(botId, threadId) && connectPersonalChrome(botId, threadId, profile);
      return lease ? json(res, 200, { view: lease.view })
        : json(res, 409, { error: "无法安全连接。请确认使用本机单聊，已交还浏览器、结束操作并选用有效的个人 Chrome 配置。" });
    }
    const lease = temporaryChrome.current(botId, threadId);
    if (!lease || lease.view !== view) return json(res, 409, { error: "临时 Chrome 连接已失效。" });
    if (action === "disconnect") {
      if (!await temporaryChrome.disconnect(lease)) return json(res, 503, { error: "授权已撤销，但未能确认连接已关闭。请在 Chrome 中停止调试。" });
    }
    else if (action === "renew") temporaryChrome.renew(lease);
    else return json(res, 400, { error: "无效操作。" });
    return json(res, 200, { ok: true });
  };

  function viewerRoutes(access: Pick<BrowserViewerRouteDeps, "upgrades" | "person" | "audience" | "authorize">) {
    return createBrowserViewerRoutes({
      ...access, viewers: browserLive, dataDir: DATA_DIR,
      personal: async (botId, threadId, view) => {
        const lease = temporaryChrome.current(botId, threadId);
        if (!lease || lease.view !== view) return null;
        const browser = await personalIntegration(lease);
        return browser && { ...browser, current: () => temporaryChrome.current(botId, threadId) === lease };
      },
      browser: async (botId, audience) => {
        const bot = deps.store().bot(botId);
        if (!bot) return { status: 404, error: "no such bot" };
        if (!builtInBrowserEnabled(cfg) || bot.browser === false) return { status: 409, error: "Enable this bot's browser in its profile first." };
        const browser = await browserIntegration(bot.id, bot.browserProfile, undefined, audience);
        return browser ? { botId: bot.id, session: browser.session, spec: browser.spec } : { status: 503, error: "Install the browser first." };
      },
      current: (botId, session, auth, audience) => {
        const current = deps.store().bot(botId);
        return !!current && current.browser !== false && builtInBrowserEnabled(cfg) && currentBrowserSession(current.id, current.browserProfile, audience) === session
          && (auth.kind !== "session" || deps.canView(auth, botId));
      },
      restartRefusal: (session) => browserRestartRefusal(browserRuntime.interrupted(session), deps.store().bots.filter((candidate) => candidate.busy
        && browserSessionsOf(candidate.id, candidate.browserProfile).includes(session)).map((candidate) => ({ waitingOnBrowser: deps.waitingOnBrowser(candidate.id) }))),
    });
  }

  async function browserCall(call: BrowserCall) {
    const { res, body, personal, requireActive } = call;
    const bot = deps.store().bot(call.botId);
    if (!bot || bot.browser === false || bot.computer === "off" || !builtInBrowserEnabled(cfg)) {
      return json(res, 403, { error: "browser tools are not enabled for this bot" });
    }
    if (body?.method === "tools/call" && !personal && browserAccountPending(bot)) {
      return json(res, 200, { result: { isError: true, content: [{ type: "text", text: browserAccountNotice }] } });
    }
    const lease = personal ? temporaryChrome.current(bot.id, call.threadId) : undefined;
    const browser = personal ? lease && lease.session === call.browserSession ? await personalIntegration(lease) : null
      : await browserIntegration(bot.id, bot.browserProfile, undefined, call.audience);
    if (!browser || browser.session !== call.browserSession) {
      return json(res, 409, { error: "this browser profile changed; start a new turn" });
    }
    if (body?.method !== "tools/list" && body?.method !== "tools/call") {
      return json(res, 400, { error: "unsupported browser method" });
    }
    if (body.method === "tools/call") {
      const abort = new AbortController(); res.once("close", () => { if (!res.writableEnded) abort.abort(); });
      const refused = await call.take(browser.session, abort.signal); requireActive();
      if (refused) return json(res, 200, { result: { isError: true, content: [{ type: "text", text: refused }] } });
    }
    let params = body.params;
    if (body.method === "tools/call" && params?.name === BROWSER_UPLOAD_TOOL) {
      const upload = uploadableFiles(params.arguments?.files, call.roots(bot.id, call.threadId));
      if ("error" in upload) return json(res, 200, { result: { isError: true, content: [{ type: "text", text: upload.error }] } });
      try {
        params = { ...params, arguments: { ...params.arguments, files: await uploadPaths(upload.files.map((file, i) => ({ file, name: call.name(call.threadId, params.arguments.files[i]) })), browser.session, browser.spec) } };
      } catch (error) { requireActive(); if (!(error instanceof BrowserUploadRefusal)) throw error; return json(res, 200, { result: { isError: true, content: [{ type: "text", text: error.message }] } }); }
    }
    const result = await browserRuntime.agentRpc(browser.session, browser.spec, body.method, params, () => {
      requireActive();
      const current = deps.store().bot(bot.id);
      if (!current || current.browser === false || current.computer === "off" || !builtInBrowserEnabled(cfg) ||
          (personal ? temporaryChrome.current(current.id, call.threadId)?.session :
            currentBrowserSession(current.id, current.browserProfile, call.audience)) !== browser.session) {
        throw Object.assign(new Error("Browser access changed while connecting."), { status: 409 });
      }
      if (body.method === "tools/call" && !call.claim(`browser:${browser.session}`)) {
        throw Object.assign(new Error("another thread is using this browser — pause browser work until that thread finishes"), { status: 409 });
      }
    }, call.context(bot));
    requireActive();
    if (body.method === "tools/call") call.used(browser.session);
    return json(res, 200, { result });
  }

  return { browserAccountPending, accountRoute, personalRoute, viewerRoutes, prepareBrowserSwitch, browserCall };
}
