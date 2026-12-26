import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import type {
  CapabilityAvailability,
  CapabilityDeclaration,
  CapabilityOperation,
  ConfirmationPolicy,
  DependencyCheckResult,
} from "../../shared/app-capabilities.ts";
import { APP_LEVEL_SKILL_CONNECTOR, type ResolvedManagedSkill } from "../../shared/app-skills.ts";
import { writeFileAtomic } from "../atomic.ts";
import {
  planFailureFallbackWithCompare,
  type FailureFallbackDecision,
  type FailureFallbackRequest,
  type RecordedFallbackOrigin,
} from "./app-fallback.ts";
import type { DynamicPackage } from "./app-catalog.ts";
import type { AppBot, AppHost, InspectedApp, InspectedCapability, InspectedConnector } from "./app-host.ts";
import { authorizedMcpTools, authorizedWebActions, type McpToolSpec, type WebAction } from "./legacy-capabilities.ts";
import type { ManagedSkillStore } from "./managed-skills.ts";

const priorityStateSchema = z.strictObject({
  version: z.literal(1),
  /** Map of "<source>:<appId>" -> user-ordered connectorId list (factory default empty; survives package upgrades). */
  priorities: z.record(z.string(), z.array(z.string().regex(/^[a-z][a-z0-9-]{0,63}$/)).max(16)),
});
type PriorityState = z.infer<typeof priorityStateSchema>;

function priorityKey(source: "public" | "enterprise", appId: string): string {
  return `${source}:${appId}`;
}

/** Local user-owned connector ordering preference; factory default is empty and app upgrades never overwrite it. */
export class AppPriorityStore {
  private readonly path: string;
  private state: PriorityState;

  constructor(dataDir: string) {
    this.path = join(dataDir, "managed-app-priorities.json");
    this.state = this.load();
  }

  private load(): PriorityState {
    if (!existsSync(this.path)) return { version: 1, priorities: {} };
    try {
      return priorityStateSchema.parse(JSON.parse(readFileSync(this.path, "utf8")));
    } catch {
      return { version: 1, priorities: {} };
    }
  }

  private save(next: PriorityState): void {
    priorityStateSchema.parse(next);
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileAtomic(this.path, JSON.stringify(next), { mode: 0o600 });
    this.state = next;
  }

  getPriority(source: "public" | "enterprise", appId: string): string[] {
    return [...(this.state.priorities[priorityKey(source, appId)] ?? [])];
  }

  setPriority(source: "public" | "enterprise", appId: string, connectorIds: readonly string[]): void {
    const deduped = [...new Set(connectorIds)];
    const key = priorityKey(source, appId);
    const next = { ...this.state.priorities };
    if (deduped.length === 0) delete next[key];
    else next[key] = deduped;
    this.save({ version: 1, priorities: next });
  }

  clearPriority(source: "public" | "enterprise", appId: string): void {
    this.setPriority(source, appId, []);
  }
}

export interface OverviewAuthorizedCapability {
  id: string;
  name: string;
  description: string;
  operation: CapabilityOperation;
  confirmation: ConfirmationPolicy;
}

export interface OverviewUnauthorizedCapability {
  id: string;
  name: string;
  description: string;
  operation: CapabilityOperation;
  reason: string;
}

export type ConnectorWayType = "cli" | "desktop" | "api" | "mcp" | "web" | "local";

export interface OverviewConnectorEntry {
  key: string;
  connectorId: string;
  type: ConnectorWayType;
  version: string;
  /** Complete natural-language description (never cropped when unauthorized). */
  description: string;
  /** Omitted when fewer than two connectors in this app are currently available. */
  routingHint?: string;
  enabled: boolean;
  connectionState: InspectedConnector["connectionState"];
  accountIdentity?: string;
  accountLabel?: string;
  authorizedCapabilities: OverviewAuthorizedCapability[];
  unauthorizedCapabilities: OverviewUnauthorizedCapability[];
}

export interface OverviewSkillSummary {
  /** Callable skill identifier for action="load-skill" (never exposes internal 5-tuple persistence key). */
  skillId: string;
  displayName: string;
  description: string;
  scope: "connector" | "app";
  available: boolean;
  enabled: boolean;
  injectable: boolean;
  isCustomCopy: boolean;
  updateAvailable: boolean;
  warningCode?: string;
}

export interface OverviewAppEntry {
  source: "public" | "enterprise";
  appId: string;
  name: string;
  description: string;
  category: string;
  userPriority: string[];
  connectors: OverviewConnectorEntry[];
  managedSkills: OverviewSkillSummary[];
}

/** Step-1 overview: complete natural-language descriptions separated from authorized capability scope, zero tool schemas and zero SKILL.md bodies. */
export interface ManagedAppsOverview {
  instruction: string;
  apps: OverviewAppEntry[];
}

const EXECUTION_CONSTRAINT_INSTRUCTION =
  "Complete app and connector descriptions reflect what each app supports. " +
  "You may ONLY execute capabilities listed under authorizedCapabilities (available=true). " +
  "If a user asks for a capability listed under unauthorizedCapabilities, do NOT claim the app does not support it; " +
  "instead report its exact status/reason and guide the user to authorize, enable, or reconnect it. " +
  "Before invoking a capability, call managed_app with action=\"load\", appId, and capabilityId to load only the selected connector's authorized tools and effective skills on demand (or action=\"load-skill\" with appId and skillId for pure/app-level skills).";

function connectorDescription(conn: InspectedConnector): string {
  if (conn.pkg.description?.trim()) return conn.pkg.description.trim();
  return `${conn.type} connector (${conn.connectorId})`;
}

export function buildManagedAppsOverview(
  hosts: readonly AppHost[],
  bot: AppBot,
  skillStore: ManagedSkillStore,
  priorityStore: AppPriorityStore,
  checkDependency?: (dep: string) => DependencyCheckResult | undefined,
): ManagedAppsOverview {
  const inspectedApps = hosts.flatMap(host => host.inspectApps(bot, checkDependency));
  const resolvedSkills = skillStore.resolveForBot(hosts, bot, checkDependency);
  const skillsByApp = new Map<string, ResolvedManagedSkill[]>();
  for (const sk of resolvedSkills) {
    const bucketKey = `${sk.tuple.source}:${sk.tuple.appId}`;
    const list = skillsByApp.get(bucketKey) ?? [];
    list.push(sk);
    skillsByApp.set(bucketKey, list);
  }

  const apps: OverviewAppEntry[] = [];
  for (const app of inspectedApps) {
    const execConnectors = app.connectors.filter(c => c.pkg.type !== "skill");
    const availableConnectorCount = execConnectors.filter(c => c.capabilities.some(cap => cap.availability.available)).length;
    const includeRoutingHint = availableConnectorCount >= 2;

    const connectors: OverviewConnectorEntry[] = execConnectors.map(conn => {
      const authorizedCapabilities: OverviewAuthorizedCapability[] = [];
      const unauthorizedCapabilities: OverviewUnauthorizedCapability[] = [];
      for (const { declaration, availability } of conn.capabilities) {
        if (availability.available) {
          authorizedCapabilities.push({
            id: declaration.id,
            name: declaration.name,
            description: declaration.description,
            operation: declaration.operation,
            confirmation: declaration.confirmation,
          });
        } else {
          unauthorizedCapabilities.push({
            id: declaration.id,
            name: declaration.name,
            description: declaration.description,
            operation: declaration.operation,
            reason: availability.reason ?? "Capability not available",
          });
        }
      }
      return {
        key: conn.key,
        connectorId: conn.connectorId,
        type: conn.pkg.type as Exclude<DynamicPackage["type"], "skill">,
        version: conn.version,
        description: connectorDescription(conn),
        ...(includeRoutingHint && conn.pkg.routingHint?.trim() ? { routingHint: conn.pkg.routingHint.trim() } : {}),
        enabled: conn.enabled,
        connectionState: conn.connectionState,
        ...(conn.instance ? { accountIdentity: conn.instance.accountIdentity, accountLabel: conn.instance.accountLabel } : {}),
        authorizedCapabilities,
        unauthorizedCapabilities,
      };
    });

    const appSkills = (skillsByApp.get(`${app.source}:${app.appId}`) ?? []).map(sk => ({
      skillId: sk.tuple.skillId,
      displayName: sk.displayName,
      description: sk.description,
      scope: sk.scope,
      available: sk.available,
      enabled: sk.enabled,
      injectable: sk.injectable,
      isCustomCopy: sk.isCustomCopy,
      updateAvailable: sk.updateAvailable,
      ...(sk.warning ? { warningCode: sk.warning.code } : {}),
    }));

    apps.push({
      source: app.source,
      appId: app.appId,
      name: app.name,
      description: app.description,
      category: app.category,
      userPriority: priorityStore.getPriority(app.source, app.appId),
      connectors,
      managedSkills: appSkills,
    });
  }

  return { instruction: EXECUTION_CONSTRAINT_INSTRUCTION, apps };
}

/** Compact byte-bounded Step-1 prompt overview aligned with REL015 (zero tool schemas, zero SKILL.md bodies). */
export function renderManagedAppsPromptOverview(overview: ManagedAppsOverview, maxBytes = 6000): string {
  if (overview.apps.length === 0) return "";
  const lines: string[] = [
    "",
    "Installed managed apps (Step 1 overview; call managed_app action=\"load\" for tool schemas and skills):",
    overview.instruction,
  ];
  for (const app of overview.apps) {
    lines.push(`- ${app.name} [${app.source}:${app.appId}]${app.description ? `: ${app.description}` : ""}`);
    for (const conn of app.connectors) {
      const auth = conn.authorizedCapabilities.map(c => `${c.id}(${c.operation})`).join(", ") || "none";
      const unauth = conn.unauthorizedCapabilities.map(c => `${c.id}[${c.reason}]`).join(", ");
      const hint = conn.routingHint ? ` | routingHint: ${conn.routingHint}` : "";
      lines.push(`  * ${conn.connectorId} (${conn.type}): ${conn.description}${hint}`);
      lines.push(`    authorized: ${auth}${unauth ? ` | unauthorized: ${unauth}` : ""}`);
    }
    if (app.managedSkills.length > 0) {
      const skSummary = app.managedSkills
        .map(sk => {
          const status = sk.injectable ? "ready" : (sk.warningCode ?? "off");
          return sk.scope === "app"
            ? `${sk.displayName} (skillId=${sk.skillId}${sk.description ? `: ${sk.description}` : ""})[${status}]`
            : `${sk.displayName}[${status}]`;
        })
        .join(", ");
      lines.push(`  * skills: ${skSummary}`);
    }
  }
  const full = lines.join("\n");
  if (Buffer.byteLength(full, "utf8") <= maxBytes) return full;
  let clipped = full;
  const suffix = "\n…(truncated; call managed_app action=\"overview\" for full list)";
  while (Buffer.byteLength(clipped + suffix, "utf8") > maxBytes && clipped.length > 0) {
    clipped = clipped.slice(0, Math.max(0, clipped.length - 64));
  }
  return clipped + suffix;
}

export interface SessionBinding {
  connectorId: string;
  instanceId: string;
  accountIdentity: string;
  sessionId?: string;
}

export interface CapabilityRouteRequest {
  source?: "public" | "enterprise";
  appId: string;
  capabilityId: string;
  /** Step 1: explicit connector ID or way type requested by the user. */
  explicitConnectorId?: string;
  explicitType?: ConnectorWayType;
  /** Step 2: existing REL025 session or REL012 routine binding that stays pinned. */
  sessionBinding?: SessionBinding;
  /** Optional Step-5 preference chosen by model using routingHint. */
  preferredConnectorId?: string;
}

export interface RoutingCandidateSummary {
  key: string;
  source: "public" | "enterprise";
  appId: string;
  connectorId: string;
  type: ConnectorWayType | "skill";
  instanceId: string;
  accountIdentity: string;
  accountLabel: string;
  grantInstance?: string;
  connectionEpoch?: number;
  packageSha256?: string;
  sessionId?: string;
  description: string;
  routingHint?: string;
  nonReadGrantedCount: number;
  totalGrantedCount: number;
}

export interface UnavailableCandidateSummary {
  key: string;
  connectorId: string;
  type: ConnectorWayType;
  reason: string;
  availability: CapabilityAvailability;
}

export interface CapabilityRouteSuccess {
  ok: true;
  decidedBy: "explicit" | "session-binding" | "only-available" | "user-priority" | "routing-hint" | "host-fallback" | "skill-only";
  selected: RoutingCandidateSummary;
  capability: CapabilityDeclaration;
  /** Populated ONLY when 2+ available candidates compete at Step 5; omitted when 1 way is available. */
  routingHints: Array<{ connectorId: string; type: string; routingHint?: string; description: string }>;
  competingConnectorIds: string[];
}

export interface CapabilityRouteFailure {
  ok: false;
  code: "app-not-found" | "capability-not-found" | "explicit-unavailable" | "binding-unavailable" | "no-available-connector" | "skill-unavailable";
  reason: string;
  bindingDrifted?: boolean;
  /** Non-empty when the app DOES declare this capability but current Bot lacks authorization/connection/dependency. */
  appSupportsCapability: boolean;
  unavailableCandidates: UnavailableCandidateSummary[];
}

export type CapabilityRouteResult = CapabilityRouteSuccess | CapabilityRouteFailure;

interface EvaluatedCandidate {
  app: InspectedApp;
  conn: InspectedConnector;
  cap: InspectedCapability;
}

// Objective execution cost tier: api < local < mcp == cli < desktop < web.
// MCP and CLI share the same tier so host fallback never hardcodes MCP over CLI or vice versa.
const EXECUTION_COST_TIER: Record<ConnectorWayType, number> = {
  api: 1,
  local: 2,
  mcp: 3,
  cli: 3,
  desktop: 4,
  web: 5,
};

function grantedScopeStats(conn: InspectedConnector): { nonReadGrantedCount: number; totalGrantedCount: number } {
  let nonReadGrantedCount = 0;
  let totalGrantedCount = 0;
  for (const { declaration, availability } of conn.capabilities) {
    if (!availability.available) continue;
    totalGrantedCount += 1;
    if (declaration.operation !== "read") nonReadGrantedCount += 1;
  }
  return { nonReadGrantedCount, totalGrantedCount };
}

function compareFallbackCandidates(a: EvaluatedCandidate, b: EvaluatedCandidate): number {
  const statsA = grantedScopeStats(a.conn);
  const statsB = grantedScopeStats(b.conn);
  if (statsA.nonReadGrantedCount !== statsB.nonReadGrantedCount) {
    return statsA.nonReadGrantedCount - statsB.nonReadGrantedCount;
  }
  const costA = EXECUTION_COST_TIER[a.conn.pkg.type as Exclude<DynamicPackage["type"], "skill">];
  const costB = EXECUTION_COST_TIER[b.conn.pkg.type as Exclude<DynamicPackage["type"], "skill">];
  if (costA !== costB) return costA - costB;
  if (statsA.totalGrantedCount !== statsB.totalGrantedCount) {
    return statsA.totalGrantedCount - statsB.totalGrantedCount;
  }
  return a.conn.connectorId.localeCompare(b.conn.connectorId);
}

function toCandidateSummary(entry: EvaluatedCandidate, sessionId?: string): RoutingCandidateSummary {
  const stats = grantedScopeStats(entry.conn);
  return {
    key: entry.conn.key,
    source: entry.app.source,
    appId: entry.app.appId,
    connectorId: entry.conn.connectorId,
    type: entry.conn.pkg.type as ConnectorWayType,
    instanceId: entry.conn.instance?.instanceId ?? "",
    accountIdentity: entry.conn.instance?.accountIdentity ?? "",
    accountLabel: entry.conn.instance?.accountLabel ?? "",
    ...(entry.conn.grant ? { grantInstance: entry.conn.grant.grantInstance } : {}),
    ...(entry.conn.instance ? { connectionEpoch: entry.conn.instance.connectionEpoch } : {}),
    packageSha256: entry.conn.digest,
    ...(sessionId ? { sessionId } : {}),
    description: connectorDescription(entry.conn),
    ...(entry.conn.pkg.routingHint?.trim() ? { routingHint: entry.conn.pkg.routingHint.trim() } : {}),
    ...stats,
  };
}

function toUnavailableSummary(entry: EvaluatedCandidate): UnavailableCandidateSummary {
  return {
    key: entry.conn.key,
    connectorId: entry.conn.connectorId,
    type: entry.conn.pkg.type as Exclude<DynamicPackage["type"], "skill">,
    reason: entry.cap.availability.reason ?? "Capability unavailable",
    availability: entry.cap.availability,
  };
}

function findMatchingApps(
  hosts: readonly AppHost[],
  bot: AppBot,
  appId: string,
  source: "public" | "enterprise" | undefined,
  checkDependency?: (dep: string) => DependencyCheckResult | undefined,
): InspectedApp[] {
  return hosts
    .filter(h => !source || h.kind === source)
    .flatMap(h => h.inspectApps(bot, checkDependency))
    .filter(app => app.appId === appId);
}

/**
 * Deterministic 5-step capability routing engine:
 * 1. Explicit user connector/way request (never silently substitute if unavailable).
 * 2. Original session/routine binding (never silently switch ways or accounts).
 * 3. Filter strictly by CapabilityAvailability.available === true.
 * 4. Apply local user priority preference (factory default empty).
 * 5. Multiple tied candidates: inject routingHint, honor model preference if provided, else narrower permission -> lower cost -> lexical connectorId.
 */
export function selectConnectorForCapability(
  hosts: readonly AppHost[],
  bot: AppBot,
  request: CapabilityRouteRequest,
  priorityStore: AppPriorityStore,
  checkDependency?: (dep: string) => DependencyCheckResult | undefined,
  sessionRegistry?: ReadonlyMap<string, SessionBinding>,
  sessionRegistryDegraded = false,
): CapabilityRouteResult {
  const apps = findMatchingApps(hosts, bot, request.appId, request.source, checkDependency);
  if (apps.length === 0) {
    return {
      ok: false,
      code: "app-not-found",
      reason: `Installed application "${request.appId}" not found`,
      appSupportsCapability: false,
      unavailableCandidates: [],
    };
  }

  const allCandidates: EvaluatedCandidate[] = [];
  for (const app of apps) {
    for (const conn of app.connectors) {
      if (conn.pkg.type === "skill") continue;
      const cap = conn.capabilities.find(c => c.declaration.id === request.capabilityId);
      if (cap) allCandidates.push({ app, conn, cap });
    }
  }
  if (allCandidates.length === 0) {
    return {
      ok: false,
      code: "capability-not-found",
      reason: `Application "${request.appId}" does not declare capability "${request.capabilityId}"`,
      appSupportsCapability: false,
      unavailableCandidates: [],
    };
  }

  // Original session (REL025) or routine (REL012) binding lock MUST always be enforced even when explicit way/connector is also specified.
  if (request.sessionBinding) {
    const binding = request.sessionBinding;
    if (binding.sessionId && sessionRegistryDegraded) {
      return {
        ok: false,
        code: "binding-unavailable",
        bindingDrifted: true,
        reason: `Persisted session binding registry is damaged; re-confirm session "${binding.sessionId}" before continuing`,
        appSupportsCapability: true,
        unavailableCandidates: allCandidates.map(toUnavailableSummary),
      };
    }
    if (request.explicitConnectorId && request.explicitConnectorId !== binding.connectorId) {
      return {
        ok: false,
        code: "binding-unavailable",
        bindingDrifted: true,
        reason: `Explicitly requested connector "${request.explicitConnectorId}" conflicts with pinned session connector "${binding.connectorId}"`,
        appSupportsCapability: true,
        unavailableCandidates: allCandidates.map(toUnavailableSummary),
      };
    }
    const pinnedMatches = allCandidates.filter(c =>
      c.conn.connectorId === binding.connectorId
      && (!request.explicitType || c.conn.pkg.type === request.explicitType),
    );
    if (pinnedMatches.length === 0) {
      return {
        ok: false,
        code: "binding-unavailable",
        bindingDrifted: true,
        reason: request.explicitType
          ? `Explicitly requested way "${request.explicitType}" conflicts with pinned session connector "${binding.connectorId}"`
          : `Pinned connector "${binding.connectorId}" is no longer installed or no longer declares "${request.capabilityId}"`,
        appSupportsCapability: true,
        unavailableCandidates: allCandidates.map(toUnavailableSummary),
      };
    }
    if (!request.source && new Set(pinnedMatches.map(c => c.app.source)).size > 1) {
      return {
        ok: false,
        code: "binding-unavailable",
        bindingDrifted: true,
        reason: `Ambiguous pinned connector "${binding.connectorId}" across public and enterprise sources; specify explicit source`,
        appSupportsCapability: true,
        unavailableCandidates: pinnedMatches.map(toUnavailableSummary),
      };
    }
    const pinned = pinnedMatches[0]!;
    if (binding.sessionId && sessionRegistry) {
      const regKey = `${bot.id}\0${pinned.app.source}\0${pinned.app.appId}\0${binding.sessionId}`;
      const recorded = sessionRegistry.get(regKey);
      if (recorded && (recorded.connectorId !== binding.connectorId
        || recorded.instanceId !== binding.instanceId
        || recorded.accountIdentity !== binding.accountIdentity)) {
        return {
          ok: false,
          code: "binding-unavailable",
          bindingDrifted: true,
          reason: `Session "${binding.sessionId}" is pinned to ${recorded.connectorId} (${recorded.accountIdentity}) and cannot switch`,
          appSupportsCapability: true,
          unavailableCandidates: [toUnavailableSummary(pinned)],
        };
      }
    }
    if (!pinned.cap.availability.available) {
      return {
        ok: false,
        code: "binding-unavailable",
        bindingDrifted: false,
        reason: `Pinned connector "${binding.connectorId}" is unavailable: ${pinned.cap.availability.reason ?? "not ready"}`,
        appSupportsCapability: true,
        unavailableCandidates: [toUnavailableSummary(pinned)],
      };
    }
    if (!pinned.conn.instance
      || pinned.conn.instance.instanceId !== binding.instanceId
      || pinned.conn.instance.accountIdentity !== binding.accountIdentity) {
      return {
        ok: false,
        code: "binding-unavailable",
        bindingDrifted: true,
        reason: `Pinned session/routine account binding (${binding.accountIdentity}) no longer matches active instance`,
        appSupportsCapability: true,
        unavailableCandidates: [toUnavailableSummary(pinned)],
      };
    }
    return {
      ok: true,
      decidedBy: "session-binding",
      selected: toCandidateSummary(pinned, binding.sessionId),
      capability: pinned.cap.declaration,
      routingHints: [],
      competingConnectorIds: [pinned.conn.connectorId],
    };
  }

  // Step 1: Explicit user way/connector request (when no sessionBinding is present).
  if (request.explicitConnectorId || request.explicitType) {
    const matched = allCandidates.filter(c =>
      (!request.explicitConnectorId || c.conn.connectorId === request.explicitConnectorId)
      && (!request.explicitType || c.conn.pkg.type === request.explicitType),
    );
    if (matched.length === 0) {
      return {
        ok: false,
        code: "explicit-unavailable",
        reason: `Explicitly requested way (${request.explicitConnectorId ?? request.explicitType}) does not support capability "${request.capabilityId}"`,
        appSupportsCapability: true,
        unavailableCandidates: allCandidates.map(toUnavailableSummary),
      };
    }
    if (!request.source && new Set(matched.map(c => c.app.source)).size > 1) {
      return {
        ok: false,
        code: "explicit-unavailable",
        reason: `Ambiguous explicit way (${request.explicitConnectorId ?? request.explicitType}) across public and enterprise sources; specify explicit source`,
        appSupportsCapability: true,
        unavailableCandidates: matched.map(toUnavailableSummary),
      };
    }
    const availableMatched = matched.filter(c => c.cap.availability.available);
    if (availableMatched.length === 0) {
      const first = matched[0]!;
      return {
        ok: false,
        code: "explicit-unavailable",
        reason: `Explicitly requested way "${first.conn.connectorId}" is unavailable: ${first.cap.availability.reason ?? "not ready"}`,
        appSupportsCapability: true,
        unavailableCandidates: matched.map(toUnavailableSummary),
      };
    }
    const chosen = [...availableMatched].sort(compareFallbackCandidates)[0]!;
    return {
      ok: true,
      decidedBy: "explicit",
      selected: toCandidateSummary(chosen),
      capability: chosen.cap.declaration,
      routingHints: [],
      competingConnectorIds: [chosen.conn.connectorId],
    };
  }

  // Step 3: Check cross-source ambiguity before availability filtering so unqualified selection matches explicit selection.
  if (!request.source && new Set(allCandidates.map(c => c.app.source)).size > 1) {
    return {
      ok: false,
      code: "no-available-connector",
      reason: `Ambiguous application "${request.appId}" across public and enterprise sources; specify explicit source`,
      appSupportsCapability: true,
      unavailableCandidates: allCandidates.map(toUnavailableSummary),
    };
  }
  const availableCandidates = allCandidates.filter(c => c.cap.availability.available);
  if (availableCandidates.length === 0) {
    const reasons = allCandidates
      .map(c => `${c.conn.connectorId}: ${c.cap.availability.reason ?? "unavailable"}`)
      .join("; ");
    return {
      ok: false,
      code: "no-available-connector",
      reason: `Application "${request.appId}" supports "${request.capabilityId}", but no connector is currently authorized/available (${reasons})`,
      appSupportsCapability: true,
      unavailableCandidates: allCandidates.map(toUnavailableSummary),
    };
  }
  if (availableCandidates.length === 1) {
    const sole = availableCandidates[0]!;
    return {
      ok: true,
      decidedBy: "only-available",
      selected: toCandidateSummary(sole),
      capability: sole.cap.declaration,
      routingHints: [],
      competingConnectorIds: [sole.conn.connectorId],
    };
  }

  // Step 4: User local priority preference (never pre-seeded by package).
  for (const app of apps) {
    const localPriority = priorityStore.getPriority(app.source, app.appId);
    for (const preferredId of localPriority) {
      const hit = availableCandidates.find(c => c.app.source === app.source && c.conn.connectorId === preferredId);
      if (hit) {
        return {
          ok: true,
          decidedBy: "user-priority",
          selected: toCandidateSummary(hit),
          capability: hit.cap.declaration,
          routingHints: [],
          competingConnectorIds: availableCandidates.map(c => c.conn.connectorId),
        };
      }
    }
  }

  // Step 5: Multiple candidates tied -> inject routingHint + narrower-permission / lower-cost host fallback.
  const routingHints = availableCandidates.map(c => ({
    connectorId: c.conn.connectorId,
    type: c.conn.pkg.type,
    ...(c.conn.pkg.routingHint?.trim() ? { routingHint: c.conn.pkg.routingHint.trim() } : {}),
    description: connectorDescription(c.conn),
  }));
  const competingConnectorIds = availableCandidates.map(c => c.conn.connectorId);

  if (request.preferredConnectorId) {
    const picked = availableCandidates.find(c => c.conn.connectorId === request.preferredConnectorId);
    if (picked) {
      return {
        ok: true,
        decidedBy: "routing-hint",
        selected: toCandidateSummary(picked),
        capability: picked.cap.declaration,
        routingHints,
        competingConnectorIds,
      };
    }
  }

  const ordered = [...availableCandidates].sort(compareFallbackCandidates);
  const chosen = ordered[0]!;
  return {
    ok: true,
    decidedBy: "host-fallback",
    selected: toCandidateSummary(chosen),
    capability: chosen.cap.declaration,
    routingHints,
    competingConnectorIds,
  };
}

export type { FailureFallbackDecision, FailureFallbackRequest, RecordedFallbackOrigin };

export function planFailureFallback(
  hosts: readonly AppHost[],
  bot: AppBot,
  request: FailureFallbackRequest,
  priorityStore: AppPriorityStore,
  checkDependency?: (dep: string) => DependencyCheckResult | undefined,
  recordedOrigin?: RecordedFallbackOrigin,
): FailureFallbackDecision {
  return planFailureFallbackWithCompare(
    hosts,
    bot,
    request,
    priorityStore,
    compareFallbackCandidates,
    checkDependency,
    recordedOrigin,
  );
}

export interface LoadedSkillInstruction {
  key: string;
  displayName: string;
  scope: "connector" | "app";
  isCustomCopy: boolean;
  content: string;
}

export interface LoadedCapabilityBundle {
  ok: boolean;
  selectionId?: string;
  selection: CapabilityRouteResult;
  /** Strictly scoped to the selected connector AND the requested capabilityId (zero unauthorized or sibling schemas). */
  tools: ReadonlyArray<McpToolSpec>;
  webActions: readonly WebAction[];
  pages?: string[];
  attachment?: boolean;
  fields?: string[];
  /** Strictly scoped to injectable (available + enabled) managed skills relevant to the selected connector & capability. */
  skills: LoadedSkillInstruction[];
}

export interface LoadSkillRequest {
  source?: "public" | "enterprise";
  appId: string;
  skillId: string;
}

/** Loads a pure-skill or app-level managed Skill on demand without exposing any business connector tools. */
export function loadManagedSkillBundle(
  hosts: readonly AppHost[],
  bot: AppBot,
  request: LoadSkillRequest,
  skillStore: ManagedSkillStore,
  checkDependency?: (dep: string) => DependencyCheckResult | undefined,
): LoadedCapabilityBundle | undefined {
  const matches = skillStore
    .resolveForBot(hosts, bot, checkDependency)
    .filter(sk =>
      sk.scope === "app"
      && sk.tuple.appId === request.appId
      && sk.tuple.skillId === request.skillId
      && (!request.source || sk.tuple.source === request.source),
    );
  if (matches.length === 0) return undefined;
  if (matches.length > 1) {
    return {
      ok: false,
      selection: {
        ok: false,
        code: "skill-unavailable",
        reason: `Ambiguous app skill "${request.skillId}" across public and enterprise sources; specify exact source.`,
        appSupportsCapability: true,
        unavailableCandidates: [],
      },
      tools: [],
      webActions: [],
      skills: [],
    };
  }
  const sk = matches[0]!;
  if (!sk.injectable) {
    return {
      ok: false,
      selection: {
        ok: false,
        code: "skill-unavailable",
        reason: sk.unavailableReason ?? `Managed skill "${sk.displayName}" is disabled or unavailable for this Bot.`,
        appSupportsCapability: true,
        unavailableCandidates: [],
      },
      tools: [],
      webActions: [],
      skills: [],
    };
  }
  return {
    ok: true,
    selection: {
      ok: true,
      decidedBy: "skill-only",
      selected: {
        key: `${sk.tuple.source}:${sk.tuple.appId}:${sk.tuple.skillId}`,
        source: sk.tuple.source,
        appId: sk.tuple.appId,
        connectorId: APP_LEVEL_SKILL_CONNECTOR,
        type: "skill",
        instanceId: "",
        accountIdentity: "",
        accountLabel: "",
        description: sk.description,
        nonReadGrantedCount: 0,
        totalGrantedCount: 0,
      },
      capability: {
        id: sk.tuple.skillId,
        name: sk.displayName,
        description: sk.description,
        operation: "read",
        confirmation: "inherit",
      },
      routingHints: [],
      competingConnectorIds: [],
    },
    tools: [],
    webActions: [],
    skills: [{
      key: sk.key,
      displayName: sk.displayName,
      scope: "app",
      isCustomCopy: sk.isCustomCopy,
      content: sk.content,
    }],
  };
}

/** Step-2 on-demand loader: selects one connector deterministically, then loads ONLY its authorized tools for this capability and effective managed Skills. */
export function loadCapabilityExecutionBundle(
  hosts: readonly AppHost[],
  bot: AppBot,
  request: CapabilityRouteRequest,
  skillStore: ManagedSkillStore,
  priorityStore: AppPriorityStore,
  checkDependency?: (dep: string) => DependencyCheckResult | undefined,
  sessionRegistry?: ReadonlyMap<string, SessionBinding>,
  sessionRegistryDegraded = false,
): LoadedCapabilityBundle {
  const selection = selectConnectorForCapability(
    hosts,
    bot,
    request,
    priorityStore,
    checkDependency,
    sessionRegistry,
    sessionRegistryDegraded,
  );
  if (!selection.ok) {
    if (selection.code === "capability-not-found"
      && !request.explicitConnectorId
      && !request.explicitType
      && !request.sessionBinding) {
      const pureSkillBundle = loadManagedSkillBundle(
        hosts,
        bot,
        { source: request.source, appId: request.appId, skillId: request.capabilityId },
        skillStore,
        checkDependency,
      );
      if (pureSkillBundle) return pureSkillBundle;
    }
    return { ok: false, selection, tools: [], webActions: [], skills: [] };
  }

  const host = hosts.find(h => h.kind === selection.selected.source);
  const inspectedApp = host?.inspectApps(bot, checkDependency).find(a => a.appId === selection.selected.appId);
  const conn = inspectedApp?.connectors.find(c => c.connectorId === selection.selected.connectorId);
  if (!conn || conn.pkg.type === "skill") {
    return {
      ok: false,
      selection: {
        ok: false,
        code: "no-available-connector",
        reason: "Selected connector became unavailable",
        appSupportsCapability: true,
        unavailableCandidates: [],
      },
      tools: [],
      webActions: [],
      skills: [],
    };
  }

  const targetCapSet = new Set([request.capabilityId]);
  const tools = conn.pkg.type === "mcp" ? authorizedMcpTools(conn.pkg, targetCapSet) : [];
  const webActions = conn.pkg.type === "web" ? authorizedWebActions(conn.pkg, targetCapSet) : [];
  const fields = conn.pkg.type === "web" && (webActions.includes("fill") || webActions.includes("submit"))
    ? Object.keys(conn.pkg.config.fields ?? {})
    : undefined;

  const resolvedSkills = skillStore.resolveForBot(hosts, bot, checkDependency);
  const relevantSkills = resolvedSkills
    .filter(sk => {
      if (!sk.injectable) return false;
      if (sk.tuple.source !== selection.selected.source || sk.tuple.appId !== selection.selected.appId) return false;
      if (sk.tuple.connectorId === selection.selected.connectorId) {
        return sk.requiresCapabilities.includes(request.capabilityId)
          || sk.optionalCapabilities.includes(request.capabilityId);
      }
      if (sk.tuple.connectorId === APP_LEVEL_SKILL_CONNECTOR) {
        return sk.requiresCapabilities.length === 0
          || sk.requiresCapabilities.includes(request.capabilityId)
          || sk.optionalCapabilities.includes(request.capabilityId);
      }
      return false;
    })
    .map(sk => ({
      key: sk.key,
      displayName: sk.displayName,
      scope: sk.scope,
      isCustomCopy: sk.isCustomCopy,
      content: sk.content,
    }));

  return {
    ok: true,
    selection,
    tools,
    webActions,
    ...(conn.pkg.type === "web" && conn.pkg.config.network && {
      pages: Object.keys(conn.pkg.config.network.pages ?? {}),
      attachment: !!conn.pkg.config.network.write?.attachment && webActions.includes("submit"),
    }),
    ...(fields ? { fields } : {}),
    skills: relevantSkills,
  };
}
