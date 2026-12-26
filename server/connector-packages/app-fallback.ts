import type {
  CapabilityDeclaration,
  CapabilityOperation,
  ConfirmationPolicy,
  DependencyCheckResult,
} from "../../shared/app-capabilities.ts";
import type { AppBot, AppHost, InspectedApp, InspectedCapability, InspectedConnector } from "./app-host.ts";
import type { AppPriorityStore, ConnectorWayType } from "./app-router.ts";

export interface EvaluatedFallbackCandidate {
  app: InspectedApp;
  conn: InspectedConnector;
  cap: InspectedCapability;
}

export interface FailureFallbackRequest {
  source?: "public" | "enterprise";
  appId: string;
  capabilityId: string;
  failedConnectorId: string;
  failedAccountIdentity: string;
  failureKind: "error" | "timeout" | "uncertain";
  errorMessage?: string;
}

export interface FailureFallbackDecision {
  operation: CapabilityOperation;
  allowRetry: boolean;
  allowCrossWayFallback: boolean;
  fallbackCandidate?: {
    key: string;
    connectorId: string;
    type: ConnectorWayType;
    instanceId: string;
    accountIdentity: string;
    provenanceNote: string;
  };
  requiresAccountConfirmation: boolean;
  differentAccountCandidates: Array<{ connectorId: string; accountIdentity: string; accountLabel: string }>;
  /** For write/outbound/transaction with uncertain/timed-out outcome: only same-account read-only verification is allowed. */
  verifyAction?: "same-account-read-only-check";
  readOnlyVerifyCandidates?: Array<{ key: string; connectorId: string; capabilityId: string; accountIdentity: string }>;
  /** True when matched against an actually failed host execution; false when matched only against a Step-2 load record. */
  originExecutionFailed?: boolean;
  reason: string;
}

export interface RecordedFallbackOrigin {
  source: "public" | "enterprise";
  appId: string;
  connectorId: string;
  instanceId: string;
  accountIdentity: string;
  capabilityId: string;
  operation: CapabilityOperation;
  confirmation?: ConfirmationPolicy;
  resourceScope: string;
  parameterScope: string;
  executionFailed?: boolean;
}

const CONFIRMATION_RANK: Record<ConfirmationPolicy, number> = {
  inherit: 0,
  required: 1,
  always: 2,
};

function normalizedScope(value: string | undefined): string {
  return (value ?? "").trim();
}

/** Proves read permission equivalence (operation, resourceScope, parameterScope, confirmation strictness) before automatic cross-way fallback. */
export function areReadCapabilitiesEquivalent(
  origin: Pick<CapabilityDeclaration, "operation" | "resourceScope" | "parameterScope"> & { confirmation?: ConfirmationPolicy },
  candidate: Pick<CapabilityDeclaration, "operation" | "resourceScope" | "parameterScope"> & { confirmation?: ConfirmationPolicy },
): boolean {
  const originRank = CONFIRMATION_RANK[origin.confirmation ?? "inherit"];
  const candidateRank = CONFIRMATION_RANK[candidate.confirmation ?? "inherit"];
  return origin.operation === "read"
    && candidate.operation === "read"
    && candidateRank >= originRank
    && normalizedScope(origin.resourceScope) === normalizedScope(candidate.resourceScope)
    && normalizedScope(origin.parameterScope) === normalizedScope(candidate.parameterScope);
}

/**
 * Enforces the failure-fallback safety redline with host-verified origin checks:
 * - Source is strictly pinned to the failed connector's own source (never crosses public <-> enterprise).
 * - Account identity is verified against host-bound instance / execution history (caller cannot spoof another account).
 * - Missing/unknown failed connectors fail closed.
 * - Only permission-equivalent `read` capabilities (matching resourceScope & parameterScope) on the EXACT SAME account may fall back.
 * - `write / outbound / transaction` failures or timeouts NEVER auto-retry or switch ways; uncertain outcomes permit ONLY same-account read-only verification.
 */
export function planFailureFallbackWithCompare(
  hosts: readonly AppHost[],
  bot: AppBot,
  request: FailureFallbackRequest,
  priorityStore: AppPriorityStore,
  compareCandidates: (a: EvaluatedFallbackCandidate, b: EvaluatedFallbackCandidate) => number,
  checkDependency?: (dep: string) => DependencyCheckResult | undefined,
  recordedOrigin?: RecordedFallbackOrigin,
): FailureFallbackDecision {
  const apps = hosts
    .filter(h => !request.source || h.kind === request.source)
    .flatMap(h => h.inspectApps(bot, checkDependency))
    .filter(app => app.appId === request.appId);

  const failedMatches: EvaluatedFallbackCandidate[] = [];
  for (const app of apps) {
    for (const conn of app.connectors) {
      if (conn.pkg.type === "skill" || conn.connectorId !== request.failedConnectorId) continue;
      const cap = conn.capabilities.find(c => c.declaration.id === request.capabilityId);
      if (cap) failedMatches.push({ app, conn, cap });
    }
  }

  let matchedFailed: EvaluatedFallbackCandidate | undefined;
  if (failedMatches.length === 1) {
    matchedFailed = failedMatches[0]!;
  } else if (failedMatches.length > 1 && recordedOrigin) {
    matchedFailed = failedMatches.find(m => m.app.source === recordedOrigin.source);
  }
  if (!matchedFailed && !recordedOrigin) {
    return {
      operation: "write",
      allowRetry: false,
      allowCrossWayFallback: false,
      requiresAccountConfirmation: false,
      differentAccountCandidates: [],
      reason: failedMatches.length > 1
        ? `Ambiguous failed connector "${request.failedConnectorId}" across public and enterprise sources; specify exact source.`
        : `Failed connector "${request.failedConnectorId}" is not installed or does not declare "${request.capabilityId}".`,
    };
  }
  if (matchedFailed && recordedOrigin && recordedOrigin.source !== matchedFailed.app.source) {
    return {
      operation: matchedFailed.cap.declaration.operation,
      allowRetry: false,
      allowCrossWayFallback: false,
      requiresAccountConfirmation: false,
      differentAccountCandidates: [],
      reason: `Source mismatch between request (${matchedFailed.app.source}) and recorded execution (${recordedOrigin.source}).`,
    };
  }

  const originSource = recordedOrigin ? recordedOrigin.source : matchedFailed!.app.source;
  const originMeta = recordedOrigin?.executionFailed !== undefined
    ? { originExecutionFailed: recordedOrigin.executionFailed }
    : {};
  // Always evaluate equivalence against the frozen execution snapshot when present; never reinterpret an old failure with a newly upgraded connector's broadened scope.
  const originCap: Pick<CapabilityDeclaration, "operation" | "resourceScope" | "parameterScope"> & { confirmation?: ConfirmationPolicy } = recordedOrigin
    ? {
        operation: recordedOrigin.operation,
        confirmation: recordedOrigin.confirmation,
        resourceScope: recordedOrigin.resourceScope,
        parameterScope: recordedOrigin.parameterScope,
      }
    : matchedFailed!.cap.declaration;
  const operation = originCap.operation;
  const verifiedAccount = recordedOrigin?.accountIdentity ?? matchedFailed?.conn.instance?.accountIdentity;

  // Strictly isolate fallback search and read-only verification to the EXACT same source (never cross public <-> enterprise).
  const sameSourceApps = apps.filter(app => app.source === originSource);
  const allCapCandidates: EvaluatedFallbackCandidate[] = [];
  const sameAccountReadCandidates: Array<{ key: string; connectorId: string; capabilityId: string; accountIdentity: string }> = [];
  for (const app of sameSourceApps) {
    for (const conn of app.connectors) {
      if (conn.pkg.type === "skill") continue;
      for (const cap of conn.capabilities) {
        if (cap.declaration.id === request.capabilityId) {
          allCapCandidates.push({ app, conn, cap });
        }
        if (verifiedAccount
          && cap.declaration.operation === "read"
          && cap.availability.available
          && conn.instance?.accountIdentity === verifiedAccount) {
          sameAccountReadCandidates.push({
            key: conn.key,
            connectorId: conn.connectorId,
            capabilityId: cap.declaration.id,
            accountIdentity: conn.instance.accountIdentity,
          });
        }
      }
    }
  }

  if (operation !== "read") {
    const needsReadVerify = request.failureKind === "uncertain" || request.failureKind === "timeout";
    const verifiedMatchesCaller = Boolean(verifiedAccount && request.failedAccountIdentity === verifiedAccount);
    return {
      operation,
      allowRetry: false,
      allowCrossWayFallback: false,
      requiresAccountConfirmation: false,
      differentAccountCandidates: [],
      ...originMeta,
      ...(needsReadVerify ? {
        verifyAction: "same-account-read-only-check" as const,
        readOnlyVerifyCandidates: verifiedMatchesCaller ? sameAccountReadCandidates : [],
      } : {}),
      reason: needsReadVerify
        ? `Operation "${operation}" failed with ${request.failureKind}; auto-retry and cross-way fallback are strictly forbidden. Perform same-account read-only verification only.`
        : `Operation "${operation}" failed; auto-retry and cross-way fallback are strictly forbidden.`,
    };
  }

  if (!verifiedAccount) {
    return {
      operation: "read",
      allowRetry: false,
      allowCrossWayFallback: false,
      requiresAccountConfirmation: false,
      differentAccountCandidates: [],
      ...originMeta,
      reason: `Cannot verify bound account identity for failed connector "${request.failedConnectorId}".`,
    };
  }
  if (request.failedAccountIdentity !== verifiedAccount) {
    return {
      operation: "read",
      allowRetry: false,
      allowCrossWayFallback: false,
      requiresAccountConfirmation: false,
      differentAccountCandidates: [],
      ...originMeta,
      reason: `Caller-supplied account "${request.failedAccountIdentity}" does not match host-verified account "${verifiedAccount}" for "${request.failedConnectorId}".`,
    };
  }

  const alternateEquivalentRead = allCapCandidates.filter(c =>
    c.conn.connectorId !== request.failedConnectorId
    && c.cap.availability.available
    && areReadCapabilitiesEquivalent(originCap, c.cap.declaration),
  );
  const sameAccount = alternateEquivalentRead.filter(c => c.conn.instance?.accountIdentity === verifiedAccount);
  const differentAccount = alternateEquivalentRead
    .filter(c => c.conn.instance && c.conn.instance.accountIdentity !== verifiedAccount)
    .map(c => ({
      connectorId: c.conn.connectorId,
      accountIdentity: c.conn.instance!.accountIdentity,
      accountLabel: c.conn.instance!.accountLabel,
    }));

  if (sameAccount.length > 0) {
    const app = sameAccount[0]!.app;
    const localPriority = priorityStore.getPriority(app.source, app.appId);
    const chosen = [...sameAccount].sort((a, b) => {
      const idxA = localPriority.indexOf(a.conn.connectorId);
      const idxB = localPriority.indexOf(b.conn.connectorId);
      const rankA = idxA === -1 ? Number.MAX_SAFE_INTEGER : idxA;
      const rankB = idxB === -1 ? Number.MAX_SAFE_INTEGER : idxB;
      if (rankA !== rankB) return rankA - rankB;
      return compareCandidates(a, b);
    })[0]!;
    return {
      operation: "read",
      allowRetry: false,
      allowCrossWayFallback: true,
      fallbackCandidate: {
        key: chosen.conn.key,
        connectorId: chosen.conn.connectorId,
        type: chosen.conn.pkg.type as ConnectorWayType,
        instanceId: chosen.conn.instance!.instanceId,
        accountIdentity: chosen.conn.instance!.accountIdentity,
        provenanceNote: `Read query switched from "${request.failedConnectorId}" to "${chosen.conn.connectorId}" on the same account (${verifiedAccount}, source=${originSource}).`,
      },
      requiresAccountConfirmation: false,
      differentAccountCandidates: differentAccount,
      ...originMeta,
      reason: `Same-account equivalent read fallback available via "${chosen.conn.connectorId}".`,
    };
  }

  if (differentAccount.length > 0) {
    return {
      operation: "read",
      allowRetry: false,
      allowCrossWayFallback: false,
      requiresAccountConfirmation: true,
      differentAccountCandidates: differentAccount,
      ...originMeta,
      reason: `No same-account equivalent read fallback exists for "${verifiedAccount}"; switching to another account requires explicit user confirmation.`,
    };
  }

  return {
    operation: "read",
    allowRetry: false,
    allowCrossWayFallback: false,
    requiresAccountConfirmation: false,
    differentAccountCandidates: [],
    ...originMeta,
    reason: "No other available same-source equivalent read connector supports this capability.",
  };
}
