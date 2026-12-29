// The Chrome agent-browser starts for the bots, prepared once per binary: found or downloaded, its identity read, and a
// launcher written that gives it that identity. The engine's own browser stays when nothing here applies, or with
// AI_BOT_BROWSER_LEGACY_SHELL=1; once a machine's choice is made it is not switched while the server runs.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";

import { CHROME_VERSION } from "../../browser-bundle-release.ts";
import { verifyWindowsBundle, windowsBundle } from "./bundled.ts";
import { bindProfile, sharedProfile } from "./shared-profile.ts";
import { reserveShellProfile, versionOf } from "./profile.ts";
import { browserEngineStatus, browserProfileDirectory, consumeShellState, windowsShellEnvironment } from "../../browser-engine.ts";
import { attachesToChrome, browserRuntimeEnv, ownsBrowserViewport, type BrowserLaunch } from "../../browser-runtime.ts";
import { DATA_DIR } from "../../config.ts";
import { augmentedPath } from "../../env-path.ts";
import { calibrateIdentity, chromeFingerprint, loadOrCalibrateIdentity, type CalibratedIdentity } from "./calibrate.ts";
import { needsNoSandbox, type ChromeIdentity } from "./identity.ts";
import { installChromeForTesting, type ChromeForTestingPin, type DownloadProgress } from "./install.ts";
import { chromeHost, installedGoogleChrome, installedMicrosoftEdge, resolveChromePlan, type ChromeEngine, type ChromeHost, type ChromePlan, type FoundChrome } from "./resolve.ts";
import { IdentitySidecars } from "./sidecar.ts";
import { browserLanguage, browserTimeZone, languageList, launcherFlags, launcherPath, primaryScreen, writeLauncher, type LauncherBox, type LauncherSettings, type Screen } from "./wrapper.ts";
import { BROWSER_CGROUP_ENV, browserCgroupDir } from "../memory-cgroup.ts";

type Ready = { kind: "ready"; chrome: FoundChrome; identity: ChromeIdentity; product: string; fingerprint: string; launcher?: LauncherSettings };
type State =
  | { kind: "idle" }
  | { kind: "preparing" }
  | { kind: "downloading"; pin: ChromeForTestingPin; progress: DownloadProgress }
  | Ready
  | { kind: "failed"; reason: string; cause: unknown };

type LaunchSpec = { command: string; env?: Record<string, string | undefined> };

const SOURCES: Record<FoundChrome["source"], string> = {
  bundled: "AI Bot",
  installed: "installed",
  downloaded: "downloaded",
  named: "named by AI_BOT_CHROME_PATH or AGENT_BROWSER_EXECUTABLE_PATH",
  "agent-browser": "installed by agent-browser",
};

const megabytes = (bytes: number) => Math.round(bytes / 1_048_576);
const message = (error: unknown) => error instanceof Error ? error.message : String(error);

export { chromeFingerprint };

/** A data dir on a volume mounted noexec cannot run the launcher; finding that out before the engine needs it keeps the
 * engine's own browser instead of a browser that never starts. A check that only ran out of time still ran: a noexec
 * volume refuses the launcher at once. That happens on a Cloud machine in its first seconds after a restart, starved of
 * CPU, and must not cost it this launcher until the next restart. */
export function runsLauncher(path: string, env: NodeJS.ProcessEnv, timeoutMs = 10_000): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(path, ["--version"], { env, timeout: timeoutMs, windowsHide: true }, (error) => {
      if (!error || error.killed) return resolve();
      reject(new Error(`the browser launcher does not run here: ${error.message}`));
    });
  });
}

export interface ChromeLauncherOptions {
  dataDir: string;
  env?: NodeJS.ProcessEnv;
  /** Current application language, used after AI_BOT_BROWSER_LANG and before the host locale. */
  language?: () => string | undefined;
  platform?: NodeJS.Platform;
  arch?: string;
  host?: ChromeHost;
  engine?: () => ChromeEngine | null;
  calibrate?: (executable: string, env: NodeJS.ProcessEnv) => Promise<ChromeIdentity>;
  install?: typeof installChromeForTesting;
  screen?: () => Promise<Screen>;
  checkLauncher?: (path: string, env: NodeJS.ProcessEnv) => Promise<void>;
  sidecars?: IdentitySidecars;
  readyWaitMs?: number;
  log?: (line: string) => void;
  /** False for AI Bot's own driver, which needs the binary and its identity but no launcher for agent-browser. */
  wrapper?: boolean;
  /** Chrome's sandbox while its identity is read; by default off only where agent-browser turns it off. */
  sandbox?: boolean;
}

export class ChromeLauncher implements BrowserLaunch {
  /** The launcher path also identifies managed launch requests until Chrome is ready. */
  readonly path: string;
  private state: State = { kind: "idle" };
  private preparing: Promise<void> | null = null;
  private screen: Promise<Screen> | null = null;
  private readonly options: Required<Pick<ChromeLauncherOptions, "dataDir" | "env" | "platform" | "readyWaitMs">> & ChromeLauncherOptions;
  private readonly host: ChromeHost;
  private readonly sidecars: IdentitySidecars;
  private readonly windowsArgs = new WeakMap<LaunchSpec, string>();
  private language: (() => string | undefined) | undefined;
  private box: (() => LauncherBox | null) | null = null;

  constructor(options: ChromeLauncherOptions) {
    const env = options.env ?? process.env;
    const platform = options.platform ?? process.platform;
    this.options = { ...options, env, platform, readyWaitMs: options.readyWaitMs ?? 45_000 };
    this.language = options.language;
    this.host = options.host ?? chromeHost({ dataDir: options.dataDir, env, platform, arch: options.arch });
    this.sidecars = options.sidecars ?? new IdentitySidecars();
    this.path = launcherPath(options.dataDir, platform);
  }

  /** Every Chrome started from now on runs in the box this returns (a Team Cloud's); the launcher is written again. */
  boxWith(box: () => LauncherBox | null): void {
    this.box = box;
    if (this.state.kind === "ready" && this.state.launcher) {
      const launcher = { ...this.state.launcher, ...this.boxed() };
      if (this.options.platform !== "win32") writeLauncher(this.path, launcher, this.options.platform);
      this.state = { ...this.state, launcher };
    }
  }

  private boxed(): { box?: LauncherBox } {
    const box = this.box?.() ?? null;
    return box ? { box } : {};
  }

  private get packagedWindows(): boolean {
    return this.host.platform === "win32" && this.host.arch === "x64" && !!this.host.env.AI_BOT_RESOURCES_PATH;
  }

  plan(): ChromePlan {
    // Once a download has started, a browser agent-browser's PATH shows later must not switch a session's launcher.
    const downloading = this.state.kind === "preparing" || this.state.kind === "downloading";
    const plan = resolveChromePlan(this.host, this.options.engine ? this.options.engine() : this.managedEngine(), { downloading });
    if (this.options.wrapper !== false && plan.kind === "chrome" && plan.chrome.source === "bundled") {
      return { kind: "legacy", reason: "AI Bot bundled Chromium", bundled: true };
    }
    return plan;
  }

  /** agent-browser runs its own headless shell, which many sites refuse, only because no Google Chrome is installed here. */
  runsShellForWantOfChrome(): boolean {
    const plan = this.plan();
    if (plan.kind === "legacy") return plan.noChrome === true;
    // A download that failed, or a downloaded Chrome that then failed its checks, leaves the engine on its own shell; an installed Chrome it would use instead does not.
    const downloadFailed = plan.kind === "download" || (plan.kind === "chrome" && plan.chrome.source === "downloaded");
    return this.state.kind === "failed" && downloadFailed && installedGoogleChrome(this.host) === null;
  }

  /** Keep the shared agent-browser launcher and sidecar in the application's current language. */
  setLanguageProvider(language: (() => string | undefined) | undefined): void {
    this.language = language ?? this.options.language;
    this.followLanguage();
  }

  private resolvedLanguage(): string | undefined {
    return browserLanguage(this.options.env, this.language?.());
  }

  /** What agent-browser's environment gains: nothing while the engine keeps its own browser. */
  env(): Record<string, string> {
    if ((this.state.kind === "failed" && !this.packagedWindows) || this.plan().kind === "legacy") return {};
    void this.prepare();
    this.followTimeZone();
    this.followLanguage();
    return { AGENT_BROWSER_EXECUTABLE_PATH: this.path, AGENT_BROWSER_HIDE_SCROLLBARS: "0" };
  }

  /** The owner's app can give a Cloud its time zone at any time (server/time-zone.ts): the next Chrome this starts tells
   * time in it too, rather than the zone the server had when the launcher was written. */
  private followTimeZone(): void {
    const state = this.state;
    if (state.kind !== "ready" || !state.launcher) return;
    const timeZone = browserTimeZone(this.options.env, this.options.platform);
    if (timeZone === state.launcher.timeZone) return;
    const launcher = { ...state.launcher, timeZone };
    try {
      if (this.options.platform !== "win32") writeLauncher(this.path, launcher, this.options.platform);
      this.state = { ...state, launcher };
      this.log(`browser: the next browser started tells time in ${timeZone ?? "the system's zone"}`);
    } catch (error) {
      this.log(`browser: could not move the browser to ${timeZone ?? "the system's zone"} (${message(error)})`);
    }
  }

  private followLanguage(): void {
    const state = this.state;
    if (state.kind !== "ready" || !state.launcher) return;
    const language = this.resolvedLanguage();
    if (language === state.launcher.language) return;
    const launcher = { ...state.launcher, language };
    try {
      if (this.options.platform !== "win32") writeLauncher(this.path, launcher, this.options.platform);
      this.state = { ...state, launcher };
      this.log(`browser: the next browser started uses ${language ?? "the system's language"}`);
    } catch (error) {
      this.log(`browser: could not change the browser language to ${language ?? "the system's language"} (${message(error)})`);
    }
  }

  start(): void {
    if (this.plan().kind !== "legacy") void this.prepare();
  }

  prepare(): Promise<void> {
    if (this.preparing) return this.preparing;
    if (this.state.kind === "failed" || (this.state.kind === "ready" && this.fresh(this.state))) return Promise.resolve();
    const plan = this.plan();
    if (plan.kind === "legacy") return Promise.resolve();
    const previous = this.state.kind === "ready" && !this.packagedWindows ? this.state : null;
    if (!previous) this.state = { kind: "preparing" };
    this.preparing = this.prepareFor(plan).then((ready) => {
      this.state = ready;
      this.followLanguage();
      this.log(`browser: ${this.describe()}`);
    }, (error: unknown) => {
      // A launcher that already works is kept as it is: switching browsers under a running session would lose its pages.
      this.state = previous ? { ...previous, fingerprint: this.fingerprintOr(previous) } : { kind: "failed", reason: message(error), cause: error };
      const action = previous ? "keeping the browser already set up"
        : this.packagedWindows ? "the next call will retry the same driver" : "bots keep the engine's own browser";
      this.log(`browser: Chrome could not be prepared (${message(error)}); ${action}`);
    }).finally(() => { this.preparing = null; });
    return this.preparing;
  }

  async profileVersion(): Promise<string> {
    const plan = this.plan();
    if (plan.kind === "legacy") {
      if (!plan.bundled && this.host.env.AI_BOT_BROWSER_LEGACY_SHELL?.trim() !== "1") throw new Error(plan.reason);
      verifyWindowsBundle(this.host.env);
      return CHROME_VERSION;
    }
    return (await this.binary()).identity.userAgentMetadata.fullVersion;
  }

  async ready(spec: LaunchSpec): Promise<void> {
    const env = spec.env;
    if (!env || attachesToChrome(env)) return;
    if (this.packagedWindows && this.managedEngine()?.managed) {
      const bundle = windowsBundle(this.host.env.AI_BOT_RESOURCES_PATH!);
      const legacy = this.plan().kind === "legacy";
      if (spec.command !== bundle.engine || (legacy ? env.AGENT_BROWSER_EXECUTABLE_PATH !== bundle.launcher : !this.uses(spec))) {
        throw new Error("内置浏览器启动路径与安装包不一致。");
      }
      const version = await this.profileVersion();
      if (env.AI_BOT_SHELL_KEY) {
        const shared = sharedProfile(this.options.dataDir, env.AI_BOT_SHELL_KEY, env.AGENT_BROWSER_SESSION!, version);
        if (shared.dir !== env.AGENT_BROWSER_PROFILE || shared.restore !== env.AGENT_BROWSER_RESTORE) throw new Error("浏览器登录目录已变更。");
        bindProfile(shared);
      } else if (env.AGENT_BROWSER_PROFILE) {
        const session = env.AGENT_BROWSER_SESSION!;
        if (env.AGENT_BROWSER_PROFILE !== browserProfileDirectory(session, this.options.dataDir)) throw new Error("浏览器登录目录已变更。");
        reserveShellProfile(env.AGENT_BROWSER_PROFILE, session, version, true);
      }
      if (legacy) return;
    } else {
      if (!this.uses(spec)) return;
      await this.waitReady(true);
    }
    this.followLanguage();
    if (this.options.platform === "win32" && this.state.kind === "ready") {
      // agent-browser 0.45 uses CreateProcessW directly on Windows and accepts newline-delimited AGENT_BROWSER_ARGS.
      const args = this.windowsArgs.get(spec) ?? env.AGENT_BROWSER_ARGS ?? "";
      this.windowsArgs.set(spec, args);
      env.AGENT_BROWSER_EXECUTABLE_PATH = this.state.chrome.path;
      if (this.state.chrome.source === "bundled") Object.assign(env, windowsShellEnvironment(spec.command, { ...env, AGENT_BROWSER_ARGS: args }, "win32", this.host.env.AI_BOT_RESOURCES_PATH));
      else if (this.state.launcher) env.AGENT_BROWSER_ARGS = [args, ...launcherFlags(this.state.launcher, "win32")].filter(Boolean).join("\n");
    }
  }

  async started(session: string, spec: LaunchSpec): Promise<void> {
    if (spec.env?.AI_BOT_SHELL_KEY) consumeShellState(browserRuntimeEnv({ ...spec.env, AGENT_BROWSER_SESSION: session }));
    if (this.state.kind !== "ready" || this.state.chrome.source === "bundled" || !this.uses(spec) || !ownsBrowserViewport(spec.env ?? {})) return;
    await this.sidecars.ensure(session, spec, { ...this.state.identity, acceptLanguage: languageList(this.resolvedLanguage()) });
  }

  stopped(session: string): void {
    this.sidecars.forget(session);
  }

  /** For the browser status, e.g. "Google Chrome 153 (installed)". */
  describe(): string {
    const state = this.state;
    if (state.kind === "ready") return `${product(state.chrome, state.identity)} ${state.identity.userAgentMetadata.fullVersion.split(".")[0]} (${SOURCES[state.chrome.source]})`;
    const plan = this.plan();
    if (plan.kind === "legacy") return `${this.engineBrowser()} (${plan.reason})`;
    if (state.kind === "failed") return `${this.engineBrowser()} (Chrome could not be started: ${state.reason})`;
    if (state.kind === "downloading") return `Chrome for Testing ${state.pin.version} (downloading: ${megabytes(state.progress.received)} of ${megabytes(state.progress.total)} MB)`;
    if (plan.kind === "download") return `Chrome for Testing ${plan.pin.version} (not downloaded yet)`;
    return `${product(plan.chrome)} (${SOURCES[plan.chrome.source]}; not started yet)`;
  }


  private chromeEnv(): NodeJS.ProcessEnv {
    return this.options.env;
  }

  private uses(spec: LaunchSpec): boolean {
    return Boolean(spec.env && (spec.env.AGENT_BROWSER_EXECUTABLE_PATH === this.path || this.windowsArgs.has(spec)) && !attachesToChrome(spec.env));
  }

  private fresh(state: Ready): boolean {
    try { return chromeFingerprint(state.chrome.path) === state.fingerprint; } catch { return false; }
  }

  private fingerprintOr(state: Ready): string {
    try { return chromeFingerprint(state.chrome.path); } catch { return state.fingerprint; }
  }

  private async prepareFor(plan: Exclude<ChromePlan, { kind: "legacy" }>): Promise<Ready> {
    let chrome = plan.kind === "download" ? await this.download(plan.pin) : plan.chrome;
    const bundle = this.packagedWindows ? verifyWindowsBundle(this.host.env) : null;
    let identity: CalibratedIdentity;
    try {
      identity = await this.identityOf(chrome);
    } catch (error) {
      if (plan.kind !== "chrome" || plan.chrome.source !== "installed") throw error;
      if (plan.fallback) {
        this.log(`browser: Google Chrome at ${chrome.path} could not start headless (${message(error)}); using Chrome for Testing`);
        chrome = await this.download(plan.fallback);
        identity = await this.identityOf(chrome);
      } else if (bundle) {
        this.log(`browser: Google Chrome could not start headless (${message(error)}); using the bundled Chromium`);
        chrome = { path: bundle.launcher, source: "bundled" };
        identity = await this.identityOf(chrome);
      } else if (this.options.platform === "win32") {
        const edge = installedMicrosoftEdge(this.host);
        if (!edge || edge.toLowerCase() === chrome.path.toLowerCase()) throw error;
        this.log(`browser: Google Chrome at ${chrome.path} could not start headless (${message(error)}); trying Microsoft Edge`);
        chrome = { path: edge, source: "installed" };
        identity = await this.identityOf(chrome);
      } else {
        throw error;
      }
    }
    const { env, platform } = this.options;
    let launcher: LauncherSettings | undefined;
    if (this.options.wrapper !== false && chrome.source !== "bundled") {
      this.screen ??= this.options.screen ? this.options.screen() : primaryScreen(platform, env);
      launcher = {
        chrome: chrome.path, userAgent: identity.userAgent, screen: await this.screen,
        language: this.resolvedLanguage(), timeZone: browserTimeZone(env, platform),
        ...this.boxed(),
        ...(platform === "linux" && browserCgroupDir(env[BROWSER_CGROUP_ENV]) ? { memoryGroup: browserCgroupDir(env[BROWSER_CGROUP_ENV])! } : {}),
      };
      if (platform !== "win32") {
        writeLauncher(this.path, launcher, platform);
        await (this.options.checkLauncher ?? runsLauncher)(this.path, this.chromeEnv());
      }
    }
    return { kind: "ready", chrome, identity: { userAgent: identity.userAgent, userAgentMetadata: identity.userAgentMetadata }, product: identity.product, fingerprint: identity.fingerprint, ...(launcher ? { launcher } : {}) };
  }

  private async download(pin: ChromeForTestingPin): Promise<FoundChrome> {
    this.state = { kind: "downloading", pin, progress: { received: 0, total: pin.bytes } };
    const path = await (this.options.install ?? installChromeForTesting)({
      dataDir: this.options.dataDir, pin,
      onProgress: (progress) => { if (this.state.kind === "downloading") this.state = { ...this.state, progress }; },
    });
    return { path, source: "downloaded" };
  }

  /** Read once per binary version and kept, since starting a browser to read it takes about a second. */
  private async identityOf(chrome: FoundChrome): Promise<CalibratedIdentity> {
    const env = this.chromeEnv();
    const injected = this.options.calibrate;
    const calibrate = injected
      ? async (options: { executablePath: string }): Promise<CalibratedIdentity> => {
        const read = await injected(options.executablePath, env);
        return { ...read, product: `Chrome/${read.userAgentMetadata.fullVersion}`, fingerprint: chromeFingerprint(options.executablePath), calibratedAt: new Date().toISOString() };
      }
      : calibrateIdentity;
    const host = this.options.platform === "linux" && existsSync("/.dockerenv") ? "container" : "desktop";
    const shell = chrome.source === "bundled";
    const options = { executablePath: chrome.path, host, env, ...(shell ? { shellVersion: CHROME_VERSION } : {}), sandbox: this.options.sandbox ?? !needsNoSandbox(env) } as const;
    return (await loadOrCalibrateIdentity(this.options.dataDir, options, calibrate)).identity;
  }

  /** The Chrome and its identity for AI Bot's own driver: found or downloaded once, and read once per version. */
  async binary(): Promise<{ path: string; identity: ChromeIdentity; product: string; source: FoundChrome["source"] }> {
    const plan = this.plan();
    if (plan.kind === "legacy") throw new Error(`no Chrome to run here (${plan.reason})`);
    if (this.packagedWindows) {
      verifyWindowsBundle(this.host.env);
      if (this.state.kind === "failed") this.state = { kind: "idle" };
    }
    const state = await this.waitReady(false);
    if (this.packagedWindows) {
      if (!this.fresh(state)) throw new Error("浏览器版本已变更，请重试。");
      const version = state.identity.userAgentMetadata.fullVersion;
      if (!/^\d+\.\d+\.\d+\.\d+$/.test(version) || version !== versionOf(state.product)) throw new Error("无法确认浏览器版本。");
    }
    return { path: state.chrome.path, identity: state.identity, product: state.product, source: state.chrome.source };
  }

  private async waitReady(agentBrowser: boolean): Promise<Ready> {
    let timer: NodeJS.Timeout | undefined;
    const done = await Promise.race([
      this.prepare().then(() => true),
      new Promise<false>((resolve) => { timer = setTimeout(() => resolve(false), this.options.readyWaitMs); timer.unref?.(); }),
    ]);
    clearTimeout(timer);
    const state = this.state;
    if (!done) {
      throw new Error(state.kind === "downloading"
        ? `Getting the browser ready (${megabytes(state.progress.received)} of ${megabytes(state.progress.total)} MB). Try again in a minute.`
        : "Getting the browser ready. Try again in a moment.");
    }
    if (state.kind === "failed") {
      const retry = agentBrowser ? " Try again: your next browser call uses the built-in browser." : "";
      throw new Error(`Chrome could not be started (${state.reason}).${retry}`, { cause: state.cause });
    }
    if (state.kind !== "ready") throw new Error("Chrome is not ready yet. Try again in a moment.");
    return state;
  }

  private managedEngine(): ChromeEngine | null {
    const status = browserEngineStatus({ dataDir: this.options.dataDir, env: this.options.env, platform: this.options.platform, arch: this.options.arch });
    return status.kind === "ready" ? { managed: status.managed } : null;
  }

  private engineBrowser(): string {
    const named = this.options.env.AGENT_BROWSER_EXECUTABLE_PATH?.trim();
    if (named) return named;
    return this.options.env.AI_BOT_RESOURCES_PATH ? "the bundled Chromium headless shell" : "agent-browser's own browser";
  }

  private log(line: string): void {
    (this.options.log ?? console.log)(line);
  }
}

function product(chrome: FoundChrome, identity?: ChromeIdentity): string {
  if (chrome.source === "bundled") return "Chromium Headless Shell";
  if (identity?.userAgentMetadata.brands.some(({ brand }) => brand === "Google Chrome")) return "Google Chrome";
  if (identity?.userAgentMetadata.brands.some(({ brand }) => brand === "Microsoft Edge")) return "Microsoft Edge";
  if (chrome.source === "installed") return /msedge\.exe$/iu.test(chrome.path) ? "Microsoft Edge" : "Google Chrome";
  return chrome.source === "downloaded" || /for Testing|chrome-(?:linux|mac|win)/iu.test(chrome.path) ? "Chrome for Testing" : "Chromium";
}

// Linux discovery looks where agent-browser does: it is started with the augmented PATH.
export const chromeLauncher = new ChromeLauncher({ dataDir: DATA_DIR, host: chromeHost({ dataDir: DATA_DIR, enginePath: augmentedPath }) });
