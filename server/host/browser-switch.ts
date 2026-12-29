import {
  browserEngineStatus, browserSessionId, inRunningBrowser, isTemporaryBrowserSession, startBrowserSession,
} from "../browser-engine.ts";
import { attachesToChrome, browserRuntimeEnv, type BrowserRuntime } from "../browser-runtime.ts";
import { verifyWindowsBundle } from "../browser/chrome/bundled.ts";
import { chromeLauncher } from "../browser/chrome/launcher.ts";
import { BrowserProfileError } from "../browser/chrome/profile.ts";
import { requireReleased, sharedProfile, shellSession } from "../browser/chrome/shared-profile.ts";
import { browserEngineKind, type BrowserEngineKind } from "../browser/config.ts";
import { browserEgress } from "../browser/egress/registry.ts";
import { chromeTarget, type ChromeEngine, type LiveRouter, type RuntimeRouter } from "../browser/engines.ts";
import { DATA_DIR, type AppConfig } from "../config.ts";
import type { TurnResources } from "../turn-resources.ts";

export type BrowserSessionSpec = { command: string; args?: readonly string[]; env: Record<string, string> };
type Spec = BrowserSessionSpec;

interface BrowserSwitchDeps {
  cfg: AppConfig;
  agentBrowserRuntime: BrowserRuntime;
  chromeEngine: ChromeEngine;
  browserRuntime: RuntimeRouter;
  browserLive: LiveRouter;
  turnResources: Pick<TurnResources, "free">;
  paneLink: { readonly available: boolean } | null;
  usedBrowserSessions: Map<string, Spec>;
  begin(): () => void;
  browserRunning(session: string, spec?: Spec): boolean;
  closeBrowser(session: string, spec: Spec): Promise<boolean>;
  switchProfile(session: string): { key: string; label: string };
  persistentKeys(): string[];
  browserSessionSpec(binaryPath: string, session: string, profile: string | undefined, egressPort: number, cdpUrl?: string, key?: string): Spec;
}

export function createBrowserSwitch({
  cfg, agentBrowserRuntime, chromeEngine, browserRuntime, browserLive, turnResources, paneLink,
  usedBrowserSessions, begin, browserRunning, closeBrowser, switchProfile, browserSessionSpec, persistentKeys,
}: BrowserSwitchDeps) {
  async function stopForSwitch(session: string, spec: Spec) {
    const target = chromeTarget(session, spec);
    const exited = target && chromeEngine.service.profile(target).run?.opened.exited;
    const stop = async () => {
      if (!await closeBrowser(session, spec)) return false;
      if (exited) await exited;
      if (!target) await agentBrowserRuntime.close(session);
      return true;
    };
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([stop(), new Promise<false>(resolve => { timer = setTimeout(() => resolve(false), 25_000); })]);
    } finally { clearTimeout(timer); }
  }

  const profileVersion = (engine: BrowserEngineKind) => (engine === "chrome" ? chromeEngine.launcher : chromeLauncher).profileVersion();

  async function switchSpec(next: BrowserEngineKind, session: string, key: string): Promise<Spec> {
    if (!isTemporaryBrowserSession(session)) requireReleased(sharedProfile(DATA_DIR, key, session, await profileVersion(next)).dir);
    if (next === "chrome") {
      chromeEngine.releaseLegacy(session);
      return chromeEngine.spec(session, key);
    }
    const engine = browserEngineStatus();
    if (engine.kind !== "ready") throw new Error("请修复内置浏览器后再试。");
    return browserSessionSpec(engine.binaryPath, session, isTemporaryBrowserSession(session) ? "guest" : undefined, await browserEgress.open(session), undefined, key);
  }

  async function verifySwitchTarget(session: string, spec: Spec) {
    const target = chromeTarget(session, spec);
    if (target) {
      const profile = chromeEngine.service.profile(target);
      if (profile.session !== session) throw new Error("浏览器分区已变更。");
      const run = await chromeEngine.service.running(profile);
      if (!profile.active() || !run.browser.connected || chromeEngine.onPane(spec) !== (cfg.browserEngine?.surface === "pane")) {
        throw new Error("无法确认目标浏览器分区。");
      }
      return;
    }
    if (attachesToChrome(spec.env)) throw new Error("不能切换到个人浏览器。");
    await chromeLauncher.ready(spec);
    const env = browserRuntimeEnv({ ...spec.env, AGENT_BROWSER_SESSION: session });
    if (!await startBrowserSession(spec.command, env) || typeof (await inRunningBrowser(spec.command, env, ["get", "url"]))?.url !== "string") {
      throw new Error("目标浏览器启动检查失败，已保留原设置。");
    }
  }

  async function prepareBrowserSwitch(next: BrowserEngineKind) {
    const release = begin();
    const original = browserEngineKind(cfg);
    const active = new Map<string, { spec: Spec; key: string; label: string }>();
    const stopped = new Set<string>();
    const staged = new Map<string, Spec>();
    const blocked = new Set<string>();
    const check = () => {
      if (browserRuntime.hasPendingFormWork()) throw new Error("请先完成表单并核对提交结果，再切换浏览器。");
      const sessions = new Set(active.keys());
      for (const [session, spec] of usedBrowserSessions) if (!attachesToChrome(spec.env)) sessions.add(session);
      for (const session of sessions) {
        if (browserRuntime.heldBy(session) || browserRuntime.working(session) || !turnResources.free(`browser:${session}`)) {
          throw new Error("请先交还浏览器并等待当前操作结束。");
        }
      }
      for (const profile of chromeEngine.service.profiles()) {
        if (profile.run?.browser.downloads?.list().some(file => file.state === "inProgress")
          || profile.run?.browser.pages().some(page => page.fileChoosers.open)) throw new Error("请先完成浏览器文件传输。");
        if (profile.control.owner || profile.control.uncertain || profile.run?.opened.personControl?.holding()
          || profile.starting || profile.stopping || profile.calls || profile.control.agents) throw new Error("请先交还浏览器并等待当前操作结束。");
      }
    };
    const commit = () => {
      for (const [session, spec] of staged) usedBrowserSessions.set(session, spec);
      release();
    };
    const rollback = async () => {
      try {
        for (const [session, spec] of staged) {
          if (!await stopForSwitch(session, spec).catch(() => false)) blocked.add(session);
        }
        for (const session of stopped) {
          const { key } = active.get(session)!;
          let spec: Spec | undefined;
          if (blocked.has(session)) continue;
          try {
            if (isTemporaryBrowserSession(session) || browserEngineKind(cfg) !== original || switchProfile(session).key !== key
              || !turnResources.free(`browser:${session}`) || browserRuntime.working(session) || browserRuntime.heldBy(session)) {
              blocked.add(session);
              continue;
            }
            spec = await switchSpec(original, session, key);
            await verifySwitchTarget(session, spec);
            usedBrowserSessions.set(session, spec);
          } catch {
            blocked.add(session);
            if (spec) await stopForSwitch(session, spec).catch(() => false);
          }
        }
        if (blocked.size) {
          const labels = [...blocked].map(session => active.get(session)!.label);
          throw new Error(`已保留原设置。以下浏览器未能安全恢复，请重新打开并核对登录状态：${labels.join("、")}。未重新执行任务。`);
        }
      } finally { release(); }
    };
    try {
      check();
      if (process.platform !== "win32" || process.arch !== "x64" || !process.env.AI_BOT_RESOURCES_PATH) return { commit, rollback };
      verifyWindowsBundle(process.env);
      if (next === "chrome" && cfg.browserEngine?.surface === "pane" && !paneLink?.available) throw new Error("请恢复 AI Bot 桌面窗口后再切换。");
      const version = await profileVersion(next);
      check();
      const candidates = new Map(usedBrowserSessions);
      for (const { session, key, run } of chromeEngine.service.profiles()) {
        if (!run) continue;
        const spec = candidates.get(session);
        if (spec && chromeTarget(session, spec)?.key !== key) throw new Error("无法唯一确认浏览器分区，请先关闭冲突的浏览器。");
        if (!spec) candidates.set(session, chromeEngine.spec(session, key));
      }
      for (const [session, spec] of candidates) {
        if (attachesToChrome(spec.env) || !browserRunning(session, spec)) continue;
        const { key, label } = switchProfile(session);
        const target = chromeTarget(session, spec);
        if (target ? target.key !== key || original !== "chrome" : original !== "agent-browser") throw new Error("请先关闭无法确认归属的浏览器。");
        active.set(session, { spec, key, label });
      }
      const bindings = new Map<string, string>();
      for (const key of new Set([...persistentKeys(), ...[...active.values()].map(entry => entry.key)])) {
        const session = shellSession(key);
        if (!session) continue;
        if (bindings.has(session)) throw new Error("无法唯一确认浏览器登录目录。");
        bindings.set(session, key);
        let shared;
        try { shared = sharedProfile(DATA_DIR, key, session, version); }
        catch (error) {
          if (error instanceof BrowserProfileError && error.reason === "Conflict" && cfg.browserEngine?.surface !== "pane"
            && !active.has(session) && !browserRunning(session) && !browserRuntime.heldBy(session)
            && !browserRuntime.working(session) && turnResources.free(`browser:${session}`)) continue;
          throw error;
        }
        if (cfg.browserEngine?.surface === "pane" && (shared.existed || active.has(session))) throw new Error("当前窗口无法共用内置登录目录，已保留原设置。");
        if (!active.has(session)) requireReleased(shared.dir);
        const spec = active.get(session)?.spec;
        if (spec?.env.AGENT_BROWSER_PROFILE && spec.env.AGENT_BROWSER_PROFILE !== shared.dir) throw new Error("浏览器登录目录已变更。");
      }
      for (const [session, { spec }] of active) {
        check();
        browserLive.closeForSession(session);
        if (!await stopForSwitch(session, spec).catch(() => false)) {
          blocked.add(session);
          throw new Error("浏览器未能安全关闭。");
        }
        stopped.add(session);
        usedBrowserSessions.delete(session);
      }
      if (!active.size) {
        const session = browserSessionId("", "guest");
        const key = `temp:${session}`;
        const spec = await switchSpec(next, session, key);
        let probeClosed: boolean;
        try { await verifySwitchTarget(session, spec); }
        finally {
          try { probeClosed = await stopForSwitch(session, spec); }
          finally { await browserEgress.release(next === "chrome" ? key : session); }
        }
        if (!probeClosed) throw new Error("测试浏览器未能安全关闭，已保留原设置。");
      }
      for (const [session, { key }] of active) {
        check();
        if (switchProfile(session).key !== key) throw new Error("浏览器配置已变更，请重新切换。");
        const spec = await switchSpec(next, session, key);
        staged.set(session, spec);
        await verifySwitchTarget(session, spec);
      }
      check();
      for (const [session, spec] of staged) {
        if (!browserRunning(session, spec) || switchProfile(session).key !== active.get(session)!.key) throw new Error("浏览器已关闭或配置已变更，请重新切换。");
      }
      return { commit, rollback };
    } catch (error) {
      await rollback();
      throw error;
    }
  }
  return prepareBrowserSwitch;
}
