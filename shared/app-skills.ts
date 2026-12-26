import { z } from "zod";

/** Sentinel connectorId segment used for app-level standalone and pure-skill packages in the five-tuple key. */
export const APP_LEVEL_SKILL_CONNECTOR = "_app" as const;

/** Host built-in dependencies permitted for v1 pure-skill applications (cross-app dependencies are forbidden). */
export const PURE_SKILL_HOST_DEPENDENCIES = new Set<string>([
  "browser",
  "files",
  "memory",
  "routines",
  "computer",
]);

const sourceSchema = z.enum(["public", "enterprise"]);
const safeSegment = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const connectorSegment = z.union([z.literal(APP_LEVEL_SKILL_CONNECTOR), safeSegment]);
const botSegment = z.string().trim().min(1).max(128).refine(v => !v.includes("::") && !v.includes("/") && !v.includes("\\"));

/** Five-tuple identity isolating per-Bot managed Skill toggles, custom copies, updates, and warnings across apps and sources. */
export const managedSkillKeySchema = z.strictObject({
  botId: botSegment,
  source: sourceSchema,
  appId: safeSegment,
  connectorId: connectorSegment,
  skillId: safeSegment,
});
export type ManagedSkillKey = z.infer<typeof managedSkillKeySchema>;

/** Canonical 4-segment source path without botId, e.g. "public/github/github/code-review" or "public/codex/_app/code-review". */
export function formatManagedSkillSourceKey(key: Omit<ManagedSkillKey, "botId">): string {
  const source = sourceSchema.parse(key.source);
  const appId = safeSegment.parse(key.appId);
  const connectorId = connectorSegment.parse(key.connectorId);
  const skillId = safeSegment.parse(key.skillId);
  return `${source}/${appId}/${connectorId}/${skillId}`;
}

/** Canonical 5-tuple persistence key: "<botId>::<source>/<appId>/<connectorId|_app>/<skillId>". */
export function formatManagedSkillKey(key: ManagedSkillKey): string {
  const parsed = managedSkillKeySchema.parse(key);
  return `${parsed.botId}::${parsed.source}/${parsed.appId}/${parsed.connectorId}/${parsed.skillId}`;
}

/** Parses a canonical 5-tuple persistence key back into its validated segments. */
export function parseManagedSkillKey(raw: string): ManagedSkillKey {
  const sep = raw.indexOf("::");
  if (sep <= 0 || raw.indexOf("::", sep + 2) !== -1) {
    throw new Error(`Invalid managed skill key: ${raw}`);
  }
  const botId = raw.slice(0, sep);
  const rest = raw.slice(sep + 2).split("/");
  if (rest.length !== 4) {
    throw new Error(`Invalid managed skill source tuple: ${raw}`);
  }
  const [source, appId, connectorId, skillId] = rest;
  return managedSkillKeySchema.parse({ botId, source, appId, connectorId, skillId });
}

export type ManagedSkillWarningCode =
  | "source-disconnected"
  | "source-uninstalled"
  | "missing-capabilities"
  | "missing-dependencies"
  | "missing-content";

export interface ManagedSkillWarning {
  code: ManagedSkillWarningCode;
  message: string;
  missingCapabilities: string[];
  missingDependencies: string[];
}

export interface ResolvedManagedSkill {
  /** Internal 5-tuple persistence key (never displayed directly as a user-facing skill title). */
  key: string;
  /** 4-segment source identifier (<source>/<appId>/<connectorId|_app>/<skillId>). */
  sourceKey: string;
  tuple: ManagedSkillKey;
  scope: "connector" | "app";
  appName: string;
  connectorLabel?: string;
  rawName: string;
  /** Clean short name by default; adds app name only when this Bot has another skill with the same short name. */
  displayName: string;
  description: string;
  content: string;
  officialVersion?: string;
  officialDigest?: string;
  requiresCapabilities: string[];
  optionalCapabilities: string[];
  requiredDependencies: string[];
  /** Per-Bot enable toggle (defaults to true). */
  enabled: boolean;
  /** True iff source package, required capabilities, and runtime dependencies are all available. */
  available: boolean;
  /** True iff this skill should be injected to the model during Step 2 on-demand loading. */
  injectable: boolean;
  isCustomCopy: boolean;
  /** True when the Bot uses a custom copy and the official package upgraded to a newer version or digest. */
  updateAvailable: boolean;
  upstreamVersion?: string;
  warning?: ManagedSkillWarning;
  unavailableReason?: string;
}

/**
 * Computes clean user-facing display names for one Bot's resolved managed skills.
 * Unique short names stay clean; collisions append the app name (and source/connector label only if still ambiguous),
 * never exposing the internal 5-tuple persistence key.
 */
export function disambiguateManagedSkillNames<T extends Pick<ResolvedManagedSkill, "rawName" | "appName" | "tuple" | "connectorLabel" | "displayName">>(
  skills: readonly T[],
): T[] {
  const byName = new Map<string, number>();
  for (const skill of skills) {
    const norm = skill.rawName.trim().toLowerCase();
    byName.set(norm, (byName.get(norm) ?? 0) + 1);
  }
  const byNameAndApp = new Map<string, number>();
  for (const skill of skills) {
    const norm = `${skill.rawName.trim().toLowerCase()}\0${skill.appName.trim().toLowerCase()}`;
    byNameAndApp.set(norm, (byNameAndApp.get(norm) ?? 0) + 1);
  }
  const byNameAppConnector = new Map<string, number>();
  for (const skill of skills) {
    const label = skill.connectorLabel ?? (skill.tuple.connectorId === APP_LEVEL_SKILL_CONNECTOR ? "应用级" : skill.tuple.connectorId);
    const norm = `${skill.rawName.trim().toLowerCase()}\0${skill.appName.trim().toLowerCase()}\0${label.toLowerCase()}`;
    byNameAppConnector.set(norm, (byNameAppConnector.get(norm) ?? 0) + 1);
  }

  return skills.map(skill => {
    const normName = skill.rawName.trim().toLowerCase();
    if ((byName.get(normName) ?? 0) <= 1) {
      return { ...skill, displayName: skill.rawName };
    }
    const normApp = `${normName}\0${skill.appName.trim().toLowerCase()}`;
    if ((byNameAndApp.get(normApp) ?? 0) <= 1) {
      return { ...skill, displayName: `${skill.rawName} (${skill.appName})` };
    }
    const label = skill.connectorLabel ?? (skill.tuple.connectorId === APP_LEVEL_SKILL_CONNECTOR ? "应用级" : skill.tuple.connectorId);
    const normConn = `${normApp}\0${label.toLowerCase()}`;
    if ((byNameAppConnector.get(normConn) ?? 0) <= 1) {
      return { ...skill, displayName: `${skill.rawName} (${skill.appName} · ${label})` };
    }
    const sourceLabel = skill.tuple.source === "enterprise" ? "企业" : "公网";
    return { ...skill, displayName: `${skill.rawName} (${skill.appName} · ${sourceLabel} · ${label})` };
  });
}
