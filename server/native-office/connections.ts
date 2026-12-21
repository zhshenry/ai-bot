import { TencentMeeting } from "./tmeet-connection.ts";
import { officeAvailable, officeToolAllowed } from "./enterprise.ts";
import { onConnectorChange } from "../connector-packages/runtime.ts";
import { isWelinkSend } from "../../shared/welink-send.ts";
import { WelinkSends, sendResult } from "./welink-send.ts";
import { WelinkCardPages } from "./welink-card-pages.ts";
import { WelinkBodies, accountKey, segment } from "./welink-bodies.ts";
import { WelinkMessages, WelinkMessageReadError, isWelinkMessageRead } from "./welink-messages.ts";
import { callWelink, checkWelinkAccount } from "./tools.ts";
import { officeFailure } from "./errors.ts";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import type { NativeOfficeApp, NativeOfficeStatus, WelinkMailAvailability } from "../../shared/native-office.ts";
import { nativeOfficeApp } from "../../shared/native-office.ts";
import { parseStoredMcpServer } from "../mcp-registry.ts";
import type { McpConfig } from "../host/mcp-config.ts";
import { SPAWNED_PROXIES } from "../proxy-paths.ts";
import { monitorDesktop } from "./weclaw-monitor.ts";
import { weclawIdentity } from "./meeting-content.ts";
import { officeExecutable, officeFixture, officeRoots, officeRunner } from "./cli.ts";
import { WelinkCli } from "../../shared/welink-cli.mjs";
import { cliVersion, CompanyCliInstaller } from "../../shared/welink-cli-install.mjs";
import { readWelinkAuth, registerWelinkToolHost, WelinkAuth, type WelinkBinding } from "./welink-auth.ts";
import { welinkMailTool, WELINK_MAIL_WRITES, type WelinkMailOwner } from "../../shared/welink-mail.ts";
import { WelinkMail, welinkMailFailure } from "./welink-mail.ts";
import { WelinkMailError } from "./welink-mail-data.ts";
import { mailCapabilities, welinkMailSource, type WelinkMailSource } from "./welink-mail-capabilities.ts";

export class NativeOfficeConnections {
  readonly tmeet: TencentMeeting;
  private login?: { id: string; state: "waiting" | "confirmed" | "failed"; qr?: string; abort: AbortController };
  private busy = new Set<NativeOfficeApp>();
  private maintained?: { binding: WelinkBinding; auth: WelinkAuth };
  private timer?: ReturnType<typeof setInterval>;
  private release?: () => void;
  private closed = false;
  private watcher?: { key: string; abort: AbortController };
  private watchDesktop() {
    const saved = this.saved("weclaw") as { enabled?: boolean; args?: string[]; env?: Record<string, string> } | undefined;
    const executable = saved?.args?.[2], account = saved?.args?.[3], root = this.deps.dataDir;
    const key = JSON.stringify([executable, account]);
    const active = !this.closed && officeToolAllowed("weclaw", "WECLAW_SESSION_LIST") && process.platform === "win32" && this.deps.supported && root && !officeFixture() && saved?.enabled && saved.env?.WECLAW_BOUND_ENV === "pro";
    if (this.watcher && (!active || this.watcher.key !== key)) { this.watcher.abort.abort(); this.watcher = undefined; }
    if (active && root && executable && account && !this.watcher) {
      const abort = new AbortController();
      this.watcher = { key, abort };
      void monitorDesktop(root, executable, account, abort.signal);
    }
  }
  private sends?: WelinkSends;
  private mail?: WelinkMail;
  private bodies?: WelinkBodies;
  private readonly pages = new WelinkCardPages();
  private readers = new WeakMap<WelinkMailOwner, WelinkMessages>();
  private readonly cli: WelinkCli;
  private readonly cliInstaller?: CompanyCliInstaller;
  private readonly deps: { supported: boolean; servers(): Record<string, unknown>; config: Pick<McpConfig, "add" | "remove"> & Partial<Pick<McpConfig, "replace">>; dataDir?: string; mailAllowed?: (owner: WelinkMailOwner, tool: string, args: unknown) => boolean; mailSource?: (binding: WelinkBinding) => WelinkMailSource };
  constructor(deps: NativeOfficeConnections["deps"]) {
    this.deps = deps;
    this.tmeet = new TencentMeeting(deps);
    if (deps.dataDir && deps.supported) this.bodies = new WelinkBodies(deps.dataDir);
    this.cli = new WelinkCli(deps.dataDir ? join(deps.dataDir, "native-office") : undefined, [...(deps.dataDir ? [join(deps.dataDir, "tools")] : []), ...officeRoots()]);
    if (deps.dataDir && !officeFixture()) this.cliInstaller = new CompanyCliInstaller("welink", join(deps.dataDir, "tools", "welink"),
      async file => cliVersion(await officeRunner("welink", file).run(["--version"], 15000)));
  }
  private saved(id: NativeOfficeApp) {
    const server = this.deps.servers()[id] as { command?: string; args?: string[]; enabled?: boolean } | undefined;
    return server && nativeOfficeApp(server) === id ? server : undefined;
  }
  private binding(): WelinkBinding | undefined {
    if (!officeAvailable("welink")) return;
    const saved = this.saved("welink");
    return saved?.enabled === true && saved.args?.[2] && saved.args[3] ? { executable: saved.args[2], account: saved.args[3] } : undefined;
  }
  private session() {
    const binding = this.binding();
    if (this.maintained && (!binding || this.maintained.binding.executable !== binding.executable || this.maintained.binding.account !== binding.account)) { this.maintained.auth.close(); this.maintained = undefined; this.readers = new WeakMap(); this.pages.clear(); }
    if (!binding || this.closed || !this.deps.supported) return;
    if (!this.maintained) this.maintained = { binding, auth: new WelinkAuth(officeRunner("welink", binding.executable), binding.account, () => {
      const current = this.binding();
      return !this.closed && this.login?.state !== "waiting" && current?.executable === binding.executable && current.account === binding.account;
    }) };
    return this.maintained;
  }
  private sendContext(binding: WelinkBinding, owner: WelinkMailOwner) {
    const session = this.session();
    return { binding, runner: officeRunner("welink", binding.executable), auth: session?.auth,
      allowed: (name: string, args: unknown) => Boolean(officeToolAllowed("welink", name, args) && session && session.binding.executable === binding.executable &&
        session.binding.account === binding.account && this.session() === session && this.login?.state !== "waiting" && this.deps.mailAllowed?.(owner, name, args)) };
  }
  async sendReceipt(owner: WelinkMailOwner, requestId: string, input: unknown, check: boolean, signal: AbortSignal) {
    const binding = this.binding();
    if (!binding || !this.deps.dataDir || !this.deps.supported || this.closed) return;
    this.sends ??= new WelinkSends(this.deps.dataDir);
    return this.sends.receipt(this.sendContext(binding, owner), owner, requestId, input, check, signal);
  }
  private mailbox() {
    return this.mail ??= new WelinkMail({ dataDir: this.deps.dataDir!, source: this.deps.mailSource, bodies: this.bodies });
  }
  private async messages(session: { binding: WelinkBinding; auth: WelinkAuth }, owner: WelinkMailOwner, args: unknown, signal: AbortSignal) {
    const { binding, auth } = session;
    const active = (params: unknown) => this.session() === session && this.login?.state !== "waiting" && this.deps.mailAllowed?.(owner, "WELINK_READ", params);
    try {
      if (!active(args)) throw new Error("Office command is not permitted");
      let reader = this.readers.get(owner);
      if (!reader) {
        const runner = officeRunner("welink", binding.executable);
        reader = new WelinkMessages({
          account: binding.account, accountKey: accountKey(binding),
          check: sig => { if (!active(args)) throw new Error("WeLink connection changed"); return checkWelinkAccount(runner, binding.account, sig, auth); },
          read: async (command, sig) => {
            if (!active(command)) throw new Error("WeLink connection changed");
            return callWelink(runner, binding.account, "WELINK_READ", command, sig, auth);
          },
          save: (text, capturedAt) => this.bodies?.put(binding, owner, { kind: "im", text, capturedAt }),
          contacts: async (accounts, sig) => {
            const params = { service: "contact", subcommand: "detail", args: accounts };
            if (!active(params)) return "[]";
            const result = await callWelink(runner, binding.account, "WELINK_READ", params, sig, auth);
            return active(params) && "output" in result && !result.partial ? result.output ?? "[]" : "[]";
          },
        });
        this.readers.set(owner, reader);
      }
      const answer = await reader.call(args, signal);
      if (!active(args)) throw new Error("Office command is not permitted");
      this.pages.remember(owner, reader, args, answer);
      return { content: [{ type: "text", text: JSON.stringify(answer) }] };
    } catch (error) {
      signal.throwIfAborted();
      const failure = error instanceof WelinkMessageReadError ? { code: error.code, message: error.message, stage: "reading", retryable: false, coverage: { complete: false, reason: error.code }, instruction: error.message } : officeFailure(error, "WELINK_READ");
      return { isError: true, content: [{ type: "text", text: JSON.stringify({ error: failure }) }] };
    }
  }
  async readEarlier(owner: WelinkMailOwner, query: string, cursor: string, original: boolean, signal: AbortSignal) {
    const session = this.session();
    if (!session) return;
    if (/^wm_[a-f0-9]{32}$/.test(query)) {
      const allowed = () => this.session() === session && this.login?.state !== "waiting" &&
        this.deps.mailAllowed?.(owner, "WELINK_MAIL_LIST_MESSAGES", { cursor });
      return this.mailbox().cardPage(session.binding, owner, query, cursor, original, signal, async () => {
        signal.throwIfAborted();
        if (!allowed()) throw new WelinkMailError("permission_denied");
        await session.auth.ready(signal);
        if (!allowed()) throw new WelinkMailError("permission_denied");
      });
    }
    return this.pages.read(owner, query, cursor, original, signal, args => this.session() === session && this.login?.state !== "waiting" &&
      this.deps.mailAllowed?.(owner, "WELINK_READ", args) === true);
  }
  async readBody(owner: WelinkMailOwner, key: string, offset: number, signal: AbortSignal, pageQuery?: string) {
    const session = this.session();
    if (!session || !this.bodies) return;
    const { binding, auth } = session;
    const body = this.bodies.get(binding, owner, key);
    if (!body || pageQuery !== undefined && (body.kind === "mail" ? body.queryId !== pageQuery : !this.pages.hasBody(owner, pageQuery, key))) return;
    const allowed = () => this.session() === session && this.login?.state !== "waiting" && (body.kind === "mail"
      ? this.deps.mailAllowed?.(owner, "WELINK_MAIL_GET_MESSAGE", {})
      : this.deps.mailAllowed?.(owner, "WELINK_READ", { service: "im", subcommand: "query-history-message" }));
    const check = async () => {
      signal.throwIfAborted();
      if (!allowed()) throw new Error("WeLink card unavailable");
      await auth.ready(signal);
      if (!allowed()) throw new Error("WeLink card unavailable");
    };
    let text: string;
    if (body.kind === "im") { await check(); text = body.text; }
    else {
      if (body.text === undefined && offset !== 0) return;
      const content = await this.mailbox().cardText(binding, body.locator, signal, check, body.text);
      text = content.text;
      body.details ??= content.details;
      if (body.text === undefined && allowed()) this.bodies.put(binding, owner, { ...body, text }, key);
    }
    if (!allowed() || !this.bodies.get(binding, owner, key)) return;
    const result = segment(text, offset, body.capturedAt);
    return result && offset === 0 && body.kind === "mail" && body.details ? { ...result, details: body.details } : result;
  }
  start() {
    if (this.timer || !this.deps.supported || this.closed) return;
    const releaseWelink = onConnectorChange("welink", () => {
      this.cancel();
      this.maintained?.auth.close();
      this.maintained = undefined;
      this.readers = new WeakMap();
      this.pages.clear();
      this.mail?.close();
    });
    const releaseDesktop = onConnectorChange("weclaw", () => {
      this.watcher?.abort.abort();
      this.watcher = undefined;
      this.watchDesktop();
    });
    const releaseHost = registerWelinkToolHost(async (binding, tool, signal, invoke, call) => {
      if (!officeToolAllowed("welink", tool, call?.arguments)) throw new Error("WeLink connector permission denied");
      if (isWelinkSend(tool, call?.arguments) && (this.deps.dataDir || call?.owner)) {
        if (!this.deps.dataDir || !call?.owner || !call.requestId?.startsWith("wim-")) return sendResult("not_started");
        try {
          this.sends ??= new WelinkSends(this.deps.dataDir);
          return await this.sends.submit(this.sendContext(binding, call.owner), call.owner, call.requestId, call.arguments, signal);
        } catch { return sendResult("unknown"); }
      }
      const mailTool = welinkMailTool(tool, call?.arguments);
      if (mailTool) {
        try {
          if (!this.deps.dataDir || !call?.owner || !this.deps.mailAllowed) throw new WelinkMailError("host_required");
          const assert = async () => {
            const session = this.session();
            if (!session || session.binding.executable !== binding.executable || session.binding.account !== binding.account) throw new WelinkMailError("source_changed");
            if (!officeToolAllowed("welink", tool, call.arguments) || !this.deps.mailAllowed!(call.owner!, tool, call.arguments)) throw new WelinkMailError("permission_denied");
            await session.auth.ready(signal);
            if (this.session() !== session || this.login?.state === "waiting") throw new WelinkMailError("source_changed");
          };
          await assert();
          const value = await this.mailbox().call(binding, tool, call.arguments, call.owner, signal, assert, () => this.session()?.auth.recoveries ?? 0);
          return { content: [{ type: "text", text: JSON.stringify(value) }] };
        } catch (error) { return welinkMailFailure(error, WELINK_MAIL_WRITES.includes(mailTool)); }
      }
      const session = this.session();
      if (!session || session.binding.executable !== binding.executable || session.binding.account !== binding.account) throw new Error("The WeLink connection changed. Reopen the application before continuing.");
      await session.auth.ready(signal);
      if (!officeToolAllowed("welink", tool, call?.arguments) || this.session() !== session || this.login?.state === "waiting") throw new Error("The WeLink connection changed before the operation.");
      const owner = call?.owner;
      const run = owner && this.bodies && this.deps.mailAllowed && isWelinkMessageRead(tool, call?.arguments)
        ? () => this.messages(session, owner, call?.arguments, signal) : invoke;
      const revision = session.auth.recoveries, result = await run();
      if (tool !== "WELINK_READ" || !result || typeof result !== "object" || !("isError" in result) || result.isError !== true) return result;
      const health = await session.auth.check(true, signal);
      if (health.state !== "ready" || session.auth.recoveries <= revision) return result;
      signal.throwIfAborted();
      if (this.session() !== session) throw new Error("The WeLink connection changed before retrying the read.");
      return run();
    });
    this.release = () => { releaseHost(); releaseWelink(); releaseDesktop(); };
    const tick = () => { this.pages.prune(); this.bodies?.prune(); this.watchDesktop(); void this.check("welink", true).catch(() => { }); };
    tick(); this.timer = setInterval(tick, 60_000); this.timer.unref();
  }
  close() { this.closed = true; this.tmeet.cancel(); this.pages.clear(); this.watcher?.abort.abort(); clearInterval(this.timer); this.release?.(); this.maintained?.auth.close(); this.mail?.close(); this.bodies?.close(); this.sends?.close(); this.cancel(); }
  async check(id: NativeOfficeApp, force = false) {
    if (id === "tmeet") { this.tmeet.check(); return this.tmeet.status(); }
    await this.discoverCli(id, force);
    const session = id === "welink" ? this.session() : undefined;
    if (session && this.login?.state !== "waiting") await session.auth.check(force);
    if (session?.auth.snapshot().state === "ready" && this.login?.state === "failed") this.login = undefined;
    return this.status(id);
  }
  authorize() {
    const binding = this.binding();
    if (!binding || !this.deps.supported || this.closed || this.busy.has("welink")) throw new Error("No saved WeLink connection is available for authorization.");
    this.maintained?.auth.invalidate(); this.startLogin(binding.executable, binding.account);
    return this.status("welink");
  }
  status(id: NativeOfficeApp): NativeOfficeStatus {
    if (id === "tmeet") return this.tmeet.status();
    const saved = this.saved(id), executable = this.deps.supported ? id === "welink" && !officeFixture() ? this.cli.resolve() || "" : officeExecutable(id) : "";
    const configured = saved?.enabled === true, auth = id === "welink" && configured ? this.session()?.auth.snapshot() : undefined;
    return { id, supported: this.deps.supported, available: Boolean(executable), executable: saved?.args?.[2] || executable, ...(id === "welink" && this.deps.supported ? { cliPath: executable || undefined, cliSelectedPath: this.cli.selectedPath, cliInstall: this.cliInstaller?.snapshot(), managed: (saved?.args?.[2] || executable) === this.cliInstaller?.file } : {}), configured, connected: configured && officeAvailable(id) && (id !== "welink" || auth?.state === "ready"), ...(auth ? { auth } : {}),
      ...(saved?.args?.[3] ? { account: saved.args[3] } : {}), ...(id === "welink" && this.login ? { login: { id: this.login.id, state: this.login.state, ...(this.login.qr ? { qr: this.login.qr } : {}) } } : {}) };
  }
  mailAvailability(): WelinkMailAvailability {
    const binding = this.binding();
    if (this.closed || !this.deps.supported || !binding) return { mailbox: null, send: false };
    const source = this.deps.mailSource?.(binding) ?? welinkMailSource(binding, this.deps.dataDir);
    const capability = mailCapabilities(source);
    return { account: binding.account, mailbox: capability.mailbox, send: officeToolAllowed("welink", "WELINK_MAIL_SEND_MESSAGE") && source.account === binding.account && this.status("welink").connected && capability.send };
  }
  cancel(id?: string) { if (id && id !== this.login?.id) return; this.login?.abort.abort(); this.login = undefined; }
  async discoverCli(id: NativeOfficeApp, force = false) {
    if (id === "welink" && officeAvailable(id) && this.deps.supported && !this.saved("welink") && !officeFixture()) await this.cli.refresh(force);
  }
  installCli(expected?: string) {
    if (!officeAvailable("welink")) throw new Error("WeLink connector disabled");
    const installer = this.cliInstaller, saved = this.saved("welink"), bound = this.binding();
    const from = bound?.executable ?? this.cli.resolve();
    if (!this.deps.supported || this.closed || !installer || this.busy.has("welink") || this.login?.state === "waiting" ||
      (expected ? !from || (saved && !bound) : saved || from)) throw new Error("WeLink component installation is unavailable");
    this.busy.add("welink");
    void installer.install({ from, expected, activate: async path => {
      if (bound) {
        const health = await readWelinkAuth(officeRunner("welink", path));
        if (health.state !== "ready" || health.account !== bound.account) throw new Error("Account changed");
      }
      if (this.closed || !officeAvailable("welink") || this.saved("welink") !== saved) throw new Error("Connection changed");
      if (bound && saved?.args && bound.executable !== path) {
        const args = [...saved.args]; args[2] = path;
        const parsed = parseStoredMcpServer("welink", { ...saved, args });
        if (!parsed.ok || !this.deps.config.replace) throw new Error("Cannot switch executable");
        const result = this.deps.config.replace("welink", parsed.server);
        if (!("body" in result)) throw new Error("Connection changed");
      } else if (!bound && this.cli.selectedPath) this.cli.select();
    } }).then(async result => {
      if (bound && result.phase === "done") {
        this.maintained?.auth.invalidate();
        await this.check("welink", true);
      }
    }).catch(() => {}).finally(() => this.busy.delete("welink"));
    return this.status("welink");
  }
  async inspectCli(online: boolean) {
    if (!officeAvailable("welink")) throw new Error("WeLink connector disabled");
    const installer = this.cliInstaller;
    if (!this.deps.supported || this.closed || !installer || this.busy.has("welink") || this.login?.state === "waiting") throw new Error("Component unavailable");
    this.busy.add("welink");
    try {
      if (!online) await this.discoverCli("welink", true);
      const path = this.binding()?.executable ?? this.cli.resolve();
      if (path) await installer.inspect(path, online);
      return this.status("welink");
    } finally { this.busy.delete("welink"); }
  }
  async selectCli(path?: string) {
    if (!officeAvailable("welink")) throw new Error("WeLink connector disabled");
    if (!this.deps.supported || this.closed || this.busy.has("welink") || this.saved("welink") || this.login?.state === "waiting") throw new Error("Disconnect WeLink before choosing its component");
    this.cli.select(path);
    if (!path && !officeFixture()) await this.cli.refresh(true);
    return this.status("welink");
  }
  async disconnect(id: NativeOfficeApp) {
    if (id === "tmeet") return this.tmeet.disconnect();
    if (this.busy.has(id)) throw new Error("Office connection is busy");
    if (id === "welink") this.cancel();
    if (!this.saved(id)) return;
    const result = await this.deps.config.remove(id); if (!("body" in result)) throw new Error(result.error);
    if (id === "welink") { this.session(); this.bodies?.clear(); } else this.watchDesktop();
  }
  async connect(id: NativeOfficeApp, specified?: string, signal?: AbortSignal, allowLogin = true): Promise<NativeOfficeStatus> {
    if (!this.deps.supported) throw new Error("Office connections require a personal Windows host");
    if (id === "tmeet") { this.tmeet.connect(); return this.tmeet.status(); }
    if (!officeAvailable(id)) throw new Error("Office connector disabled");
    if (this.busy.has(id)) throw new Error("Office connection is busy");
    if (this.deps.servers()[id]) throw new Error("Disconnect or rename the existing server first");
    if (id === "welink" && !specified && !officeFixture()) await this.cli.refresh();
    if (this.busy.has(id) || this.deps.servers()[id]) throw new Error("Office connection changed during discovery");
    const executable = id === "welink" && !specified && !officeFixture() ? this.cli.resolve() || "" : officeExecutable(id, specified);
    if (!executable) return { ...this.status(id), problem: "missing" };
    if (id === "welink" && specified && !officeFixture()) this.cli.select(executable);
    const runner = officeRunner(id, executable); this.busy.add(id);
    let pendingAuth: WelinkAuth | undefined, verifying = true;
    try {
      let account = "", environment: string | undefined;
      if (id === "welink") {
        let health;
        try { health = await readWelinkAuth(runner, signal); }
        catch { signal?.throwIfAborted(); return { ...this.status(id), available: true, executable, problem: "unavailable" }; }
        account = health.account || "";
        if (account && ["ready", "refreshable"].includes(health.state)) {
          if (!/^[a-z0-9._-]{1,128}$/i.test(account)) throw new Error("Invalid office account");
          pendingAuth = new WelinkAuth(runner, account, () => {
            const current = this.binding();
            return !this.closed && this.login?.state !== "waiting" && (verifying ? !this.deps.servers().welink : current?.executable === executable && current.account === account);
          });
          health = await pendingAuth.check(true, signal);
        }
        if (health.state !== "ready") {
          if (health.state === "needs-login" && allowLogin) this.startLogin(executable);
          return { ...this.status(id), available: true, executable, auth: { state: health.state === "refreshable" ? "unavailable" : health.state, checkedAt: Date.now() }, problem: health.state === "needs-login" ? "needs-login" : health.state === "account-changed" ? "account-changed" : "unavailable" };
        }
      } else {
        try { const identity = weclawIdentity(await runner.run(["whoami"], 5000, signal)); account = identity.account; environment = identity.env; } catch { signal?.throwIfAborted(); }
      }
      if (signal?.aborted || !officeAvailable(id)) throw new Error("Connection cancelled");
      if (!account) {
        return { ...this.status(id), available: true, executable, problem: "needs-login" };
      }
      if (!/^[a-z0-9._-]{1,128}$/i.test(account)) throw new Error("Invalid office account");
      if (environment && !/^[a-z0-9._-]{1,32}$/i.test(environment)) throw new Error("Invalid office environment");
      const server = { command: process.execPath, args: [SPAWNED_PROXIES.nativeOffice, id, executable, account.toLowerCase(), ...(officeFixture() ? [officeFixture()!] : [])], env: environment ? { WECLAW_BOUND_ENV: environment } : {}, enabled: true };
      const parsed = parseStoredMcpServer(id, server); if (!parsed.ok) throw new Error("Invalid office MCP configuration");
      const result = await this.deps.config.add(id, parsed.server);
      if (!("body" in result)) throw new Error(result.error);
      if (pendingAuth) { verifying = false; this.maintained?.auth.close(); this.maintained = { binding: { executable, account }, auth: pendingAuth }; pendingAuth = undefined; }
      if (id === "welink") await this.check(id, true); else this.watchDesktop();
      return this.status(id);
    } finally { verifying = false; pendingAuth?.close(); this.busy.delete(id); }
  }
  private startLogin(executable: string, expectedAccount?: string) {
    this.cancel(); const login = this.login = { id: randomUUID(), state: "waiting" as "waiting" | "confirmed" | "failed", abort: new AbortController(), qr: undefined as string | undefined };
    let output = "";
    void officeRunner("welink", executable).login(chunk => {
      output = (output + stripVTControlCharacters(chunk)).slice(-16_000);
      const qr = output.match(/\+-{4,}\+\s*\r?\n[\s\S]*?\r?\n\+-{4,}\+/)?.[0];
      if (qr && qr.length <= 12_000) login.qr = qr;
    }, login.abort.signal).then(async () => {
      if (login.abort.signal.aborted) return;
      login.state = "confirmed"; login.qr = undefined;
      const binding = this.binding();
      if (expectedAccount && (binding?.executable !== executable || binding.account !== expectedAccount)) throw new Error("The saved WeLink connection changed during authorization.");
      const connected = expectedAccount ? await this.check("welink", true) : await this.connect("welink", executable, login.abort.signal, false);
      if (!connected.connected) throw new Error("WeLink authorization incomplete");
      login.state = "confirmed"; login.qr = undefined;
    }).catch(() => { if (!login.abort.signal.aborted) { login.state = "failed"; login.qr = undefined; } });
  }
}
