import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { basename, delimiter, dirname, isAbsolute, join, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";
import type { NativeOfficeApp } from "../../shared/native-office.ts";
import { loopbackOrigin } from "../im-channels/transport.ts";
import { parseWelinkAuth } from "./welink-auth-status.ts";
import { officeAvailable } from "./enterprise.ts";

export const officeFixture = () => loopbackOrigin(process.env.AI_BOT_TEST_OFFICE_ORIGIN);
export const officeRoots = () => [join(dirname(process.execPath), "resources"), join(dirname(process.execPath), "..", "resources"), join(dirname(process.cwd()), "cmo_workbench", "vendor")];
export function officeEnvironment(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const names = new Set(["PATH", "PATHEXT", "COMSPEC", "SYSTEMROOT", "WINDIR", "SYSTEMDRIVE", "HOME", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA", "PROGRAMFILES", "PROGRAMFILES(X86)", "TEMP", "TMP", "USERNAME", "USERDOMAIN", "COMPUTERNAME", "LANG", "LC_ALL", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "ALL_PROXY", "SSL_CERT_FILE", "SSL_CERT_DIR", "CURL_CA_BUNDLE"]);
  return Object.fromEntries(Object.entries(source).filter(([key]) => names.has(key.toUpperCase())));
}
export function officeExecutable(id: NativeOfficeApp, specified?: string): string {
  const name = `${id}-cli.exe`;
  if (officeFixture()) return specified || name;
  if (specified) {
    if (!isAbsolute(specified) || basename(specified).toLowerCase() !== name || !existsSync(specified)) throw new Error("Invalid office executable");
    return resolve(specified);
  }
  const roots = officeRoots();
  const paths = [...roots.map(root => join(root, id, name)), join(process.env.ProgramFiles || "C:/Program Files", "WeClaw Desktop/resources/bundled/opencode", name), join(process.env["ProgramFiles(x86)"] || "C:/Program Files (x86)", "UniAssistant/resources/bundled/opencode", name), ...(process.env.PATH || "").split(delimiter).filter(Boolean).map(root => join(root.replace(/^"|"$/g, ""), name))];
  return paths.find(file => existsSync(file)) || "";
}
export const welinkAccount = (raw: string): string => {
  const auth = parseWelinkAuth(raw);
  return auth.state === "ready" ? auth.account || "" : "";
};
/** CLI diagnostics are parsed locally for login health and never used as a public error message. */
export class OfficeCommandError extends Error {
  readonly diagnostic: string;
  readonly details: { code?: string | number; exitCode?: number; status?: number; timedOut?: boolean; cancelled?: boolean; stage?: "account_check" | "operation" };
  constructor(diagnostic: string, details: OfficeCommandError["details"] = {}) {
    super("Office command failed; check connection and operation result."); this.diagnostic = diagnostic; this.details = details;
  }
}
export interface OfficeProcessResult {
  stdout: string; stderr: string; exitCode: number | null; started: boolean; timedOut: boolean; cancelled: boolean; truncated: boolean;
}
export function officeRunner(id: NativeOfficeApp, executable: string, fixtureOrigin?: string) {
  function checkAvailable() {
    if (id !== "tmeet" && !officeAvailable(id)) throw new Error("Office connector unavailable");
  }
  const fixture = loopbackOrigin(fixtureOrigin) ?? officeFixture();
  const env = id === "tmeet" ? { ...officeEnvironment(), HOME: dirname(executable), USERPROFILE: dirname(executable), APPDATA: dirname(executable), LOCALAPPDATA: dirname(executable) } : officeEnvironment();
  const invokeFixture = async (args: string[], signal: AbortSignal, data?: (text: string) => void) => {
    const response = await fetch(fixture + "/" + id, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ args }), signal });
    let text = ""; const decoder = new TextDecoder();
    for await (const chunk of response.body!) { const part = decoder.decode(chunk, { stream: true }); text += part; if (text.length > 8 * 1024 * 1024) throw new Error("Office output too large"); data?.(part); }
    if (!response.ok) throw new OfficeCommandError(text, { status: response.status, stage: args[0] === "auth" ? "account_check" : "operation" });
    return text;
  };
  return {
    fixture: !!fixture,
    async runResult(args: string[], timeoutMs = 30_000, signal?: AbortSignal): Promise<OfficeProcessResult> {
      checkAvailable();
      const deadline = AbortSignal.timeout(timeoutMs), combined = signal ? AbortSignal.any([deadline, signal]) : deadline;
      if (fixture) {
        const response = await fetch(fixture + "/" + id, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ args, capture: true }), signal: combined });
        const raw = await response.text();
        if (Buffer.byteLength(raw) > 8 * 1024 * 1024) throw new OfficeCommandError("Office output too large");
        if (response.headers.get("x-aibot-office-process") === "1") return JSON.parse(raw) as OfficeProcessResult;
        return { stdout: raw, stderr: "", exitCode: response.ok ? 0 : response.status, started: true, timedOut: false, cancelled: false, truncated: false };
      }
      return new Promise(resolveResult => execFile(executable, args, { env, windowsHide: true, timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024, signal: combined }, (error, stdout, stderr) => resolveResult({
        stdout: stripVTControlCharacters(stdout), stderr: stripVTControlCharacters(stderr), exitCode: error ? typeof error.code === "number" ? error.code : null : 0,
        started: !error || !["ENOENT", "EACCES", "UNKNOWN"].includes(String(error.code)), timedOut: deadline.aborted, cancelled: signal?.aborted === true, truncated: error?.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER",
      })));
    },
    run(args: string[], timeoutMs = 30_000, signal?: AbortSignal): Promise<string> {
      checkAvailable();
      const deadline = AbortSignal.timeout(timeoutMs), combined = signal ? AbortSignal.any([deadline, signal]) : deadline;
      if (fixture) return invokeFixture(args, combined);
      return new Promise((done, reject) => execFile(executable, args, { env, windowsHide: true, timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024, signal: combined }, (error, out, err) => error ? reject(new OfficeCommandError(stripVTControlCharacters(`${out}\n${err}`), {
        code: error.code, ...(typeof error.code === "number" ? { exitCode: error.code } : {}), timedOut: deadline.aborted, cancelled: signal?.aborted === true,
        stage: args[0] === "auth" ? "account_check" : "operation",
      })) : done(stripVTControlCharacters(out))));
    },
    login(data: (text: string) => void, signal: AbortSignal): Promise<void> {
      checkAvailable();
      const combined = AbortSignal.any([signal, AbortSignal.timeout(id === "tmeet" ? 310_000 : 120_000)]);
      const args = id === "tmeet" ? ["auth", "login", "--no-browser"] : ["auth", "login", "--env", "pro"];
      if (fixture) return invokeFixture(args, combined, data).then(() => {});
      return new Promise((done, reject) => {
        const child = spawn(executable, args, { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], signal: combined });
        child.stdout.setEncoding("utf8").on("data", data); child.stderr.setEncoding("utf8").on("data", data);
        child.once("error", reject); child.once("close", code => code === 0 ? done() : reject(new Error("Office login failed")));
      });
    },
  };
}
