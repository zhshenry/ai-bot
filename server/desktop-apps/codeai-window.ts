import { execFile } from "node:child_process";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import type { CodeAIWindowCapabilities } from "../../shared/codeai.ts";
import { CdpConnection } from "../browser/cdp/connection.ts";
import { pipeTransport } from "../browser/cdp/transport.ts";
import { CodeAIError, codeAISource } from "./codeai-api.ts";
import { discoverDesktopApp } from "./discovery.ts";
import { launchWorkBuddyPipe } from "./workbuddy-bridge.ts";
import { windowsProcessOwnerScript } from "../native-office/windows-process-owner.ts";

export type WindowAction = { kind: "probe" } | { kind: "sync" | "open"; id: string; project: string };
export interface CodeAIWindow {
  readonly alive: boolean;
  readonly origin: string;
  readonly installation: string;
  probe(check: () => void): Promise<CodeAIWindowCapabilities | undefined>;
  request(action: Exclude<WindowAction, { kind: "probe" }>, check: () => void): Promise<boolean>;
  dispose(): void;
}

// CodeAI 1.6.8 moves win and the remote connection ID into sessionStorage before replacing the URL with "/".
export const CODEAI_WINDOW = String.raw`async ({ origin, kind, id, project }) => {
  const url = new URL(location.href);
  const local = () => location.href === url.href && url.origin === origin && url.pathname === "/" && !url.hash &&
    !url.username && !url.password && window.codeaiElectron?.isElectron === true &&
    !window.sessionStorage.getItem("codeai_remoteConnectionId") &&
    !/^ssh:\/\//i.test(url.searchParams.get("project") || window.sessionStorage.getItem("fufan_projectPath") || "") &&
    (url.search ? url.searchParams.get("win") === "1" && url.searchParams.getAll("win").length === 1 &&
      [...url.searchParams].every(([key, value]) => key === "win" || key === "project" || key === "connectionId" && !value)
      : window.sessionStorage.getItem("codeai_windowScoped") === "1");
  if (!local()) return false;
  const open = typeof window.codeaiElectron.multiWindow?.openSession === "function";
  if (kind === "open") {
    if (!open) return false;
    return await window.codeaiElectron.multiWindow.openSession(project, "", id) === true ? true : null;
  }
  const discover = async () => {
    const assets = new Set();
    for (const el of document.head.querySelectorAll('link[rel="modulepreload"],script[type="module"][src]')) {
      const href = el.href || el.src;
      if (href?.startsWith(origin + "/") && /^\/assets\/index-[A-Za-z0-9_-]{1,96}\.js$/.test(href.slice(origin.length)) &&
          performance.getEntriesByName(href, "resource").length) assets.add(href);
    }
    if (assets.size !== 1) return;
    const [asset] = assets;
    const exported = [...new Set(Object.values(await import(asset)))];
    if (!local()) return;
    const stores = exported.filter(x => typeof x?.getState === "function" && typeof x.subscribe === "function" &&
      typeof x.getInitialState === "function");
    const unique = items => items.length === 1 && items[0];
    const current = unique(stores.filter(x => typeof x.getState()?.setProjectPath === "function" && "projectPath" in x.getState()));
    const history = unique(stores.filter(x => Array.isArray(x.getState()?.sessions) && typeof x.getState().upsertSession === "function"));
    const api = unique(exported.filter(x => typeof x?.getSessions === "function" && typeof x.getSessionMessages === "function"));
    if (current && history && current !== history && api) return { current, history, api };
  };
  let timer;
  const deadline = new Promise(resolve => { timer = setTimeout(resolve, 800); });
  const found = await Promise.race([discover(), deadline]).catch(() => undefined).finally(() => clearTimeout(timer));
  if (!local()) return false;
  if (kind === "probe") return { open, sync: !!found };
  if (!found) return false;
  const { current, history, api } = found;
  const matches = () => local() && current.getState().projectPath === project;
  if (kind !== "sync" || !matches()) return false;
  const lookup = async path => (await api.getSessions(path, 1000)).sessions.filter(row => row.id === id);
  let rows = await lookup(project);
  if (rows.length === 0 && matches()) rows = await lookup(undefined);
  if (!matches() || rows.length !== 1) return false;
  const row = rows[0];
  if (row.projectPath !== project || row.isInternal || row.isSubAgent || !(row.name || row.summary || row.messageCount > 0)) return false;
  const existing = history.getState().sessions.find(item => item.id === id);
  if (existing && existing.projectPath !== project) return false;
  if (!existing) history.getState().upsertSession(row);
  return history.getState().sessions.some(item => item.id === id && item.projectPath === project);
}`;

function mainPage(value: string, origin: string) {
  try {
    const url = new URL(value);
    return url.origin === origin && !url.username && !url.password && url.pathname === "/" && !url.hash &&
      (!url.search || url.searchParams.get("win") === "1" && url.searchParams.getAll("win").length === 1 &&
      [...url.searchParams].every(([key, value]) => key === "win" || key === "project" || key === "connectionId" && !value));
  } catch { return false; }
}

// CodeAI 1.6.8 records only the port. Its Electron utility process must own the new listener.
const verifyListener = String.raw`
$ErrorActionPreference = "Stop"
$env:PSModulePath = [IO.Path]::Combine($PSHOME, "Modules")
$port = [int]$env:AI_BOT_CODEAI_PORT
$rows = @(Get-CimInstance -Namespace root/StandardCimv2 -ClassName MSFT_NetTCPConnection -Filter "State = 2 AND LocalPort = $port" | Where-Object { $_.LocalAddress -in @("127.0.0.1","0.0.0.0","::") })
if ($rows.Length -eq 0) { Write-Output "offline"; exit }
if ($rows.Length -ne 1 -or $rows[0].LocalAddress -ne "127.0.0.1") { exit }
${windowsProcessOwnerScript}
$process = Get-Process -Id $rows[0].OwningProcess
if ($process.SessionId -eq [Diagnostics.Process]::GetCurrentProcess().SessionId -and
    $process.Path -ieq $env:AI_BOT_CODEAI_EXE -and
    [AiBotProcessOwner]::Sid($process.Id) -eq [Security.Principal.WindowsIdentity]::GetCurrent().User.Value) { Write-Output "verified" }
`;

export async function verifyCodeAIPort(source: ReturnType<typeof codeAISource>, signal: AbortSignal) {
  const root = process.env.SystemRoot;
  if (!root || process.platform !== "win32") throw new CodeAIError("changed");
  const answer = await promisify(execFile)(join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
    ["-NoProfile", "-NonInteractive", "-Command", verifyListener], { windowsHide: true, signal, timeout: 8000,
      env: { SystemRoot: root, TEMP: process.env.TEMP, TMP: process.env.TMP, AI_BOT_CODEAI_EXE: source.installation, AI_BOT_CODEAI_PORT: new URL(source.origin).port },
    }).then(result => result.stdout.trim(), () => "");
  signal.throwIfAborted();
  if (answer !== "verified") throw new CodeAIError(answer === "offline" ? "offline" : "changed");
}

export async function startCodeAIWindow(signal: AbortSignal, expectedInstallation?: string, beforeLaunch?: () => void) {
  const installation = discoverDesktopApp("codeai-desktop").installations[0]?.executable;
  if (!installation || !process.env.SystemRoot) throw new CodeAIError("offline");
  if (expectedInstallation && installation !== expectedInstallation) throw new CodeAIError("changed");
  const { stdout } = await promisify(execFile)(join(process.env.SystemRoot, "System32", "tasklist.exe"),
    ["/FI", "IMAGENAME eq CodeAI.exe", "/FO", "CSV", "/NH"], { windowsHide: true, signal, timeout: 5000 });
  if (/CodeAI\.exe/i.test(stdout)) throw new CodeAIError("running");
  signal.throwIfAborted();
  beforeLaunch?.();
  const child = launchWorkBuddyPipe(installation, ["--remote-debugging-pipe"]);
  return connectCodeAIWindow(signal, child, installation, codeAISource);
}

export async function connectCodeAIWindow(signal: AbortSignal, child: ReturnType<typeof launchWorkBuddyPipe>, installation: string, locate: typeof codeAISource): Promise<CodeAIWindow> {
  const cdp = new CdpConnection(pipeTransport(child.stdio[3] as Writable, child.stdio[4] as Readable), { defaultTimeoutMs: 3000 });
  child.once("exit", () => cdp.close());
  child.once("error", () => cdp.close());
  child.unref();
  for (const stream of child.stdio) if (stream && "unref" in stream && typeof stream.unref === "function") stream.unref();
  let origin = "";
  const evaluate = async (action: WindowAction, check: () => void) => {
    check();
    const { targetInfos } = await cdp.root.send<{ targetInfos: Array<{ type: string; url: string; targetId: string }> }>("Target.getTargets");
    for (const target of targetInfos) {
      check();
      if (target.type !== "page" || !mainPage(target.url, origin)) continue;
      const { sessionId } = await cdp.root.send<{ sessionId: string }>("Target.attachToTarget", { targetId: target.targetId, flatten: true });
      try {
        check();
        const res = await cdp.session(sessionId)!.send<{ result: { value?: boolean | CodeAIWindowCapabilities } }>("Runtime.evaluate", {
          expression: "(" + CODEAI_WINDOW + ")(" + JSON.stringify({ ...action, origin }) + ")", returnByValue: true, awaitPromise: true,
        }, { pageWorld: true });
        const value = res.result?.value;
        if (action.kind === "probe" && value && typeof value === "object" && typeof value.open === "boolean" && typeof value.sync === "boolean") return value;
        if (value === true) return true;
        // Only an explicit pre-dispatch skip permits trying another page. A lost IPC receipt must not replay the open.
        if (action.kind === "open" && value !== false) return false;
      } finally { await cdp.root.send("Target.detachFromTarget", { sessionId }).catch(() => {}); }
    }
    return false;
  };
  const probe: CodeAIWindow["probe"] = async check => {
    const value = await evaluate({ kind: "probe" }, check);
    return typeof value === "object" ? value : undefined;
  };
  try {
    while (!cdp.closed) {
      await delay(250, undefined, { signal });
      try {
        const source = locate();
        if (source.installation !== installation) throw new CodeAIError("changed");
        origin = source.origin;
        if (await probe(() => signal.throwIfAborted())) {
          return { get alive() { return !cdp.closed; }, origin, installation, probe,
            request: async (action, check) => await evaluate(action, check) === true, dispose: () => cdp.close() };
        }
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof CodeAIError && error.problem === "changed") throw error;
      }
    }
    throw new CodeAIError("offline");
  } catch (error) { cdp.close(); throw error; }
}
