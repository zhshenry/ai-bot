import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, unlinkSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { hostname } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { isCodeAIServer, type CodeAIStatus } from "../../shared/codeai.ts";
import { writeFileAtomic } from "../atomic.ts";
import { nativeSessionTitleFields } from "../native-session-mapping.ts";
import type { McpConfig } from "../host/mcp-config.ts";
import { SPAWNED_PROXIES } from "../proxy-paths.ts";
import { mcpServerServes } from "../mcp-registry.ts";
import { discoverDesktopApp } from "./discovery.ts";
import { codeAIModels } from "./codeai-models.ts";
import { CodeAIApi, CodeAIError, codeAIProfile, codeAISource, type CodeAISource } from "./codeai-api.ts";
import { startCodeAIWindow, verifyCodeAIPort, type CodeAIWindow } from "./codeai-window.ts";
import { CodeAIHistory, codeAIList, type CodeAIPage } from "./codeai-history.ts";

const bindingSchema = z.object({ revision: z.string().uuid(), host: z.string(), identity: z.string(), agentSdkVersion: z.string().optional(), origin: z.string(), installation: z.string(), profile: z.string() }).strict();
type Binding = z.infer<typeof bindingSchema>;
export class CodeAIOpenError extends Error {
  readonly problem: "window" | "notReady" | "unsupported" | "missing" | "unconfirmed";
  constructor(problem: CodeAIOpenError["problem"]) { super("CodeAI: " + problem); this.problem = problem; }
}
export class CodeAIConnection {
  private readonly deps: { supported: boolean; dataDir: string; server(): unknown; config: Pick<McpConfig, "add" | "replace" | "remove">; locate?: () => CodeAISource; api?: CodeAIApi; host?: string;
    verifyPort?: typeof verifyCodeAIPort; start?: typeof startCodeAIWindow };
  private readonly history: CodeAIHistory;
  private readonly file: string;
  private readonly api: CodeAIApi;
  private readonly host: string;
  private readonly lifetime = new AbortController();
  private generation = 0;
  private window?: CodeAIWindow;
  private starting = false;
  constructor(deps: CodeAIConnection["deps"]) {
    this.deps = deps; this.file = join(deps.dataDir, "codeai.json"); this.api = deps.api ?? new CodeAIApi();
    this.history = new CodeAIHistory(deps.dataDir);
    this.host = deps.host ?? createHash("sha256").update(`${process.platform}:${hostname()}`).digest("hex");
  }
  private binding(): Binding | undefined {
    try { return existsSync(this.file) ? bindingSchema.parse(JSON.parse(readFileSync(this.file, "utf8"))) : undefined; }
    catch { throw new CodeAIError("protocol"); }
  }
  revision(): string | undefined { try { return this.binding()?.revision; } catch { return; } }
  serves(botId: string): boolean {
    const server = this.deps.server();
    return !!server && typeof server === "object" && mcpServerServes(server as { bot?: string }, botId);
  }
  async connectDesktop(signal: AbortSignal, start = startCodeAIWindow) {
    if (this.window?.alive) return this.connect(signal, this.window);
    const generation = this.generation;
    try { return await this.linkWindow(signal, start); }
    catch (error) {
      if (!(error instanceof CodeAIError && error.problem === "running")) throw error;
      signal.throwIfAborted();
      if (generation !== this.generation) throw new CodeAIError("changed");
      return this.connect(signal, "running");
    }
  }
  async linkWindow(signal: AbortSignal, start = startCodeAIWindow) {
    if (!this.deps.supported || this.starting || this.window?.alive || this.deps.locate && start === startCodeAIWindow) throw new CodeAIError("conflict");
    const server = this.deps.server();
    if (server && !isCodeAIServer(server)) throw new CodeAIError("conflict");
    const generation = this.generation;
    const combined = AbortSignal.any([signal, this.lifetime.signal, AbortSignal.timeout(45000)]);
    this.starting = true;
    let bridge: CodeAIWindow | undefined;
    try {
      combined.throwIfAborted();
      bridge = await start(combined);
      const source = (this.deps.locate ?? codeAISource)();
      if (generation !== this.generation || server !== this.deps.server() || !bridge.alive || bridge.origin !== source.origin || bridge.installation !== source.installation) throw new CodeAIError("changed");
      const status = await this.connect(combined, bridge);
      const windowCapabilities = await bridge.probe(() => combined.throwIfAborted()).catch(() => undefined);
      combined.throwIfAborted();
      if (!status.connected || !bridge.alive || generation + 1 !== this.generation) throw new CodeAIError("changed");
      this.window = bridge;
      return { ...status, windowLinked: true, windowCapabilities };
    } finally {
      if (bridge !== this.window) bridge?.dispose();
      this.starting = false;
    }
  }
  async access(signal: AbortSignal, allowed: () => void, wake = false) {
    const combined = AbortSignal.any([signal, this.lifetime.signal]);
    const binding = await this.ready(combined, allowed, wake);
    const assert = () => { allowed(); this.assert(binding); };
    const verify = async (checkSignal = combined) => { assert(); await this.verify(binding, checkSignal); assert(); };
    assert();
    const source = createHash("sha256").update(JSON.stringify([binding.host, binding.installation, binding.profile])).digest("hex");
    return { revision: binding.revision, source, origin: binding.origin, signal: combined, assert, verify,
      windowAction: async (kind: "sync" | "open", id: string, project: string) => {
        const bridge = this.window;
        if (!bridge?.alive || bridge.origin !== binding.origin || bridge.installation !== binding.installation) {
          if (kind === "open") throw new CodeAIOpenError("window");
          return false;
        }
        const check = () => {
          combined.throwIfAborted(); assert();
          if (bridge !== this.window || !bridge.alive) throw new CodeAIError("changed");
        };
        check();
        if (kind === "open") {
          const lookup = async (path?: string) => (await this.api.sessions(binding.origin, combined, path)).filter(row => row.id === id);
          let rows = await lookup();
          if (!rows.length) { await verify(); rows = await lookup(project); }
          if (!rows.length) throw new CodeAIOpenError("missing");
          if (rows.length !== 1 || rows[0].projectPath !== project) throw new CodeAIError("changed");
          await verify();
          const capabilities = await bridge.probe(check).catch(() => undefined);
          check();
          if (!capabilities) throw new CodeAIOpenError("notReady");
          if (!capabilities.open) throw new CodeAIOpenError("unsupported");
          // CodeAI 1.6.8 can acknowledge IPC but skip a chat missing from both renderer history and its cached list.
          if (capabilities.sync) {
            await bridge.request({ kind: "sync", id, project }, check).catch(() => false);
            await verify();
          }
        }
        const result = await bridge.request({ kind, id, project }, check).catch(() => false);
        check();
        if (!result && kind === "open") throw new CodeAIOpenError("unconfirmed");
        return result;
      },
      models: async () => {
        assert();
        const catalog = await codeAIModels(this.api, binding.origin, combined);
        await verify();
        return catalog;
      },
      confirmCreated: async (id: string, project: string) => {
        // CodeAI can publish the session index after the native task has already closed.
        const deadline = AbortSignal.timeout(6000);
        const lookup = AbortSignal.any([combined, deadline]);
        try {
          // CodeAI 1.6.8 caches the global and project indexes separately.
          for (const [wait, scope] of [[0], [400, project], [1000], [2000]] as const) {
            if (wait) await delay(wait, undefined, { signal: lookup });
            await verify(lookup);
            const sessions = await this.api.sessions(binding.origin, lookup, scope).catch(error => {
              if (error instanceof z.ZodError) throw new CodeAIError("protocol");
              throw error;
            });
            const matches = sessions.filter(row => row.id === id);
            await verify(lookup);
            if (matches.length) return matches.length === 1 && matches[0].projectPath === project;
          }
        } catch (error) {
          combined.throwIfAborted();
          assert();
          if (deadline.aborted || error instanceof CodeAIError && (error.problem === "offline" || error.problem === "protocol")) return false;
          throw error;
        }
        return false;
      },
      rename: async (id: string, title: string, project: string) => {
        assert();
        await this.api.rename(binding.origin, id, title, project, combined);
        await verify();
        const matches = (await this.api.sessions(binding.origin, combined)).filter(row => row.id === id);
        await verify();
        return matches.length === 1 && matches[0].projectPath === project && matches[0].summary === title;
      },
    };
  }
  private assertSaved(binding: Binding): void {
    const server = this.deps.server() as { enabled?: boolean; args?: string[]; runsOn?: unknown } | undefined;
    if (!this.deps.supported || this.lifetime.signal.aborted || this.binding()?.revision !== binding.revision || binding.host !== this.host || !isCodeAIServer(server) || server?.enabled !== true || server.args?.[2] !== binding.revision || server.runsOn !== undefined) throw new CodeAIError("changed");
  }
  retainedRevision() {
    const saved = this.binding();
    if (!saved) throw new CodeAIError("changed");
    this.assertSaved(saved);
    if (!this.deps.locate) {
      const local = codeAIProfile();
      if (local.installation !== saved.installation || local.profile !== saved.profile) throw new CodeAIError("changed");
    }
    return saved.revision;
  }
  private assert(binding: Binding): void {
    this.assertSaved(binding);
    const source = (this.deps.locate ?? codeAISource)();
    if (source.origin !== binding.origin || source.installation !== binding.installation || source.profile !== binding.profile) throw new CodeAIError("changed");
  }
  private async verify(binding: Binding, signal: AbortSignal): Promise<void> {
    this.assert(binding);
    const current = await this.api.fingerprint(binding, signal);
    this.assert(binding);
    if (!current.matches(binding.identity, binding.agentSdkVersion)) {
      this.history.clear();
      throw new CodeAIError("changed");
    }
    if (current.identity !== binding.identity || current.agentSdkVersion !== binding.agentSdkVersion) {
      binding.identity = current.identity;
      binding.agentSdkVersion = current.agentSdkVersion;
      if (this.binding()?.origin === binding.origin) writeFileAtomic(this.file, JSON.stringify(binding, null, 2));
    }
  }
  private async restore(binding: Binding, signal: AbortSignal, allowed: () => void) {
    const check = () => { signal.throwIfAborted(); allowed(); this.assertSaved(binding); };
    check();
    const source = (this.deps.locate ?? codeAISource)();
    if (source.installation !== binding.installation || source.profile !== binding.profile) throw new CodeAIError("changed");
    if (source.origin === binding.origin) {
      await this.verify(binding, signal); check();
      return binding;
    }
    if (!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(source.origin)) throw new CodeAIError("changed");
    await (this.deps.verifyPort ?? verifyCodeAIPort)(source, signal);
    check();
    const updated = { ...binding, origin: source.origin };
    await this.verify(updated, signal);
    check();
    const current = this.binding();
    if (current?.origin === binding.origin) writeFileAtomic(this.file, JSON.stringify(updated, null, 2));
    else if (current?.origin !== updated.origin) throw new CodeAIError("changed");
    return updated;
  }
  private async ready(signal: AbortSignal, allowed: () => void, wake = false) {
    const binding = this.binding();
    if (!binding) throw new CodeAIError("changed");
    try { return await this.restore(binding, signal, allowed); }
    catch (error) {
      if (!(error instanceof CodeAIError && error.problem === "offline") || !wake) throw error;
      const start = this.deps.start ?? (!this.deps.locate && process.env.AI_BOT_DESKTOP_PARENT === "1" ? startCodeAIWindow : undefined);
      if (!start || this.starting || this.window?.alive || this.retainedRevision() !== binding.revision) throw error;
      const generation = this.generation;
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(45_000)]);
      const check = () => {
        deadline.throwIfAborted(); allowed(); this.assertSaved(binding);
        if (generation !== this.generation) throw new CodeAIError("changed");
      };
      check();
      this.starting = true;
      let bridge: CodeAIWindow | undefined;
      try {
        try { bridge = await start(deadline, binding.installation, check); }
        catch (failure) {
          if (!(failure instanceof CodeAIError && failure.problem === "running")) throw failure;
        }
        check();
        const restored = await this.restore(binding, deadline, check);
        check();
        if (bridge) {
          if (!bridge.alive || bridge.origin !== restored.origin || bridge.installation !== restored.installation) throw new CodeAIError("changed");
          this.window = bridge;
        }
        return restored;
      } finally {
        if (bridge !== this.window) bridge?.dispose();
        this.starting = false;
      }
    }
  }
  async status(): Promise<CodeAIStatus> {
    const status: CodeAIStatus = { supported: this.deps.supported, configured: false, connected: false };
    try {
      if (status.supported && !this.deps.locate) status.version = discoverDesktopApp("codeai-desktop").installations[0]?.version;
      const saved = this.binding(); if (!saved) return status;
      status.agentSdkVersion = saved.agentSdkVersion;
      status.configured = true;
      const binding = await this.restore(saved, this.lifetime.signal, () => {});
      status.agentSdkVersion = binding.agentSdkVersion;
      const bridge = this.window;
      if (!bridge?.alive || bridge.origin !== binding.origin || bridge.installation !== binding.installation) return { ...status, connected: true };
      const windowCapabilities = await bridge.probe(() => this.assert(binding)).catch(() => undefined);
      this.assert(binding);
      if (!bridge.alive || this.window !== bridge) return { ...status, connected: true };
      return { ...status, connected: true, windowLinked: true, windowCapabilities };
    }
    catch (error) {
      const problem = error instanceof CodeAIError ? error.problem : "protocol";
      if (status.configured && problem === "offline") {
        try { this.retainedRevision(); return { ...status, problem, standby: true }; }
        catch (failure) { return { ...status, problem: failure instanceof CodeAIError ? failure.problem : "protocol" }; }
      }
      return { ...status, problem };
    }
  }
  async connect(signal: AbortSignal, desktop?: CodeAIWindow | "running"): Promise<CodeAIStatus> {
    const bridge = desktop === "running" ? undefined : desktop;
    const generation = ++this.generation, combined = AbortSignal.any([signal, this.lifetime.signal]);
    if (!this.deps.supported) throw new CodeAIError("offline");
    const previous = this.binding(), server = this.deps.server();
    if (server && !isCodeAIServer(server)) throw new CodeAIError("conflict");
    const source = (this.deps.locate ?? codeAISource)(), { identity, agentSdkVersion, matches } = await this.api.fingerprint(source, combined);
    if (bridge && (bridge.origin !== source.origin || bridge.installation !== source.installation || !bridge.alive)) throw new CodeAIError("changed");
    combined.throwIfAborted();
    if (generation !== this.generation || this.binding()?.revision !== previous?.revision || this.deps.server() !== server || JSON.stringify((this.deps.locate ?? codeAISource)()) !== JSON.stringify(source)) throw new CodeAIError("changed");
    const descriptor = server as { args?: string[]; enabled?: boolean; runsOn?: unknown } | undefined;
    if (desktop && previous && matches(previous.identity, previous.agentSdkVersion) && previous.host === this.host &&
        previous.installation === source.installation && previous.profile === source.profile &&
        descriptor?.enabled === true && descriptor.runsOn === undefined && descriptor.args?.[2] === previous.revision) {
      writeFileAtomic(this.file, JSON.stringify({ ...previous, identity, agentSdkVersion, origin: source.origin }, null, 2));
      return this.status();
    }
    const binding: Binding = { ...source, identity, agentSdkVersion, host: this.host, revision: randomUUID() };
    mkdirSync(this.deps.dataDir, { recursive: true }); writeFileAtomic(this.file, JSON.stringify(binding, null, 2));
    try {
      const owner = (server as { bot?: string } | undefined)?.bot;
      const spec = { command: process.execPath, args: [SPAWNED_PROXIES.harnessMcp, "codeai", binding.revision], env: {}, enabled: true, ...(owner ? { bot: owner } : {}) };
      const result = server ? this.deps.config.replace("codeai", spec) : this.deps.config.add("codeai", spec);
      if (!("body" in result)) throw new CodeAIError("conflict");
    } catch (error) { if (previous) writeFileAtomic(this.file, JSON.stringify(previous, null, 2)); else unlinkSync(this.file); throw error; }
    this.history.clear();
    return this.status();
  }
  async disconnect(): Promise<CodeAIStatus> {
    this.window?.dispose(); this.window = undefined;
    this.generation++; const server = this.deps.server();
    if (server) { if (!isCodeAIServer(server) || !("body" in this.deps.config.remove("codeai"))) throw new CodeAIError("conflict"); }
    if (existsSync(this.file)) unlinkSync(this.file);
    this.history.clear();
    return this.status();
  }
  async read(args: CodeAIPage, signal: AbortSignal, allowed: () => void, botId?: string) {
    const combined = AbortSignal.any([signal, this.lifetime.signal]);
    const revision = this.revision();
    let binding: Binding;
    try { binding = await this.ready(combined, allowed); }
    catch (error) {
      combined.throwIfAborted(); allowed();
      if (botId && revision && error instanceof CodeAIError && error.problem === "offline" && revision === this.retainedRevision()) {
        const saved = this.history.read(revision, botId, args);
        if (saved) return saved;
      }
      throw error;
    }
    combined.throwIfAborted(); allowed(); this.assert(binding);
    const titleFields = botId && !args.sessionId ? nativeSessionTitleFields("codeai-desktop") : undefined;
    const sessions = await this.api.sessions(binding.origin, combined, undefined, titleFields); allowed(); this.assert(binding);
    let history: Awaited<ReturnType<CodeAIApi["messages"]>> | undefined;
    if (args.sessionId) {
      const found = sessions.filter(session => session.id === args.sessionId && session.projectPath === args.projectPath);
      if (found.length !== 1) throw new CodeAIError("changed");
      history = await this.api.messages(binding.origin, found[0], args.offset, args.limit, combined);
    }
    await this.verify(binding, combined); combined.throwIfAborted(); allowed();
    if (botId) this.history.remember(binding.revision, botId, sessions, args, history);
    return history ? { sessionId: args.sessionId, projectPath: args.projectPath, ...history } : codeAIList(sessions, args);
  }
  close(): void { this.generation++; this.lifetime.abort(); this.window?.dispose(); this.window = undefined; }
}
