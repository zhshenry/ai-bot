import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, unlinkSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import {
  botCapabilityGrantSchema,
  connectionInstanceSchema,
  isolatedBrowserProfileKey,
  resolveAccountPermission,
  type AccountPermissionState,
  type BotCapabilityGrant,
  type CapabilityAvailability,
  type CapabilityDeclaration,
  type DependencyCheckResult,
} from "../../shared/app-capabilities.ts";
import { writeFileAtomic } from "../atomic.ts";
import { appEntry, packageCapabilities, packageOrigins, pair, readPair, unpack, type DynamicPackage } from "./app-catalog.ts";
import type { PublicSource } from "./format.ts";
import {
  capabilityPolicyDigest,
  connectorPolicyDigest,
  type McpToolSpec,
  type WebAction,
} from "./legacy-capabilities.ts";

export const legacyApprovalSchema = z.strictObject({
  bot: z.string().min(1),
  account: z.string().max(128),
  write: z.boolean(),
  profile: z.string(),
  instance: z.string(),
});
export type LegacyGrant = z.infer<typeof legacyApprovalSchema>;

export const legacyItemSchema = z.strictObject({
  appId: z.string(),
  name: z.string(),
  type: z.enum(["mcp", "web"]),
  entry: appEntry,
  data: z.string().max(90000),
  enabled: z.boolean(),
  grant: legacyApprovalSchema.optional(),
});

export const legacyStorageSchema = z.strictObject({
  pair,
  installed: z.array(legacyItemSchema).max(128),
  history: z.array(appEntry).max(1024),
});

export const installedItemSchema = z.strictObject({
  appId: z.string(),
  name: z.string(),
  type: z.enum(["mcp", "web", "skill"]),
  entry: appEntry,
  data: z.string().max(90000),
  enabled: z.boolean(),
  connectionState: z.enum(["connected", "logged-out", "expired", "disconnected"]).default("connected"),
});
export type InstalledItem = z.infer<typeof installedItemSchema>;

const storedInstanceSchema = connectionInstanceSchema.extend({
  /** Compatibility profile tag carried over from legacy fixtures or pre-V4 Bot profile IDs. */
  legacyProfile: z.string().max(256).optional(),
});
export type StoredInstance = z.infer<typeof storedInstanceSchema>;

export const v4StorageSchema = z.strictObject({
  storageVersion: z.literal(2),
  catalogVersion: z.union([z.literal(3), z.literal(4)]),
  pair,
  installed: z.array(installedItemSchema).max(128),
  history: z.array(appEntry).max(1024),
  instances: z.record(z.string(), storedInstanceSchema),
  defaultInstanceByConnector: z.record(z.string(), z.string()),
  grants: z.record(z.string(), botCapabilityGrantSchema),
});
export type V4StorageState = z.infer<typeof v4StorageSchema>;

const BROWSER_PROFILE_KEY_RE = /^(bot|shared|temp|mychrome|cdp):[A-Za-z0-9._:@-]{1,200}$/;

export function grantKey(botId: string, connectorId: string): string {
  return `${botId}:${connectorId}`;
}

export function isInstanceAccessibleToBot(
  inst: StoredInstance,
  bot: { id: string; restricted?: boolean },
): boolean {
  if (bot.restricted && inst.allowSharedPersonalBots) return false;
  if (!inst.allowSharedPersonalBots && inst.ownerBotId && inst.ownerBotId !== bot.id) return false;
  return true;
}

/**
 * Unified confirmation target validator shared by BOTH `setBotCapabilities` and `manage("authorize")`.
 * Prevents stale upgrade confirmations from recreating disconnected grants, silently reactivating
 * expired accounts, targeting a switched account, or replaying non-pending capability IDs.
 */
export function assertPendingConfirmationTarget(params: {
  state: V4StorageState;
  connectorId: string;
  bot: { id: string; restricted?: boolean };
  caps: readonly CapabilityDeclaration[];
  desired: Readonly<Record<string, boolean>>;
  existing?: BotCapabilityGrant;
  confirmNew?: boolean;
  confirmedCapabilityIds?: readonly string[];
  confirmedInstanceId?: string;
}): void {
  const { state, connectorId, bot, caps, desired, existing, confirmNew, confirmedCapabilityIds, confirmedInstanceId } = params;
  const isConfirming = confirmNew === true || confirmedCapabilityIds !== undefined;
  if (!isConfirming) return;

  if (!existing || existing.suspended) {
    throw Error("Confirmation target grant no longer exists or is suspended; reconnect before confirming");
  }
  if (!confirmedInstanceId || confirmedInstanceId !== existing.instanceId) {
    throw Error("Confirmation target instanceId does not match current bound account");
  }
  const inst = state.instances[existing.instanceId];
  if (!inst || inst.connectorId !== connectorId || inst.status !== "valid" || !isInstanceAccessibleToBot(inst, bot)) {
    throw Error("Confirmation target account is expired or unavailable; sign in again before confirming");
  }

  const capIds = new Set(caps.map(c => c.id));
  const knownSet = new Set(existing.knownCapabilityIds);
  if (confirmedCapabilityIds !== undefined) {
    for (const cid of confirmedCapabilityIds) {
      if (!capIds.has(cid) || knownSet.has(cid)) {
        throw Error(`Capability is no longer pending confirmation: ${cid}`);
      }
    }
    return;
  }
  const confirmsAnyPending = caps.some(cap => desired[cap.id] === true && !knownSet.has(cap.id));
  if (!confirmsAnyPending) {
    throw Error("No pending capability requires confirmation");
  }
}

/**
 * Shared single-source capability snapshot & confirmation evaluator used by both
 * B+ `setBotCapabilities` and legacy `manage("authorize")` so no entry point can
 * bypass newly-added or expanded capability confirmation.
 * Confirming one capability never clears pending status for other unconfirmed capabilities.
 */
export function computeGrantSnapshot(params: {
  caps: readonly CapabilityDeclaration[];
  desired: Readonly<Record<string, boolean>>;
  existing?: BotCapabilityGrant;
  inst: StoredInstance;
  restricted: boolean;
  confirmNew?: boolean;
  confirmedCapabilityIds?: readonly string[];
  confirmedInstanceId?: string;
}): { capabilities: Record<string, boolean>; knownCapabilityIds: string[]; revokedAny: boolean } {
  const { caps, desired, existing, inst, restricted, confirmNew, confirmedCapabilityIds, confirmedInstanceId } = params;
  const nextCaps: Record<string, boolean> = { ...existing?.capabilities };
  const knownSet = new Set(existing?.knownCapabilityIds ?? []);
  const isFirstOnboarding = !existing;
  const confirmedSet = confirmedCapabilityIds !== undefined
    ? new Set(confirmedCapabilityIds)
    : confirmNew === true
      ? new Set(Object.entries(desired).filter(([, v]) => v === true).map(([k]) => k))
      : new Set<string>();
  let revokedAny = false;

  for (const cap of caps) {
    if (Object.prototype.hasOwnProperty.call(desired, cap.id)) {
      const wanted = desired[cap.id] === true;
      const isUnconfirmed = !isFirstOnboarding && !knownSet.has(cap.id);
      const isConfirmed = confirmedSet.has(cap.id);
      if (wanted && isUnconfirmed) {
        if (!isConfirmed) {
          throw Error(`New or expanded capability requires explicit confirmation: ${cap.id}`);
        }
        if (!confirmedInstanceId || confirmedInstanceId !== inst.instanceId) {
          throw Error(`New or expanded capability confirmation requires matching instanceId: ${cap.id}`);
        }
      }
      const accPerm = resolveAccountPermission(inst, cap);
      const effective = wanted && accPerm !== "denied" && (!restricted || cap.operation === "read");
      if (nextCaps[cap.id] === true && !effective) revokedAny = true;
      nextCaps[cap.id] = effective;
      if (isFirstOnboarding || (wanted && isConfirmed && effective)) knownSet.add(cap.id);
    } else if (isFirstOnboarding) {
      nextCaps[cap.id] = false;
      knownSet.add(cap.id);
    }
  }
  return { capabilities: nextCaps, knownCapabilityIds: [...knownSet], revokedAny };
}

export function hasRealWebAccount(inst: StoredInstance | undefined): boolean {
  return Boolean(inst && inst.accountIdentity.trim() && inst.accountIdentity !== "default");
}

/**
 * Resolves the target ConnectionInstance for B+ `setBotCapabilities`:
 * - Locked existing instances never silently drift to default or spawn replacements on expiry.
 * - Web connectors require an explicit bound account identity (never synthesize "default").
 */
export function resolveBPlusInstance(params: {
  state: V4StorageState;
  kind: "public" | "enterprise";
  connectorId: string;
  pkgType: DynamicPackage["type"];
  bot: { id: string; profile: string; restricted?: boolean };
  existing?: BotCapabilityGrant;
  requestedInstanceId?: string;
  confirmAccountSwitch?: boolean;
}): { instanceId: string; instances: Record<string, StoredInstance>; defaults: Record<string, string> } {
  const { state, kind, connectorId, pkgType, bot, existing, requestedInstanceId, confirmAccountSwitch } = params;
  const nextInstances = { ...state.instances };
  const nextDefaults = { ...state.defaultInstanceByConnector };
  const isWeb = pkgType === "web";
  let instanceId: string | undefined;

  if (requestedInstanceId !== undefined) {
    const explicit = nextInstances[requestedInstanceId];
    if (!explicit || explicit.connectorId !== connectorId || explicit.status !== "valid") {
      throw Error("Unknown or invalid instance");
    }
    if (!isInstanceAccessibleToBot(explicit, bot)) throw Error("Instance is not accessible to this Bot");
    if (isWeb && !hasRealWebAccount(explicit)) throw Error("Web connector requires an explicit account identity");
    if (existing && explicit.instanceId !== existing.instanceId && confirmAccountSwitch !== true) {
      throw Error("Switching bound account requires explicit confirmation");
    }
    instanceId = explicit.instanceId;
  } else if (existing) {
    const existingInst = nextInstances[existing.instanceId];
    if (!existingInst || existingInst.connectorId !== connectorId) {
      throw Error("Bound account instance is missing; explicitly rebind to a valid account");
    }
    if (existingInst.status !== "valid") {
      throw Error("Bound account instance is expired; sign in again or explicitly rebind to another account");
    }
    if (!isInstanceAccessibleToBot(existingInst, bot)) throw Error("Bound account instance is not accessible to this Bot");
    if (isWeb && !hasRealWebAccount(existingInst)) throw Error("Web connector requires an explicit account identity");
    instanceId = existingInst.instanceId;
  } else {
    const defaultId = state.defaultInstanceByConnector[connectorId];
    const defaultInst = defaultId ? nextInstances[defaultId] : undefined;
    if (defaultInst && defaultInst.connectorId === connectorId && defaultInst.status === "valid"
      && isInstanceAccessibleToBot(defaultInst, bot) && (!isWeb || hasRealWebAccount(defaultInst))) {
      instanceId = defaultInst.instanceId;
    }
  }

  if (!instanceId) {
    if (isWeb) {
      throw Error("Web connector requires binding an explicit account identity before authorizing capabilities");
    }
    const createdId = randomUUID();
    nextInstances[createdId] = {
      instanceId: createdId,
      connectorId,
      source: kind,
      accountIdentity: "default",
      accountLabel: "Default account",
      allowSharedPersonalBots: false,
      authorizationRevision: randomUUID(),
      connectionEpoch: 1,
      status: "valid",
      createdAt: Date.now(),
    };
    instanceId = createdId;
    if (!nextDefaults[connectorId]) nextDefaults[connectorId] = createdId;
  }

  return { instanceId, instances: nextInstances, defaults: nextDefaults };
}

/**
 * Resolves the ConnectionInstance for legacy `manage("authorize")` so re-authorizing an existing
 * account (even after expiry) always reuses the original instance and preserves Vault credentials,
 * readOnly ceilings, accountPermissions, and browser partitions instead of minting an unrestricted copy.
 */
export function resolveLegacyAuthorizeInstance(params: {
  state: V4StorageState;
  kind: "public" | "enterprise";
  connectorId: string;
  isWeb: boolean;
  bot: { id: string; profile: string; restricted?: boolean };
  account: string;
  existingGrant?: BotCapabilityGrant;
}): { instanceId: string; instances: Record<string, StoredInstance>; defaults: Record<string, string> } {
  const { state, kind, connectorId, isWeb, bot, account, existingGrant } = params;
  const rawAccount = account.trim();
  const nextInstances = { ...state.instances };
  const nextDefaults = { ...state.defaultInstanceByConnector };

  const reactivate = (inst: StoredInstance): StoredInstance => (
    inst.status === "valid"
      ? inst
      : { ...inst, status: "valid", connectionEpoch: inst.connectionEpoch + 1, authorizationRevision: randomUUID() }
  );

  const existingInst = existingGrant ? nextInstances[existingGrant.instanceId] : undefined;

  // Empty account on an already-bound connector stays strictly locked to the bound instance
  // (never silently minting "default" or replacing a Vault/readOnly bound account).
  if (existingGrant && !rawAccount) {
    if (!existingInst || existingInst.connectorId !== connectorId || !isInstanceAccessibleToBot(existingInst, bot)) {
      throw Error("Bound account instance is missing; explicitly rebind to a valid account");
    }
    if (existingInst.status !== "valid") {
      throw Error("Bound account instance is expired; sign in again or explicitly rebind to another account");
    }
    return { instanceId: existingInst.instanceId, instances: nextInstances, defaults: nextDefaults };
  }

  const targetAccount = rawAccount || "default";
  if (existingInst && existingInst.connectorId === connectorId
    && isInstanceAccessibleToBot(existingInst, bot)
    && existingInst.accountIdentity === targetAccount) {
    nextInstances[existingInst.instanceId] = reactivate(existingInst);
    return { instanceId: existingInst.instanceId, instances: nextInstances, defaults: nextDefaults };
  }

  // First-time empty-account authorization prefers a valid accessible default instance if configured.
  if (!existingGrant && !rawAccount) {
    const defaultId = nextDefaults[connectorId];
    const defaultInst = defaultId ? nextInstances[defaultId] : undefined;
    if (defaultInst && defaultInst.connectorId === connectorId && defaultInst.status === "valid"
      && isInstanceAccessibleToBot(defaultInst, bot) && (!isWeb || hasRealWebAccount(defaultInst))) {
      return { instanceId: defaultInst.instanceId, instances: nextInstances, defaults: nextDefaults };
    }
  }

  // Reuse an existing accessible instance with the same account identity (preserving Vault readOnly / partitions).
  const matching = Object.values(nextInstances)
    .filter(inst => inst.connectorId === connectorId && inst.accountIdentity === targetAccount && isInstanceAccessibleToBot(inst, bot))
    .sort((a, b) => Number(b.ownerBotId === bot.id) - Number(a.ownerBotId === bot.id))[0];
  if (matching) {
    nextInstances[matching.instanceId] = reactivate(matching);
    return { instanceId: matching.instanceId, instances: nextInstances, defaults: nextDefaults };
  }

  const instanceId = randomUUID();
  const browserProfileId = isWeb ? isolatedBrowserProfileKey(bot.id, connectorId, instanceId) : undefined;
  nextInstances[instanceId] = {
    instanceId,
    connectorId,
    source: kind,
    accountIdentity: targetAccount,
    accountLabel: rawAccount || "Default account",
    ...(browserProfileId ? { browserProfileId } : {}),
    ...(isWeb ? { ownerBotId: bot.id } : {}),
    ...(bot.profile ? { legacyProfile: bot.profile } : {}),
    allowSharedPersonalBots: false,
    authorizationRevision: randomUUID(),
    connectionEpoch: 1,
    status: "valid",
    createdAt: Date.now(),
  };
  if (!nextDefaults[connectorId]) nextDefaults[connectorId] = instanceId;
  return { instanceId, instances: nextInstances, defaults: nextDefaults };
}

export function buildPolicyDigests(
  source: "public" | "enterprise",
  pkg: DynamicPackage,
): { caps: CapabilityDeclaration[]; capDigests: Record<string, string>; connDigest: string } {
  const caps = packageCapabilities(pkg);
  const capDigests: Record<string, string> = {};
  for (const cap of caps) capDigests[cap.id] = capabilityPolicyDigest(cap);
  const serviceUrl = pkg.type === "skill" ? "" : pkg.type === "web" && pkg.config.network
    ? JSON.stringify([pkg.config, pkg.origins]) : pkg.config.url;
  const connDigest = connectorPolicyDigest(source, packageOrigins(pkg), pkg.accountScope ?? "personal", serviceUrl);
  return { caps, capDigests, connDigest };
}

/**
 * Migrates a legacy V3 storage object into V4 storageVersion=2.
 * Strictly bounds migrated capabilities to what the installed old package actually declared
 * so old write=true grants can never auto-authorize capabilities added in newer versions.
 */
export function migrateLegacyStorage(
  raw: z.infer<typeof legacyStorageSchema>,
  source: PublicSource,
): V4StorageState {
  const kind = source.kind ?? "public";
  const parsedPair = readPair(raw.pair, source);
  const instances: Record<string, StoredInstance> = {};
  const defaultInstanceByConnector: Record<string, string> = {};
  const grants: Record<string, BotCapabilityGrant> = {};
  const installed: InstalledItem[] = [];
  const now = Date.now();

  for (const record of raw.installed) {
    const pkg = unpack(Buffer.from(record.data, "base64"), record.entry, source);
    installed.push({
      appId: record.appId,
      name: record.name,
      type: pkg.type,
      entry: record.entry,
      data: record.data,
      enabled: record.enabled,
      connectionState: "connected",
    });

    if (!record.grant) continue;
    const oldGrant = record.grant;
    const { caps, capDigests, connDigest } = buildPolicyDigests(kind, pkg);
    const instanceId = `migrated-${record.entry.id}-${oldGrant.instance.slice(0, 12)}`;
    const isWeb = pkg.type === "web";
    const preserveLegacyProfile = isWeb && BROWSER_PROFILE_KEY_RE.test(oldGrant.profile);
    const browserProfileId = isWeb
      ? (preserveLegacyProfile ? oldGrant.profile : isolatedBrowserProfileKey(oldGrant.bot, record.entry.id, instanceId))
      : undefined;

    const inst: StoredInstance = {
      instanceId,
      connectorId: record.entry.id,
      source: kind,
      accountIdentity: oldGrant.account || "default",
      accountLabel: oldGrant.account || "Default account",
      ...(browserProfileId ? { browserProfileId } : {}),
      ...(isWeb ? { ownerBotId: oldGrant.bot, legacyProfileMigrated: preserveLegacyProfile } : {}),
      ...(oldGrant.profile ? { legacyProfile: oldGrant.profile } : {}),
      allowSharedPersonalBots: false,
      authorizationRevision: oldGrant.instance,
      connectionEpoch: 1,
      status: "valid",
      createdAt: now,
    };
    instances[instanceId] = inst;
    defaultInstanceByConnector[record.entry.id] = instanceId;

    const capabilities: Record<string, boolean> = {};
    for (const cap of caps) {
      // Strictly derived from installed old version's actual declared capabilities.
      capabilities[cap.id] = cap.operation === "read" ? true : oldGrant.write === true;
    }
    grants[grantKey(oldGrant.bot, record.entry.id)] = {
      grantInstance: oldGrant.instance,
      botId: oldGrant.bot,
      connectorId: record.entry.id,
      instanceId,
      capabilities,
      knownCapabilityIds: caps.map(c => c.id),
      capabilityPolicyDigests: capDigests,
      connectorPolicyDigest: connDigest,
      suspended: !record.enabled,
      grantedAt: now,
    };
  }

  return v4StorageSchema.parse({
    storageVersion: 2,
    catalogVersion: parsedPair.schema,
    pair: raw.pair,
    installed,
    history: raw.history,
    instances,
    defaultInstanceByConnector,
    grants,
  });
}

export interface LoadStorageResult {
  state: V4StorageState;
  catalog: ReturnType<typeof readPair>;
  migrated: boolean;
  recoveredFromBackup: boolean;
}

/**
 * Loads V4 storage from disk, migrating legacy V3 files atomically with backup & crash recovery.
 * Repeated loads on already-migrated V4 files are strictly idempotent.
 */
export function loadAndMigrateAppHostState(path: string, source: PublicSource): LoadStorageResult | undefined {
  const backupPath = `${path}.v3-backup`;
  const hasMain = existsSync(path);
  const hasBackup = existsSync(backupPath);
  if (!hasMain && !hasBackup) return undefined;

  const parseRaw = (rawText: string) => {
    const parsed = JSON.parse(rawText) as { storageVersion?: unknown };
    if (parsed && typeof parsed === "object" && parsed.storageVersion === 2) {
      const v4 = v4StorageSchema.parse(parsed);
      const catalog = readPair(v4.pair, source);
      for (const record of v4.installed) unpack(Buffer.from(record.data, "base64"), record.entry, source);
      return { kind: "v4" as const, state: v4, catalog };
    }
    const legacy = legacyStorageSchema.parse(parsed);
    const catalog = readPair(legacy.pair, source);
    for (const record of legacy.installed) unpack(Buffer.from(record.data, "base64"), record.entry, source);
    return { kind: "v3" as const, legacy, catalog };
  };

  let loaded: ReturnType<typeof parseRaw> | undefined;
  let recoveredFromBackup = false;
  if (hasMain) {
    try {
      loaded = parseRaw(readFileSync(path, "utf8"));
    } catch (mainError) {
      if (!hasBackup) throw mainError;
      loaded = parseRaw(readFileSync(backupPath, "utf8"));
      recoveredFromBackup = true;
    }
  } else if (hasBackup) {
    loaded = parseRaw(readFileSync(backupPath, "utf8"));
    recoveredFromBackup = true;
  }

  if (!loaded) return undefined;

  if (loaded.kind === "v4") {
    if (hasBackup) {
      try { unlinkSync(backupPath); } catch {}
    }
    return { state: loaded.state, catalog: loaded.catalog, migrated: false, recoveredFromBackup };
  }

  // Persist a durable V3 backup BEFORE atomically replacing the main file so an interrupted write recovers cleanly.
  mkdirSync(dirname(path), { recursive: true });
  if (!hasBackup && hasMain) {
    writeFileAtomic(backupPath, readFileSync(path, "utf8"), { mode: 0o600 });
  }
  const migratedState = migrateLegacyStorage(loaded.legacy, source);
  writeFileAtomic(path, JSON.stringify(migratedState), { mode: 0o600 });
  try { unlinkSync(backupPath); } catch {}
  return { state: migratedState, catalog: loaded.catalog, migrated: true, recoveredFromBackup };
}

export interface UpgradeReconcileResult {
  botId: string;
  preserved: string[];
  needsReReview: string[];
  newlyAdded: string[];
}

/**
 * Reconciles all Bot grants for one upgraded connector using per-capability policy digests.
 * - Compatible patch (same digests): preserves grantInstance, authorizationRevision, and all granted capabilities.
 * - New capability: defaults false and stays out of knownCapabilityIds for explicit user review.
 * - Expanded capability (digest changed) or connector origin change: revokes ONLY affected capabilities.
 */
export function reconcileConnectorUpgrade(
  state: V4StorageState,
  connectorId: string,
  nextPkg: DynamicPackage,
  source: "public" | "enterprise",
): UpgradeReconcileResult[] {
  const { caps, capDigests, connDigest } = buildPolicyDigests(source, nextPkg);
  const results: UpgradeReconcileResult[] = [];

  // Bump connectionEpoch across instances of the upgraded connector so any in-flight handle or approval is invalidated.
  for (const [iid, inst] of Object.entries(state.instances)) {
    if (inst.connectorId === connectorId) {
      state.instances[iid] = { ...inst, connectionEpoch: inst.connectionEpoch + 1 };
    }
  }

  for (const grant of Object.values(state.grants)) {
    if (grant.connectorId !== connectorId) continue;
    const inst = state.instances[grant.instanceId];
    const connChanged = grant.connectorPolicyDigest !== connDigest;
    const preserved: string[] = [];
    const needsReReview: string[] = [];
    const newlyAdded: string[] = [];
    let revokedAny = false;

    const nextCapIds = new Set(caps.map(c => c.id));
    for (const oldId of Object.keys(grant.capabilities)) {
      if (!nextCapIds.has(oldId)) {
        if (grant.capabilities[oldId]) revokedAny = true;
        delete grant.capabilities[oldId];
        delete grant.capabilityPolicyDigests[oldId];
      }
    }
    const nextKnown = new Set(grant.knownCapabilityIds.filter(id => nextCapIds.has(id)));

    for (const cap of caps) {
      const nextDigest = capDigests[cap.id]!;
      const wasKnown = nextKnown.has(cap.id);
      const wasGranted = grant.capabilities[cap.id] === true;
      const accPerm = resolveAccountPermission(inst, cap);
      const digestChanged = connChanged || grant.capabilityPolicyDigests[cap.id] !== nextDigest;

      if (!wasKnown) {
        // Newly added capability NEVER auto-grants and stays out of knownCapabilityIds until confirmed.
        grant.capabilities[cap.id] = false;
        newlyAdded.push(cap.id);
      } else if (digestChanged) {
        // Expanded or origin-changed capability requires explicit re-confirmation before re-enabling.
        nextKnown.delete(cap.id);
        if (wasGranted) {
          grant.capabilities[cap.id] = false;
          revokedAny = true;
          needsReReview.push(cap.id);
        }
      } else if (wasGranted) {
        if (accPerm === "denied") {
          grant.capabilities[cap.id] = false;
          revokedAny = true;
          needsReReview.push(cap.id);
        } else {
          preserved.push(cap.id);
        }
      }
      grant.capabilityPolicyDigests[cap.id] = nextDigest;
    }

    grant.knownCapabilityIds = [...nextKnown];
    grant.connectorPolicyDigest = connDigest;
    if (revokedAny) grant.grantInstance = randomUUID();
    results.push({ botId: grant.botId, preserved, needsReReview, newlyAdded });
  }
  return results;
}

export interface AppBot { id: string; name?: string; profile: string; restricted?: boolean }

export interface ActiveApp {
  key: string;
  pkg: DynamicPackage;
  packageSha256: string;
  grant: LegacyGrant;
  botGrant: BotCapabilityGrant;
  instance: StoredInstance;
  authorizedCapabilities: string[];
  authorizedTools: ReadonlyArray<McpToolSpec>;
  authorizedWebActions: readonly WebAction[];
  browserProfileId?: string;
  canInvoke(tool: string): boolean;
  valid(): boolean;
}

/** Prevents two installed skill packages in the same application from sharing one app-level skillId. */
export function assertNoDuplicateInstalledAppSkill(
  installed: readonly InstalledItem[],
  appId: string,
  incomingPkg: DynamicPackage,
  loadPkg: (item: InstalledItem) => DynamicPackage | undefined,
): void {
  if (incomingPkg.type !== "skill") return;
  for (const item of installed) {
    if (item.appId !== appId || item.entry.id === incomingPkg.id) continue;
    const other = loadPkg(item);
    if (other?.type === "skill" && other.config.skillId === incomingPkg.config.skillId) {
      throw Error(`Duplicate app-level skillId "${incomingPkg.config.skillId}" in application "${appId}"`);
    }
  }
}

export interface CreateInstanceOptions {
  accountIdentity: string;
  accountLabel?: string;
  vaultCredentialId?: string;
  readOnly?: boolean;
  accountPermissions?: Record<string, AccountPermissionState>;
  ownerBotId?: string;
  shared?: boolean;
  legacyProfile?: string;
}

export interface SetBotCapabilitiesOptions {
  capabilities: Record<string, boolean>;
  instanceId?: string;
  restricted?: boolean;
  confirmNew?: boolean;
  /** Exact capability IDs confirmed in this action; confirming one never clears other pending capabilities. */
  confirmedCapabilityIds?: readonly string[];
  confirmAccountSwitch?: boolean;
}

export type DependencyChecker = (
  dep: string,
  context: { bot: AppBot; connectorId: string; pkg: DynamicPackage },
) => DependencyCheckResult | undefined;

export interface AppHostOptions {
  enhancedWeb?: () => boolean;
  lookupLogin?: (id: string) => import("../../shared/logins.ts").LoginSummary | undefined;
  checkDependency?: DependencyChecker;
}

export function defaultDependencyCheck(
  dep: string,
  context: { bot: AppBot; connectorId: string; pkg: DynamicPackage },
): DependencyCheckResult | undefined {
  if (dep === "browser") {
    return context.bot.profile ? { ok: true } : { ok: false, reason: "Built-in browser unavailable for this Bot" };
  }
  // Unrecognized runtime dependencies fail closed in evaluateCapabilityAvailability.
  return undefined;
}

export interface InspectedCapability {
  declaration: CapabilityDeclaration;
  availability: CapabilityAvailability;
}

export interface InspectedConnector {
  key: string;
  source: "public" | "enterprise";
  appId: string;
  connectorId: string;
  type: DynamicPackage["type"];
  version: string;
  digest: string;
  pkg: DynamicPackage;
  installState: "installed";
  enabled: boolean;
  connectionState: InstalledItem["connectionState"];
  revoked: boolean;
  allowed: boolean;
  usable: boolean;
  instance?: StoredInstance;
  grant?: BotCapabilityGrant;
  capabilities: InspectedCapability[];
}

export interface InspectedApp {
  source: "public" | "enterprise";
  appId: string;
  name: string;
  description: string;
  category: string;
  connectors: InspectedConnector[];
}

export function buildInspectedApps(params: {
  source: "public" | "enterprise";
  state: V4StorageState | undefined;
  catalogApps: ReadonlyArray<{ id: string; name: string; description: string; category: string }>;
  bot: AppBot;
  loadPkg: (item: InstalledItem) => DynamicPackage | undefined;
  isAllowed: (pkg: DynamicPackage) => boolean;
  isUsable: (id: string) => boolean;
  evalCap: (item: InstalledItem, pkg: DynamicPackage, cap: CapabilityDeclaration) => CapabilityAvailability;
}): InspectedApp[] {
  const { source, state, catalogApps, bot, loadPkg, isAllowed, isUsable, evalCap } = params;
  if (!state) return [];
  const byApp = new Map<string, InspectedApp>();
  const metaById = new Map(catalogApps.map(app => [app.id, app]));
  for (const item of state.installed) {
    const pkg = loadPkg(item);
    if (!pkg) continue;
    const meta = metaById.get(item.appId);
    let app = byApp.get(item.appId);
    if (!app) {
      app = {
        source,
        appId: item.appId,
        name: meta?.name ?? item.name,
        description: meta?.description ?? "",
        category: meta?.category ?? "other",
        connectors: [],
      };
      byApp.set(item.appId, app);
    }
    const grant = state.grants[grantKey(bot.id, item.entry.id)];
    const rawInst = grant ? state.instances[grant.instanceId] : undefined;
    const instance = rawInst && isInstanceAccessibleToBot(rawInst, bot) ? rawInst : undefined;
    const capabilities = packageCapabilities(pkg).map(declaration => ({
      declaration,
      availability: evalCap(item, pkg, declaration),
    }));
    app.connectors.push({
      key: `${source}:${pkg.id}`,
      source,
      appId: item.appId,
      connectorId: pkg.id,
      type: pkg.type,
      version: item.entry.version,
      digest: item.entry.sha256,
      pkg,
      installState: "installed",
      enabled: item.enabled,
      connectionState: item.connectionState,
      revoked: false,
      allowed: isAllowed(pkg),
      usable: isUsable(item.entry.id),
      instance,
      grant,
      capabilities,
    });
  }
  return [...byApp.values()];
}
