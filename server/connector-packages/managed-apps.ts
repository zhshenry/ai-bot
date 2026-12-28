import { AppManagement } from "./app-management.ts";
import { appApproval, AppInvalidated, type ApprovalPort } from "./app-approval.ts";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import type { DependencyCheckResult } from "../../shared/app-capabilities.ts";
import { writeFileAtomic } from "../atomic.ts";
import { AppHost, type AppBot, type AppHostOptions } from "./app-host.ts";
import { packageCapabilities } from "./app-catalog.ts";
import {
  buildManagedAppsOverview,
  loadCapabilityExecutionBundle,
  loadManagedSkillBundle,
  planFailureFallback,
  renderManagedAppsPromptOverview,
  selectConnectorForCapability,
  type CapabilityRouteRequest,
  type CapabilityRouteResult,
  type FailureFallbackDecision,
  type FailureFallbackRequest,
  type LoadedCapabilityBundle,
  type LoadSkillRequest,
  type ManagedAppsOverview,
  type RecordedFallbackOrigin,
  type SessionBinding,
} from "./app-router.ts";
import { connectorDirectory, publicSource, enterpriseSource } from "./host.ts";
import { runWeb, webInput, type WebContext } from "./web.ts";
import { inspectAppMcpToolSchemas, runAppMcp } from "./app-mcp.ts";

const sessionBindingSchema = z.strictObject({
  connectorId: z.string().min(1),
  instanceId: z.string().min(1),
  accountIdentity: z.string(),
  sessionId: z.string().optional(),
});

const call = z.strictObject({
  action: z.enum(["overview", "load", "load-skill", "fallback"]).optional(),
  key: z.string().optional(),
  tool: z.string().optional(),
  input: z.record(z.string(), z.unknown()).optional(),
  selectionId: z.string().optional(),
  source: z.enum(["public", "enterprise"]).optional(),
  appId: z.string().optional(),
  capabilityId: z.string().optional(),
  skillId: z.string().optional(),
  explicitConnectorId: z.string().optional(),
  explicitType: z.enum(["cli", "desktop", "api", "mcp", "web", "local"]).optional(),
  sessionBinding: sessionBindingSchema.optional(),
  preferredConnectorId: z.string().optional(),
  failedConnectorId: z.string().optional(),
  failedAccountIdentity: z.string().optional(),
  failureKind: z.enum(["error", "timeout", "uncertain"]).optional(),
  errorMessage: z.string().optional(),
});
interface Turn {
  bot: AppBot;
  /** Trusted host conversation thread identifier when invoked from server/index.ts. */
  threadId?: string;
  /** Trusted host turn generation identifier isolating selections within one turn. */
  turnId?: string;
  valid(): boolean;
  signal: AbortSignal;
  browser(profileKey?: string): Promise<Pick<WebContext, "browser" | "target">>;
  takeover(): void;
  approval?: ApprovalPort;
  fileRoots?: readonly string[];
  notify?(key: string): void;
}

const persistedSessionBindingsSchema = z.strictObject({
  version: z.literal(1),
  bindings: z.record(z.string(), sessionBindingSchema),
});

interface LegacyDiscoveryWatermark {
  instanceId: string;
  accountIdentity: string;
  grantInstance: string;
  connectionEpoch: number;
  packageSha256: string;
  seq: number;
}

interface RecordedExecutionSelection {
  selectionId: string;
  seq: number;
  botId: string;
  threadId?: string;
  source: "public" | "enterprise";
  appId: string;
  connectorId: string;
  key: string;
  instanceId: string;
  accountIdentity: string;
  grantInstance: string;
  connectionEpoch: number;
  packageSha256: string;
  capabilityId: string;
  operation: "read" | "write" | "outbound" | "transaction";
  confirmation: "inherit" | "required" | "always";
  resourceScope: string;
  parameterScope: string;
  sessionId?: string;
  allowedTools: Set<string>;
  allowedWebActions: Set<string>;
  failed?: boolean;
}

export class ManagedApps extends AppManagement {
  private selectionsById = new Map<string, RecordedExecutionSelection>();
  private turnObjectSelections = new WeakMap<object, Map<string, RecordedExecutionSelection>>();
  private trustedTurnSelections = new Map<string, Map<string, RecordedExecutionSelection>>();
  private latestStep2SeqByScopeKey = new Map<string, number>();
  private legacyDiscoveryByScopeKey = new Map<string, LegacyDiscoveryWatermark>();
  private sessionRegistry = new Map<string, SessionBinding>();
  private readonly sessionRegistryPath: string;
  private readonly webWriteDir: string;
  private readonly sessionRegistryBackupPath: string;
  private readonly sessionRegistryCorruptPath: string;
  private sessionRegistryDegraded = false;
  private sessionRegistryDirty = false;
  private failedFallbackOrigins = new Map<string, RecordedFallbackOrigin | "ambiguous">();
  private loadedFallbackOrigins = new Map<string, RecordedFallbackOrigin>();
  private eventSeq = 0;

  constructor(dataDir: string, version: string, bots: () => AppBot[], options?: AppHostOptions) {
    super(dataDir, bots);
    this.webWriteDir = dataDir;
    this.sessionRegistryPath = join(dataDir, "managed-app-sessions.json");
    this.sessionRegistryBackupPath = join(dataDir, "managed-app-sessions.json.bak");
    this.sessionRegistryCorruptPath = join(dataDir, "managed-app-sessions.json.corrupt");
    this.loadSessionRegistry();
    for (const get of [publicSource, enterpriseSource]) {
      try {
        const source = get(version);
        if (source) {
          const host = new AppHost(connectorDirectory(dataDir, source.keyId), source, options);
          host.onChange = () => this.approvals.recheck();
          this.hosts.push(host);
        }
      } catch { console.warn("Application catalog disabled for this source."); }
    }
  }

  private readSessionRegistryFile(filePath: string): Record<string, SessionBinding> | undefined {
    if (!existsSync(filePath)) return undefined;
    try {
      return persistedSessionBindingsSchema.parse(JSON.parse(readFileSync(filePath, "utf8"))).bindings;
    } catch {
      return undefined;
    }
  }

  private sessionRegistriesEqual(
    a: Record<string, SessionBinding>,
    b: Record<string, SessionBinding> | undefined,
  ): boolean {
    if (!b) return false;
    const keysA = Object.keys(a);
    if (keysA.length !== Object.keys(b).length) return false;
    return keysA.every(k => {
      const left = a[k]!;
      const right = b[k];
      return Boolean(right
        && left.connectorId === right.connectorId
        && left.instanceId === right.instanceId
        && left.accountIdentity === right.accountIdentity
        && (left.sessionId ?? "") === (right.sessionId ?? ""));
    });
  }

  private loadSessionRegistry(): void {
    const primaryExists = existsSync(this.sessionRegistryPath);
    const backupExists = existsSync(this.sessionRegistryBackupPath);
    if (!primaryExists && !backupExists) return;
    const primary = this.readSessionRegistryFile(this.sessionRegistryPath);
    if (primary) {
      for (const [k, v] of Object.entries(primary)) this.sessionRegistry.set(k, v);
      const backup = this.readSessionRegistryFile(this.sessionRegistryBackupPath);
      if (!this.sessionRegistriesEqual(primary, backup)) {
        try { this.persistSessionRegistry(this.sessionRegistry); }
        catch { this.sessionRegistryDirty = true; }
      }
      return;
    }
    if (primaryExists) {
      try {
        mkdirSync(dirname(this.sessionRegistryCorruptPath), { recursive: true });
        writeFileAtomic(this.sessionRegistryCorruptPath, readFileSync(this.sessionRegistryPath), { mode: 0o600 });
      } catch {
        // Keep primary untouched on disk if backup copy fails.
      }
    }
    const backup = this.readSessionRegistryFile(this.sessionRegistryBackupPath);
    if (backup) {
      for (const [k, v] of Object.entries(backup)) this.sessionRegistry.set(k, v);
      try { this.persistSessionRegistry(this.sessionRegistry); }
      catch { this.sessionRegistryDirty = true; }
      return;
    }
    this.sessionRegistryDegraded = true;
  }

  private persistSessionRegistry(bindings: ReadonlyMap<string, SessionBinding>): void {
    if (this.sessionRegistryDegraded) {
      throw Error("Session binding registry is damaged and cannot persist new bindings");
    }
    this.sessionRegistryDirty = true;
    mkdirSync(dirname(this.sessionRegistryPath), { recursive: true });
    const payload = JSON.stringify({ version: 1, bindings: Object.fromEntries(bindings.entries()) });
    writeFileAtomic(this.sessionRegistryPath, payload, { mode: 0o600 });
    writeFileAtomic(this.sessionRegistryBackupPath, payload, { mode: 0o600 });
    this.sessionRegistryDirty = false;
  }

  private scopeKeyFor(turn: Pick<Turn, "bot" | "threadId">): string {
    return turn.threadId ? `thread:${turn.bot.id}\0${turn.threadId}` : `unscoped:${turn.bot.id}`;
  }

  private fallbackScopesFor(turn: Pick<Turn, "bot" | "threadId" | "turnId">): string[] {
    const base = this.scopeKeyFor(turn);
    if (turn.threadId && turn.turnId) {
      return [`turn:${turn.bot.id}\0${turn.threadId}\0${turn.turnId}`, base];
    }
    return [base];
  }

  private trustedTurnScopeKey(turn: Turn): string | undefined {
    if (turn.threadId && turn.turnId) return `turn:${turn.bot.id}\0${turn.threadId}\0${turn.turnId}`;
    if (turn.threadId) return `thread:${turn.bot.id}\0${turn.threadId}`;
    return undefined;
  }

  private getTurnSelection(turn: Turn, key: string): RecordedExecutionSelection | undefined {
    const trustedKey = this.trustedTurnScopeKey(turn);
    if (trustedKey) return this.trustedTurnSelections.get(trustedKey)?.get(key);
    return this.turnObjectSelections.get(turn)?.get(key);
  }

  private setTurnSelection(turn: Turn, key: string, record: RecordedExecutionSelection): void {
    const trustedKey = this.trustedTurnScopeKey(turn);
    if (trustedKey) {
      let map = this.trustedTurnSelections.get(trustedKey);
      if (!map) {
        map = new Map();
        this.trustedTurnSelections.set(trustedKey, map);
        if (this.trustedTurnSelections.size > 256) {
          const oldest = this.trustedTurnSelections.keys().next().value;
          if (oldest) this.trustedTurnSelections.delete(oldest);
        }
      }
      map.set(key, record);
      return;
    }
    let map = this.turnObjectSelections.get(turn);
    if (!map) {
      map = new Map();
      this.turnObjectSelections.set(turn, map);
    }
    map.set(key, record);
  }

  hasAccess(bot: AppBot) {
    return this.hosts.some(host => host.active(bot).length > 0)
      || this.resolveManagedSkills(bot).some(skill => skill.injectable);
  }

  /** Step-1 structured overview: complete natural-language descriptions separated from authorized capability scope (zero schemas/SKILL bodies). */
  overview(bot: AppBot, checkDependency?: (dep: string) => DependencyCheckResult | undefined): ManagedAppsOverview {
    return buildManagedAppsOverview(this.hosts, bot, this.skills, this.priorities, checkDependency);
  }

  /** Compact byte-bounded Step-1 prompt overview aligned with REL015; returns "" when no managed apps are installed. */
  promptOverview(bot: AppBot, maxBytes = 6000): string {
    return renderManagedAppsPromptOverview(this.overview(bot), maxBytes);
  }

  /** Deterministic 5-step connector selector for a requested (appId, capabilityId). */
  selectCapability(
    bot: AppBot,
    request: CapabilityRouteRequest,
    checkDependency?: (dep: string) => DependencyCheckResult | undefined,
  ): CapabilityRouteResult {
    return selectConnectorForCapability(
      this.hosts,
      bot,
      request,
      this.priorities,
      checkDependency,
      this.sessionRegistry,
      this.sessionRegistryDegraded,
    );
  }

  /** Step-2 on-demand loader: returns only the selected connector's authorized tools for this capability and effective managed Skills. */
  loadCapability(
    bot: AppBot,
    request: CapabilityRouteRequest,
    checkDependency?: (dep: string) => DependencyCheckResult | undefined,
  ): LoadedCapabilityBundle {
    return loadCapabilityExecutionBundle(
      this.hosts,
      bot,
      request,
      this.skills,
      this.priorities,
      checkDependency,
      this.sessionRegistry,
      this.sessionRegistryDegraded,
    );
  }

  /** Loads a pure-skill or app-level managed Skill on demand without exposing any business connector tools. */
  loadSkill(
    bot: AppBot,
    request: LoadSkillRequest,
    checkDependency?: (dep: string) => DependencyCheckResult | undefined,
  ): LoadedCapabilityBundle {
    return loadManagedSkillBundle(this.hosts, bot, request, this.skills, checkDependency) ?? {
      ok: false,
      selection: {
        ok: false,
        code: "skill-unavailable",
        reason: `Managed skill "${request.skillId}" not found in application "${request.appId}".`,
        appSupportsCapability: false,
        unavailableCandidates: [],
      },
      tools: [],
      webActions: [],
      skills: [],
    };
  }

  /** Enforces the failure-fallback safety redline (same-source, host-verified same-account equivalent read only; writes never auto-retry/switch). */
  planFallback(
    bot: AppBot,
    request: FailureFallbackRequest,
    checkDependency?: (dep: string) => DependencyCheckResult | undefined,
    recordedOrigin?: RecordedFallbackOrigin,
    scopeKey = `unscoped:${bot.id}`,
  ): FailureFallbackDecision {
    const resolved = recordedOrigin !== undefined
      ? { origin: recordedOrigin, ambiguous: false }
      : this.findFallbackOrigin([scopeKey], request);
    if (resolved.ambiguous) {
      return {
        operation: "write",
        allowRetry: false,
        allowCrossWayFallback: false,
        requiresAccountConfirmation: false,
        differentAccountCandidates: [],
        originExecutionFailed: true,
        reason: `Multiple conflicting failures were recorded for "${request.failedConnectorId}"; supply exact selectionId.`,
      };
    }
    return planFailureFallback(this.hosts, bot, request, this.priorities, checkDependency, resolved.origin);
  }

  private fallbackOriginKey(scopeKey: string, source: "public" | "enterprise", appId: string, connectorId: string, capabilityId: string) {
    return `${scopeKey}\0${source}\0${appId}\0${connectorId}\0${capabilityId}`;
  }

  private sameOriginSnapshot(a: RecordedFallbackOrigin, b: RecordedFallbackOrigin) {
    return a.source === b.source && a.instanceId === b.instanceId && a.accountIdentity === b.accountIdentity
      && a.operation === b.operation && (a.confirmation ?? "inherit") === (b.confirmation ?? "inherit")
      && a.resourceScope === b.resourceScope && a.parameterScope === b.parameterScope;
  }

  private recordFallbackOrigin(scopes: readonly string[], origin: RecordedFallbackOrigin): void {
    for (let i = 0; i < scopes.length; i++) {
      const key = this.fallbackOriginKey(scopes[i]!, origin.source, origin.appId, origin.connectorId, origin.capabilityId);
      const store = origin.executionFailed ? this.failedFallbackOrigins : this.loadedFallbackOrigins;
      const existing = origin.executionFailed ? this.failedFallbackOrigins.get(key) : undefined;
      if (origin.executionFailed && existing && (existing === "ambiguous" || !this.sameOriginSnapshot(existing, origin))) {
        this.failedFallbackOrigins.set(key, "ambiguous");
      } else {
        store.set(key, origin);
      }
      if (store.size > 512) {
        const first = store.keys().next().value;
        if (first) store.delete(first);
      }
    }
  }

  private findFallbackOrigin(
    scopes: readonly string[],
    request: FailureFallbackRequest,
  ): { origin?: RecordedFallbackOrigin; ambiguous: boolean } {
    const sources = request.source ? [request.source] : (["enterprise", "public"] as const);
    for (const store of [this.failedFallbackOrigins, this.loadedFallbackOrigins] as const) {
      for (const scopeKey of scopes) {
        const hits: Array<RecordedFallbackOrigin | "ambiguous"> = [];
        for (const source of sources) {
          const hit = store.get(this.fallbackOriginKey(scopeKey, source, request.appId, request.failedConnectorId, request.capabilityId));
          if (hit) hits.push(hit);
        }
        if (hits.some(h => h === "ambiguous") || hits.length > 1) return { ambiguous: true };
        if (hits.length === 1) return { origin: hits[0] as RecordedFallbackOrigin, ambiguous: false };
      }
    }
    return { ambiguous: false };
  }

  private recordSelection(turn: Turn, bundle: LoadedCapabilityBundle): LoadedCapabilityBundle {
    if (!bundle.ok || !bundle.selection.ok || bundle.selection.decidedBy === "skill-only") return bundle;
    const sel = bundle.selection.selected;
    const cap = bundle.selection.capability;
    if (!sel.instanceId || !sel.grantInstance || sel.connectionEpoch === undefined || !sel.packageSha256) {
      return bundle;
    }
    if (sel.sessionId) {
      const regKey = `${turn.bot.id}\0${sel.source}\0${sel.appId}\0${sel.sessionId}`;
      if (!this.sessionRegistry.has(regKey) || this.sessionRegistryDirty) {
        const nextBindings = new Map(this.sessionRegistry);
        if (!nextBindings.has(regKey)) {
          nextBindings.set(regKey, {
            connectorId: sel.connectorId,
            instanceId: sel.instanceId,
            accountIdentity: sel.accountIdentity,
            sessionId: sel.sessionId,
          });
        }
        this.persistSessionRegistry(nextBindings);
        this.sessionRegistry = nextBindings;
      }
    }
    const selectionId = randomUUID();
    const seq = ++this.eventSeq;
    const record: RecordedExecutionSelection = {
      selectionId,
      seq,
      botId: turn.bot.id,
      ...(turn.threadId ? { threadId: turn.threadId } : {}),
      source: sel.source,
      appId: sel.appId,
      connectorId: sel.connectorId,
      key: sel.key,
      instanceId: sel.instanceId,
      accountIdentity: sel.accountIdentity,
      grantInstance: sel.grantInstance,
      connectionEpoch: sel.connectionEpoch,
      packageSha256: sel.packageSha256,
      capabilityId: cap.id,
      operation: cap.operation,
      confirmation: cap.confirmation,
      resourceScope: cap.resourceScope ?? "",
      parameterScope: cap.parameterScope ?? "",
      ...(sel.sessionId ? { sessionId: sel.sessionId } : {}),
      allowedTools: new Set(bundle.tools.map(t => t.name)),
      allowedWebActions: new Set(bundle.webActions),
    };
    this.selectionsById.set(selectionId, record);
    if (this.selectionsById.size > 256) {
      const oldest = this.selectionsById.keys().next().value;
      if (oldest) this.selectionsById.delete(oldest);
    }
    const scopeKey = this.scopeKeyFor(turn);
    this.setTurnSelection(turn, record.key, record);
    this.latestStep2SeqByScopeKey.set(`${scopeKey}\0${record.key}`, seq);
    this.recordFallbackOrigin(this.fallbackScopesFor(turn), {
      source: sel.source,
      appId: sel.appId,
      connectorId: sel.connectorId,
      instanceId: sel.instanceId,
      accountIdentity: sel.accountIdentity,
      capabilityId: cap.id,
      operation: cap.operation,
      confirmation: cap.confirmation,
      resourceScope: cap.resourceScope ?? "",
      parameterScope: cap.parameterScope ?? "",
      executionFailed: false,
    });
    return { ...bundle, selectionId };
  }

  private async confirm(key: string, detail: object, turn: Turn, valid: () => boolean) {
    if (!valid() || this.pending.has(key)) return false;
    const summary = JSON.stringify({ bot: turn.bot.name, key, ...detail }, null, 2);
    if (summary.length > 22000) return false;
    return new Promise<boolean>(resolve => {
      const reject = () => answer(false);
      const timer = setTimeout(reject, 120000);
      const answer = (yes: boolean) => {
        this.pending.delete(key);
        clearTimeout(timer);
        turn.signal.removeEventListener("abort", reject);
        resolve(yes && valid());
      };
      this.pending.set(key, { token: randomUUID(), summary, answer });
      turn.signal.addEventListener("abort", reject, { once: true });
      try { if (turn.notify) turn.notify(key); else reject(); } catch { reject(); }
    });
  }

  async invoke(raw: unknown, turn: Turn) {
    const parsed = call.parse(raw);
    if (!turn.valid()) throw Error("Expired turn");
    if (parsed.action === "overview") {
      return this.overview(turn.bot);
    }
    if (parsed.action === "load") {
      if (!parsed.appId || !parsed.capabilityId) throw Error("appId and capabilityId are required");
      const loadReq: CapabilityRouteRequest = {
        source: parsed.source,
        appId: parsed.appId,
        capabilityId: parsed.capabilityId,
        explicitConnectorId: parsed.explicitConnectorId,
        explicitType: parsed.explicitType,
        sessionBinding: parsed.sessionBinding,
        preferredConnectorId: parsed.preferredConnectorId,
      };
      let bundle = this.loadCapability(turn.bot, loadReq);
      if (bundle.ok && bundle.selection.ok && bundle.selection.selected.type === "mcp"
        && bundle.tools.some(t => t.inputSchema === undefined)) {
        const before = bundle.selection.selected;
        const activeMcp = this.hosts
          .flatMap(host => host.active(turn.bot).map(app => ({ ...app, host })))
          .find(item => item.key === before.key);
        if (activeMcp && activeMcp.pkg.type === "mcp") {
          let liveSchemas = new Map<string, Record<string, unknown>>();
          try {
            const missingNames = new Set(bundle.tools.filter(t => t.inputSchema === undefined).map(t => t.name));
            liveSchemas = await inspectAppMcpToolSchemas(
              activeMcp.pkg,
              missingNames,
              () => !turn.signal.aborted && turn.valid() && activeMcp.valid(),
              turn.signal,
              activeMcp.host.kind,
            );
          } catch {
            // Revalidate below: offline network errors keep valid signed metadata ONLY if connection, grant, and skills are still valid.
          }
          if (turn.signal.aborted || !turn.valid()) throw Error("Expired turn");
          const fresh = this.loadCapability(turn.bot, loadReq);
          if (!fresh.ok
            || !fresh.selection.ok
            || fresh.selection.selected.key !== before.key
            || fresh.selection.selected.instanceId !== before.instanceId
            || fresh.selection.selected.grantInstance !== before.grantInstance
            || fresh.selection.selected.connectionEpoch !== before.connectionEpoch
            || fresh.selection.selected.packageSha256 !== before.packageSha256
            || !activeMcp.valid()) {
            return {
              ok: false,
              selection: !fresh.selection.ok
                ? fresh.selection
                : {
                    ok: false,
                    code: "no-available-connector",
                    reason: "Connector authorization or connection changed while loading MCP tool schemas",
                    appSupportsCapability: true,
                    unavailableCandidates: [],
                  },
              tools: [],
              webActions: [],
              skills: [],
            };
          }
          bundle = {
            ...fresh,
            tools: fresh.tools.map(t => (t.inputSchema === undefined && liveSchemas.has(t.name)
              ? { ...t, inputSchema: liveSchemas.get(t.name) }
              : t)),
          };
        }
      }
      return this.recordSelection(turn, bundle);
    }
    if (parsed.action === "load-skill") {
      if (!parsed.appId || !parsed.skillId) throw Error("appId and skillId are required");
      return this.loadSkill(turn.bot, {
        source: parsed.source,
        appId: parsed.appId,
        skillId: parsed.skillId,
      });
    }
    if (parsed.action === "fallback") {
      if (!parsed.appId || !parsed.capabilityId || !parsed.failedConnectorId
        || parsed.failedAccountIdentity === undefined || !parsed.failureKind) {
        throw Error("Fallback request requires appId, capabilityId, failedConnectorId, failedAccountIdentity, and failureKind");
      }
      const scopeKey = this.scopeKeyFor(turn);
      const fallbackReq: FailureFallbackRequest = {
        source: parsed.source,
        appId: parsed.appId,
        capabilityId: parsed.capabilityId,
        failedConnectorId: parsed.failedConnectorId,
        failedAccountIdentity: parsed.failedAccountIdentity,
        failureKind: parsed.failureKind,
        errorMessage: parsed.errorMessage,
      };
      let recordedOrigin: RecordedFallbackOrigin | undefined;
      if (parsed.selectionId !== undefined) {
        const selectedOrigin = this.selectionsById.get(parsed.selectionId);
        const matchesExplicit = Boolean(
          selectedOrigin
          && selectedOrigin.botId === turn.bot.id
          && (selectedOrigin.threadId ?? "") === (turn.threadId ?? "")
          && selectedOrigin.appId === parsed.appId
          && selectedOrigin.connectorId === parsed.failedConnectorId
          && selectedOrigin.capabilityId === parsed.capabilityId
          && (!parsed.source || selectedOrigin.source === parsed.source),
        );
        if (!matchesExplicit || !selectedOrigin) {
          return {
            operation: selectedOrigin?.operation ?? "write",
            allowRetry: false,
            allowCrossWayFallback: false,
            requiresAccountConfirmation: false,
            differentAccountCandidates: [],
            originExecutionFailed: false,
            reason: `Explicit selectionId "${parsed.selectionId}" is unknown, expired, or does not belong to this thread/request.`,
          };
        }
        recordedOrigin = {
          source: selectedOrigin.source,
          appId: selectedOrigin.appId,
          connectorId: selectedOrigin.connectorId,
          instanceId: selectedOrigin.instanceId,
          accountIdentity: selectedOrigin.accountIdentity,
          capabilityId: selectedOrigin.capabilityId,
          operation: selectedOrigin.operation,
          confirmation: selectedOrigin.confirmation,
          resourceScope: selectedOrigin.resourceScope,
          parameterScope: selectedOrigin.parameterScope,
          executionFailed: selectedOrigin.failed === true,
        };
      } else if (turn.threadId) {
        const resolved = this.findFallbackOrigin(this.fallbackScopesFor(turn), fallbackReq);
        if (resolved.ambiguous || !resolved.origin) {
          return {
            operation: "write",
            allowRetry: false,
            allowCrossWayFallback: false,
            requiresAccountConfirmation: false,
            differentAccountCandidates: [],
            originExecutionFailed: resolved.ambiguous,
            reason: resolved.ambiguous
              ? `Multiple conflicting failures recorded in thread "${turn.threadId}" for "${parsed.failedConnectorId}"; supply explicit selectionId.`
              : `No recorded execution or selection found in thread "${turn.threadId}" for "${parsed.failedConnectorId}".`,
          };
        }
        recordedOrigin = resolved.origin;
      }
      return this.planFallback(turn.bot, fallbackReq, undefined, recordedOrigin, scopeKey);
    }
    const { key, tool, input = {}, selectionId } = parsed;
    if (!key) return this.execute(key, tool, input, turn, selectionId);
    this.running.set(key, (this.running.get(key) ?? 0) + 1);
    try { return await this.execute(key, tool, input, turn, selectionId); }
    catch (error) {
      if (error instanceof Error && error.message === "Account permission denied by the application")
        return { status: "account-denied", message: "应用拒绝了当前账号的操作，请检查登录状态和账号权限。请勿重复提交。" };
      if (error instanceof AppInvalidated) return { status: "invalidated", message: error.message };
      throw error;
    } finally {
      const left = this.running.get(key)! - 1;
      if (left) this.running.set(key, left);
      else this.running.delete(key);
    }
  }

  private async execute(
    key: string | undefined,
    tool: string | undefined,
    input: Record<string, unknown>,
    turn: Turn,
    selectionId?: string,
  ) {
    const active = this.hosts.flatMap(host => host.active(turn.bot).filter(app => app.pkg.type !== "skill").map(app => ({ ...app, host })));
    if (!turn.valid()) throw Error("Expired turn");
    const scopeKey = this.scopeKeyFor(turn);
    if (!key) {
      const seq = ++this.eventSeq;
      for (const item of active) {
        this.legacyDiscoveryByScopeKey.set(`${scopeKey}\0${item.key}`, {
          instanceId: item.instance.instanceId,
          accountIdentity: item.instance.accountIdentity,
          grantInstance: item.botGrant.grantInstance,
          connectionEpoch: item.instance.connectionEpoch,
          packageSha256: item.packageSha256,
          seq,
        });
      }
      return active.map(({ key, pkg, authorizedTools, authorizedWebActions }) => ({
        key,
        type: pkg.type,
        tools: pkg.type === "mcp" ? authorizedTools : pkg.type === "web" ? authorizedWebActions : [],
        ...(pkg.type === "web" && pkg.config.network && { pages: Object.keys(pkg.config.network.pages ?? {}),
          attachment: !!pkg.config.network.write?.attachment && authorizedWebActions.includes("submit") }),
        fields: pkg.type === "web" && (authorizedWebActions.includes("fill") || authorizedWebActions.includes("submit"))
          ? Object.keys(pkg.config.fields ?? {})
          : undefined,
      }));
    }
    const app = active.find(item => item.key === key);
    if (!app || !tool || app.pkg.type === "skill" || (app.host.source.company && !await app.host.source.company())) throw Error("Unavailable");
    const scopeItemKey = `${scopeKey}\0${key}`;
    const legacySnap = this.legacyDiscoveryByScopeKey.get(scopeItemKey);
    const turnBound = selectionId !== undefined
      ? this.selectionsById.get(selectionId)
      : this.getTurnSelection(turn, key);
    if (selectionId !== undefined && !turnBound) throw Error("Stale or unknown execution selection");
    // A fresher legacy {} discovery inside the same scope supersedes an implicit turn selection when selectionId is omitted; explicit selectionId always stays pinned.
    const bound = selectionId !== undefined
      ? turnBound
      : (turnBound && (!legacySnap || turnBound.seq > legacySnap.seq) ? turnBound : undefined);
    const matchesLegacyWatermark = (
      snap: LegacyDiscoveryWatermark,
      live: { instance: { instanceId: string; accountIdentity: string; connectionEpoch: number }; botGrant: { grantInstance: string }; packageSha256: string },
    ) => snap.instanceId === live.instance.instanceId
      && snap.accountIdentity === live.instance.accountIdentity
      && snap.grantInstance === live.botGrant.grantInstance
      && snap.connectionEpoch === live.instance.connectionEpoch
      && snap.packageSha256 === live.packageSha256;
    if (!bound) {
      if (legacySnap && !matchesLegacyWatermark(legacySnap, app)) {
        throw Error(`Stale legacy discovery for ${key}: account or authorization changed; re-discover or re-select before executing`);
      }
      const latestStep2Seq = this.latestStep2SeqByScopeKey.get(scopeItemKey);
      if (latestStep2Seq !== undefined && (!legacySnap || legacySnap.seq <= latestStep2Seq)) {
        throw Error(`Explicit selectionId is required after Step-2 selection for ${key}; re-select or re-discover before executing`);
      }
    }

    const { grant, pkg } = app;
    const selectionMatches = () => {
      const liveApp = app.host.active(turn.bot).find(item => item.key === key);
      if (!liveApp) return false;
      if (!bound) return !legacySnap || matchesLegacyWatermark(legacySnap, liveApp);
      const toolAllowed = liveApp.pkg.type === "mcp"
        ? bound.allowedTools.has(tool)
        : bound.allowedWebActions.has(tool);
      return bound.botId === turn.bot.id
        && (bound.threadId ?? "") === (turn.threadId ?? "")
        && bound.source === app.host.kind
        && bound.key === liveApp.key
        && liveApp.instance.instanceId === bound.instanceId
        && liveApp.instance.accountIdentity === bound.accountIdentity
        && liveApp.botGrant.grantInstance === bound.grantInstance
        && liveApp.instance.connectionEpoch === bound.connectionEpoch
        && liveApp.packageSha256 === bound.packageSha256
        && toolAllowed;
    };
    const valid = () => !turn.signal.aborted && turn.valid() && app.valid() && app.canInvoke(tool) && selectionMatches();
    const isAction = (id: string) => !bound || bound.capabilityId === id;
    const matching = packageCapabilities(pkg).filter(c => isAction(c.id) && app.authorizedCapabilities.includes(c.id)
      && (pkg.type === "mcp" ? c.tools : c.actions)?.includes(tool));
    const cap = matching.length === 1 ? matching[0] : undefined;
    const approve = async (details: object, manual = false) => {
      if (!turn.approval) return this.confirm(key, details, turn, valid);
      if (!cap || !turn.threadId) return false;
      return appApproval(this.approvals, turn.approval, {
        threadId: turn.threadId, bot: turn.bot, signal: turn.signal, host: app.host, key,
        cap: manual || pkg.type === "web" && pkg.config.network?.write?.attachment ? { ...cap, confirmation: "always" } : cap,
        tool, details, valid,
      });
    };
    if (!valid()) throw Error("Unauthorized capability or stale execution selection");
    const recordExecutionFailure = () => {
      const scopes = this.fallbackScopesFor(turn);
      if (bound) {
        bound.failed = true;
        this.recordFallbackOrigin(scopes, {
          source: bound.source,
          appId: bound.appId,
          connectorId: bound.connectorId,
          instanceId: bound.instanceId,
          accountIdentity: bound.accountIdentity,
          capabilityId: bound.capabilityId,
          operation: bound.operation,
          confirmation: bound.confirmation,
          resourceScope: bound.resourceScope,
          parameterScope: bound.parameterScope,
          executionFailed: true,
        });
        return;
      }
      const inspectedApp = app.host.inspectApps(turn.bot).find(a => a.connectors.some(c => c.connectorId === pkg.id));
      const owningCap = packageCapabilities(pkg).find(c =>
        pkg.type === "mcp" ? (c.tools ?? []).includes(tool) : (c.actions ?? []).includes(tool),
      );
      if (!inspectedApp || !owningCap) return;
      this.recordFallbackOrigin(scopes, {
        source: app.host.kind,
        appId: inspectedApp.appId,
        connectorId: pkg.id,
        instanceId: app.instance.instanceId,
        accountIdentity: app.instance.accountIdentity,
        capabilityId: owningCap.id,
        operation: owningCap.operation,
        confirmation: owningCap.confirmation,
        resourceScope: owningCap.resourceScope ?? "",
        parameterScope: owningCap.parameterScope ?? "",
        executionFailed: true,
      });
    };
    if (pkg.type === "mcp") {
      if (!app.authorizedTools.some(t => t.name === tool) || !app.canInvoke(tool)) throw Error("Unauthorized capability");
      if (!await approve({ url: pkg.config.url, tool, input })) throw Error("Not approved");
      if (!valid()) throw Error("Changed");
      try {
        const result = await runAppMcp(pkg, tool, input, valid, turn.signal, app.host.kind, cap?.id);
        if (!valid()) throw Error("Changed");
        return result;
      } catch (error) {
        recordExecutionFailure();
        throw error;
      }
    }
    const request = webInput.parse({ ...input, action: tool });
    if (!app.canInvoke(request.action) || !valid()) throw Error("Unauthorized capability or stale execution selection");
    const browser = await turn.browser(app.browserProfileId);
    try {
      const result = await runWeb({ ...browser, approve, origins: pkg.origins, fileRoots: turn.fileRoots, writeDir: this.webWriteDir,
        reviewReceipt: async details => app.authorizedWebActions.includes("submit") && await approve({
          action: "请在原账号核对以下时间的提交。仅在确认已成功时允许，无法确定请拒绝。本次只记录核对结果，不会再次提交。",
          ...details,
        }, true),
        enhancedWeb: app.host.enhancedWeb,
        grant: () => valid() ? {
          url: pkg.config.url,
          account: grant.account,
          write: app.authorizedWebActions.includes("submit"),
          actions: app.authorizedWebActions,
        } : undefined,
      }, pkg.config, request);
      if (!valid()) throw Error("Changed");
      if (result.status === "takeover") turn.takeover();
      return result;
    } catch (error) {
      recordExecutionFailure();
      throw error;
    }
  }
}
