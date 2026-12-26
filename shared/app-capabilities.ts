import { z } from "zod";

const capabilityId = z.string().regex(/^[a-z][a-z0-9._-]{0,63}$/);
const toolName = z.string().regex(/^[a-zA-Z][a-zA-Z0-9._:-]{0,63}$/);
const safeId = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);

/** Risk classification aligned with host approval policy. */
export const capabilityOperationSchema = z.enum(["read", "write", "outbound", "transaction"]);
export type CapabilityOperation = z.infer<typeof capabilityOperationSchema>;

/** Approval requirement layered above Bot approval mode; connectors cannot downgrade host protection. */
export const confirmationPolicySchema = z.enum(["inherit", "required", "always"]);
export type ConfirmationPolicy = z.infer<typeof confirmationPolicySchema>;

/** Optional connector-reported or Vault-enforced account permission upper bound. */
export const accountPermissionStateSchema = z.enum(["allowed", "denied", "unknown"]);
export type AccountPermissionState = z.infer<typeof accountPermissionStateSchema>;

/** Package installation lifecycle axis. */
export const connectorInstallStateSchema = z.enum(["uninstalled", "installed", "builtin"]);
export type ConnectorInstallState = z.infer<typeof connectorInstallStateSchema>;

/** Account/session connectivity axis. */
export const connectorConnectionStateSchema = z.enum(["connected", "logged-out", "expired", "disconnected"]);
export type ConnectorConnectionState = z.infer<typeof connectorConnectionStateSchema>;

/** Atomic business capability declared by a connector package or host legacy mapping. */
export const capabilityDeclarationSchema = z.strictObject({
  id: capabilityId,
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(500),
  operation: capabilityOperationSchema,
  confirmation: confirmationPolicySchema.default("inherit"),
  tools: z.array(toolName).max(32).optional(),
  endpoints: z.array(z.string().trim().min(1).max(256)).max(32).optional(),
  actions: z.array(z.string().trim().min(1).max(64)).max(32).optional(),
  parameterScope: z.string().max(500).optional(),
  resourceScope: z.string().max(500).optional(),
  runtimeDependencies: z.array(z.string().trim().min(1).max(80)).max(16).optional(),
});
export type CapabilityDeclaration = z.infer<typeof capabilityDeclarationSchema>;

/** Managed skill attached to a specific connector and gated by required business capabilities. */
export const attachedSkillDeclarationSchema = z.strictObject({
  id: safeId,
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(500),
  path: z.string().trim().min(1).max(256),
  requiresCapabilities: z.array(capabilityId).min(1).max(16),
  optionalCapabilities: z.array(capabilityId).max(16).optional(),
  content: z.string().min(1).max(32768).optional(),
});
export type AttachedSkillDeclaration = z.infer<typeof attachedSkillDeclarationSchema>;

/** Bound account / browser partition instance for one connector. */
export const connectionInstanceSchema = z.strictObject({
  instanceId: z.string().min(1).max(128),
  connectorId: safeId,
  source: z.enum(["public", "enterprise"]),
  accountIdentity: z.string().max(128),
  accountLabel: z.string().max(160),
  vaultCredentialId: z.string().max(128).optional(),
  readOnly: z.boolean().optional(),
  accountPermissions: z.record(capabilityId, accountPermissionStateSchema).optional(),
  browserProfileId: z.string().regex(/^(bot|shared|temp|mychrome|cdp):[A-Za-z0-9._:@-]{1,200}$/).optional(),
  ownerBotId: z.string().min(1).max(128).optional(),
  legacyProfileMigrated: z.boolean().optional(),
  allowSharedPersonalBots: z.boolean(),
  authorizationRevision: z.string().min(1).max(128),
  connectionEpoch: z.int().nonnegative(),
  status: z.enum(["valid", "expired"]),
  createdAt: z.int().nonnegative(),
});
export type ConnectionInstance = z.infer<typeof connectionInstanceSchema>;

/** Explicit per-(Bot, connector) capability grant snapshot locked to a single ConnectionInstance. */
export const botCapabilityGrantSchema = z.strictObject({
  grantInstance: z.string().min(1).max(128),
  botId: z.string().min(1).max(128),
  connectorId: safeId,
  instanceId: z.string().min(1).max(128),
  capabilities: z.record(capabilityId, z.boolean()),
  knownCapabilityIds: z.array(capabilityId).max(64),
  capabilityPolicyDigests: z.record(capabilityId, z.string().regex(/^[a-f0-9]{64}$/)),
  connectorPolicyDigest: z.string().regex(/^[a-f0-9]{64}$/),
  suspended: z.boolean(),
  grantedAt: z.int().nonnegative(),
});
export type BotCapabilityGrant = z.infer<typeof botCapabilityGrantSchema>;

/** Unified runtime availability verdict shared across catalog, detail, skills, routing, approvals, and routines. */
export interface CapabilityAvailability {
  installed: boolean;
  enabled: boolean;
  connected: boolean;
  accountPermission: AccountPermissionState;
  authorized: boolean;
  dependenciesReady: boolean;
  available: boolean;
  reason?: string;
}

export interface DependencyCheckResult {
  ok: boolean;
  reason?: string;
}

export interface EvaluateCapabilityInput {
  installState: ConnectorInstallState;
  enabled: boolean;
  revoked?: boolean;
  connectionState: ConnectorConnectionState;
  capability: Pick<CapabilityDeclaration, "id" | "operation" | "runtimeDependencies">;
  connectorDependencies?: readonly string[];
  instance?: Pick<ConnectionInstance, "status" | "readOnly" | "accountPermissions" | "accountLabel">;
  grant?: Pick<BotCapabilityGrant, "capabilities" | "suspended">;
  botRestricted?: boolean;
  checkDependency?: (dep: string) => DependencyCheckResult | undefined;
}

export function canonicalJson(value: unknown): string {
  const normalize = (input: unknown): unknown => {
    if (Array.isArray(input)) return input.map(normalize);
    if (input !== null && typeof input === "object") {
      const record = input as Record<string, unknown>;
      return Object.fromEntries(
        Object.keys(record).sort().filter(k => record[k] !== undefined).map(k => [k, normalize(record[k])]),
      );
    }
    return input;
  };
  return JSON.stringify(normalize(value));
}

function sanitizeKeySegment(raw: string, maxLen: number): string {
  const cleaned = raw.replace(/[^A-Za-z0-9._-]/g, "_").replace(/^_+|_+$/g, "") || "default";
  return cleaned.slice(0, maxLen);
}

/** Distinct per-(Bot, connector, instance) browser partition key supporting multiple accounts per Bot & app. */
export function isolatedBrowserProfileKey(botId: string, connectorId: string, instanceId: string): string {
  const botSeg = sanitizeKeySegment(botId, 48);
  const connSeg = sanitizeKeySegment(connectorId, 48);
  const instSeg = sanitizeKeySegment(instanceId, 64);
  return `bot:${botSeg}:${connSeg}:${instSeg}`;
}

/** Explicit opt-in shared browser partition key for personal Bots sharing one account login. */
export function sharedBrowserProfileKey(connectorId: string, accountHash: string): string {
  const connSeg = sanitizeKeySegment(connectorId, 48);
  const hashSeg = sanitizeKeySegment(accountHash, 48);
  return `shared:${connSeg}:${hashSeg}`;
}

/** Strict precedence: Vault readOnly limit > explicit connector accountPermissions > unknown. */
export function resolveAccountPermission(
  instance: Pick<ConnectionInstance, "readOnly" | "accountPermissions"> | undefined,
  capability: Pick<CapabilityDeclaration, "id" | "operation">,
): AccountPermissionState {
  if (!instance) return "unknown";
  if (instance.readOnly === true && capability.operation !== "read") return "denied";
  if (instance.accountPermissions && Object.prototype.hasOwnProperty.call(instance.accountPermissions, capability.id)) {
    return instance.accountPermissions[capability.id]!;
  }
  return "unknown";
}

export function evaluateCapabilityAvailability(input: EvaluateCapabilityInput): CapabilityAvailability {
  const installed = input.installState !== "uninstalled" && input.revoked !== true;
  const enabled = Boolean(input.enabled);
  const connected = input.connectionState === "connected" && (!input.instance || input.instance.status === "valid");
  const accountPermission = resolveAccountPermission(input.instance, input.capability);
  const restrictedBlocked = Boolean(input.botRestricted && input.capability.operation !== "read");
  const authorized = Boolean(
    input.grant
    && !input.grant.suspended
    && input.grant.capabilities[input.capability.id] === true
    && !restrictedBlocked
    && accountPermission !== "denied",
  );

  const allDeps = [
    ...(input.connectorDependencies ?? []),
    ...(input.capability.runtimeDependencies ?? []),
  ];
  let dependenciesReady = true;
  let depReason: string | undefined;
  for (const dep of allDeps) {
    // Fail-closed: unrecognized or unchecked dependencies are treated as unavailable.
    const checked = input.checkDependency?.(dep);
    if (!checked || checked.ok !== true) {
      dependenciesReady = false;
      depReason = checked?.reason ?? `Unrecognized or unavailable dependency: ${dep}`;
      break;
    }
  }

  let reason: string | undefined;
  if (!installed) reason = input.revoked ? "Connector version revoked" : "Connector not installed";
  else if (!enabled) reason = "Connector disabled";
  else if (input.connectionState === "expired") reason = "Connection expired";
  else if (input.connectionState === "logged-out") reason = "Not logged in";
  else if (input.connectionState === "disconnected") reason = "Disconnected";
  else if (input.instance && input.instance.status !== "valid") reason = `Account ${input.instance.accountLabel} expired`;
  else if (accountPermission === "denied") reason = "Account does not permit this capability";
  else if (restrictedBlocked) reason = "Restricted Bot allows read-only capabilities";
  else if (!authorized) reason = "Capability not authorized for this Bot";
  else if (!dependenciesReady) reason = depReason;

  const available = installed && enabled && connected && accountPermission !== "denied" && authorized && dependenciesReady;
  return { installed, enabled, connected, accountPermission, authorized, dependenciesReady, available, ...(reason ? { reason } : {}) };
}

/** Validates capability uniqueness and ensures every exposed tool is claimed by at least one capability. */
export function validateConnectorCapabilities(
  capabilities: readonly CapabilityDeclaration[],
  exposedTools: readonly string[] = [],
): void {
  const seenIds = new Set<string>();
  const claimedTools = new Set<string>();
  for (const cap of capabilities) {
    if (seenIds.has(cap.id)) throw new Error(`Duplicate capability declaration: ${cap.id}`);
    seenIds.add(cap.id);
    for (const tool of cap.tools ?? []) claimedTools.add(tool);
  }
  for (const tool of exposedTools) {
    if (!claimedTools.has(tool)) throw new Error(`Exposed tool is not owned by any declared capability: ${tool}`);
  }
}

/** Ensures overlapping capability IDs across connectors of the same app agree on operation risk class. */
export function validateAppCapabilityOperations(
  connectorCapabilities: ReadonlyArray<readonly CapabilityDeclaration[]>,
): void {
  const byId = new Map<string, CapabilityOperation>();
  for (const caps of connectorCapabilities) {
    for (const cap of caps) {
      const existing = byId.get(cap.id);
      if (existing !== undefined && existing !== cap.operation) {
        throw new Error(`Conflicting operation for capability ${cap.id}: ${existing} vs ${cap.operation}`);
      }
      byId.set(cap.id, cap.operation);
    }
  }
}
