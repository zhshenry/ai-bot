import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import type { DependencyCheckResult } from "../../shared/app-capabilities.ts";
import {
  APP_LEVEL_SKILL_CONNECTOR,
  disambiguateManagedSkillNames,
  formatManagedSkillKey,
  formatManagedSkillSourceKey,
  parseManagedSkillKey,
  type ManagedSkillKey,
  type ManagedSkillWarning,
  type ResolvedManagedSkill,
} from "../../shared/app-skills.ts";
import { writeFileAtomic } from "../atomic.ts";
import type { AppBot, AppHost, InspectedApp } from "./app-host.ts";

const customCopySchema = z.strictObject({
  content: z.string().min(1).max(32768),
  baseOfficialVersion: z.string().min(1).max(64),
  baseOfficialDigest: z.string().min(1).max(128),
  appName: z.string().min(1).max(80),
  connectorLabel: z.string().max(80).optional(),
  rawName: z.string().min(1).max(80),
  description: z.string().max(500),
  requiresCapabilities: z.array(z.string()).max(16),
  optionalCapabilities: z.array(z.string()).max(16).default([]),
  requiredDependencies: z.array(z.string()).max(16).default([]),
  createdAt: z.int().nonnegative(),
  updatedAt: z.int().nonnegative(),
});
export type CustomManagedSkillCopy = z.infer<typeof customCopySchema>;

const managedSkillsStateSchema = z.strictObject({
  version: z.literal(1),
  enabledByKey: z.record(z.string(), z.boolean()),
  customCopies: z.record(z.string(), customCopySchema),
});
type ManagedSkillsState = z.infer<typeof managedSkillsStateSchema>;

function emptyState(): ManagedSkillsState {
  return { version: 1, enabledByKey: {}, customCopies: {} };
}

function connectorTypeLabel(type: string): string {
  switch (type) {
    case "mcp": return "MCP 服务";
    case "web": return "网页版";
    case "cli": return "CLI";
    case "desktop": return "桌面端";
    case "api": return "API";
    case "local": return "本地";
    case "skill": return "应用级";
    default: return type;
  }
}

/**
 * Five-tuple dual-layer managed Skill store for dynamic applications.
 * Keyed strictly by (botId, source, appId, connectorId | "_app", skillId) so per-Bot toggles,
 * forked custom copies, upstream update notices, and disconnect warnings never leak across Bots or apps.
 */
export class ManagedSkillStore {
  private readonly path: string;
  private state: ManagedSkillsState;

  constructor(dataDir: string) {
    this.path = join(dataDir, "managed-app-skills.json");
    this.state = this.load();
  }

  private load(): ManagedSkillsState {
    if (!existsSync(this.path)) return emptyState();
    try {
      return managedSkillsStateSchema.parse(JSON.parse(readFileSync(this.path, "utf8")));
    } catch {
      return emptyState();
    }
  }

  private save(next: ManagedSkillsState): void {
    managedSkillsStateSchema.parse(next);
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileAtomic(this.path, JSON.stringify(next), { mode: 0o600 });
    this.state = next;
  }

  isEnabled(tuple: ManagedSkillKey): boolean {
    const key = formatManagedSkillKey(tuple);
    return this.state.enabledByKey[key] !== false;
  }

  /** Toggles one managed skill for a single Bot only (strictly isolated by 5-tuple). */
  setEnabled(tuple: ManagedSkillKey, enabled: boolean): void {
    const key = formatManagedSkillKey(tuple);
    this.save({
      ...this.state,
      enabledByKey: { ...this.state.enabledByKey, [key]: enabled },
    });
  }

  getCustomCopy(tuple: ManagedSkillKey): CustomManagedSkillCopy | undefined {
    const key = formatManagedSkillKey(tuple);
    return this.state.customCopies[key];
  }

  /** Creates a Bot-owned custom copy anchored to the exact 5-tuple official skill without mutating official packages. */
  forkToCustomCopy(skill: Pick<
    ResolvedManagedSkill,
    "tuple" | "appName" | "connectorLabel" | "rawName" | "description" | "content"
    | "officialVersion" | "officialDigest" | "requiresCapabilities" | "optionalCapabilities" | "requiredDependencies"
  >, customContent?: string): CustomManagedSkillCopy {
    const key = formatManagedSkillKey(skill.tuple);
    const now = Date.now();
    const content = (customContent ?? skill.content).trim();
    if (!content) throw Error("Custom skill content cannot be empty");
    const copy: CustomManagedSkillCopy = customCopySchema.parse({
      content,
      baseOfficialVersion: skill.officialVersion ?? "0.0.0",
      baseOfficialDigest: skill.officialDigest ?? "unknown",
      appName: skill.appName,
      ...(skill.connectorLabel ? { connectorLabel: skill.connectorLabel } : {}),
      rawName: skill.rawName,
      description: skill.description,
      requiresCapabilities: [...skill.requiresCapabilities],
      optionalCapabilities: [...skill.optionalCapabilities],
      requiredDependencies: [...skill.requiredDependencies],
      createdAt: now,
      updatedAt: now,
    });
    this.save({
      ...this.state,
      customCopies: { ...this.state.customCopies, [key]: copy },
    });
    return copy;
  }

  /** Edits an existing custom copy while retaining its upstream version baseline for upgrade detection. */
  updateCustomCopy(tuple: ManagedSkillKey, content: string): CustomManagedSkillCopy {
    const key = formatManagedSkillKey(tuple);
    const existing = this.state.customCopies[key];
    if (!existing) throw Error(`Custom copy not found for ${key}`);
    const trimmed = content.trim();
    if (!trimmed) throw Error("Custom skill content cannot be empty");
    const next: CustomManagedSkillCopy = { ...existing, content: trimmed, updatedAt: Date.now() };
    this.save({
      ...this.state,
      customCopies: { ...this.state.customCopies, [key]: next },
    });
    return next;
  }

  /** One-click switchback from a custom copy back to the live official managed skill. */
  switchBackToOfficial(tuple: ManagedSkillKey): boolean {
    const key = formatManagedSkillKey(tuple);
    if (!Object.prototype.hasOwnProperty.call(this.state.customCopies, key)) return false;
    const nextCopies = { ...this.state.customCopies };
    delete nextCopies[key];
    this.save({ ...this.state, customCopies: nextCopies });
    return true;
  }

  /** Resolves all effective and visible managed skills (way-attached, app-level, pure-skill, and surviving custom copies) for one Bot. */
  resolveForBot(
    hosts: readonly AppHost[],
    bot: AppBot,
    checkDependency?: (dep: string) => DependencyCheckResult | undefined,
  ): ResolvedManagedSkill[] {
    const seenKeys = new Set<string>();
    const raw: ResolvedManagedSkill[] = [];

    for (const host of hosts) {
      const inspectedApps = host.inspectApps(bot, checkDependency);
      for (const app of inspectedApps) {
        this.collectWayAttachedSkills(host, app, bot, checkDependency, seenKeys, raw);
        this.collectAppLevelSkills(host, app, bot, checkDependency, seenKeys, raw);
      }
    }

    // Uninstall protection: Bot-owned custom copies survive source uninstall and emit anti-hallucination warnings.
    for (const [key, copy] of Object.entries(this.state.customCopies)) {
      if (seenKeys.has(key)) continue;
      let tuple: ManagedSkillKey;
      try {
        tuple = parseManagedSkillKey(key);
      } catch {
        continue;
      }
      if (tuple.botId !== bot.id) continue;
      const enabled = this.state.enabledByKey[key] !== false;
      const missingDependencies: string[] = [];
      for (const dep of copy.requiredDependencies) {
        const checked = checkDependency?.(dep) ?? (dep === "browser" && bot.profile ? { ok: true } : undefined);
        if (!checked || checked.ok !== true) missingDependencies.push(dep);
      }
      const needsCaps = copy.requiresCapabilities.length > 0;
      const warning: ManagedSkillWarning = {
        code: "source-uninstalled",
        message: needsCaps
          ? `来源应用「${copy.appName}」已卸载，所需能力 (${copy.requiresCapabilities.join(", ")}) 不可用；该自定义副本已保留但不注入模型以防幻觉。`
          : `来源应用「${copy.appName}」已卸载；该自定义副本已保留在本地。`,
        missingCapabilities: [...copy.requiresCapabilities],
        missingDependencies,
      };
      const available = !needsCaps && missingDependencies.length === 0;
      raw.push({
        key,
        sourceKey: formatManagedSkillSourceKey(tuple),
        tuple,
        scope: tuple.connectorId === APP_LEVEL_SKILL_CONNECTOR ? "app" : "connector",
        appName: copy.appName,
        connectorLabel: copy.connectorLabel,
        rawName: copy.rawName,
        displayName: copy.rawName,
        description: copy.description,
        content: copy.content,
        requiresCapabilities: [...copy.requiresCapabilities],
        optionalCapabilities: [...copy.optionalCapabilities],
        requiredDependencies: [...copy.requiredDependencies],
        enabled,
        available,
        injectable: enabled && available,
        isCustomCopy: true,
        updateAvailable: false,
        warning,
        ...(available ? {} : { unavailableReason: warning.message }),
      });
    }

    return disambiguateManagedSkillNames(raw);
  }

  private collectWayAttachedSkills(
    host: AppHost,
    app: InspectedApp,
    bot: AppBot,
    checkDependency: ((dep: string) => DependencyCheckResult | undefined) | undefined,
    seenKeys: Set<string>,
    out: ResolvedManagedSkill[],
  ): void {
    for (const conn of app.connectors) {
      if (conn.pkg.type === "skill") continue;
      const attached = conn.pkg.attachedSkills ?? [];
      if (attached.length === 0) continue;
      const capById = new Map(conn.capabilities.map(c => [c.declaration.id, c.availability]));

      for (const sk of attached) {
        const tuple: ManagedSkillKey = {
          botId: bot.id,
          source: app.source,
          appId: app.appId,
          connectorId: conn.connectorId,
          skillId: sk.id,
        };
        const key = formatManagedSkillKey(tuple);
        seenKeys.add(key);

        const customCopy = this.state.customCopies[key];
        // A forked custom copy keeps its own required capabilities & runtime dependencies even if the official skill later loosens them.
        const effectiveRequiresCaps = customCopy ? [...customCopy.requiresCapabilities] : [...sk.requiresCapabilities];
        const effectiveOptionalCaps = customCopy ? [...customCopy.optionalCapabilities] : [...(sk.optionalCapabilities ?? [])];
        const baseConnDeps = conn.type === "web" ? ["browser"] : [];
        const effectiveRequiredDeps = customCopy
          ? [...new Set([...customCopy.requiredDependencies, ...baseConnDeps])]
          : baseConnDeps;

        const missingCapabilities: string[] = [];
        let firstReason: string | undefined;
        for (const req of effectiveRequiresCaps) {
          const avail = capById.get(req);
          if (!avail || !avail.available) {
            missingCapabilities.push(req);
            if (!firstReason) firstReason = avail?.reason ?? `Capability ${req} is unavailable`;
          }
        }
        const missingDependencies: string[] = [];
        for (const dep of effectiveRequiredDeps) {
          const checked = host.checkRuntimeDependency(dep, { bot, connectorId: conn.connectorId, pkg: conn.pkg }, checkDependency);
          if (!checked || checked.ok !== true) {
            missingDependencies.push(dep);
            if (!firstReason) firstReason = checked?.reason ?? `Unrecognized or unavailable dependency: ${dep}`;
          }
        }

        const officialContent = sk.content?.trim() ? sk.content : "";
        const effectiveContent = customCopy ? customCopy.content : officialContent;
        const missingContent = !effectiveContent;
        const sourceDisconnected = !conn.enabled || conn.connectionState !== "connected" || !conn.allowed || !conn.usable || conn.revoked;
        const available = !sourceDisconnected && !missingContent && missingCapabilities.length === 0 && missingDependencies.length === 0;
        let warning: ManagedSkillWarning | undefined;
        if (!available) {
          if (sourceDisconnected) {
            warning = {
              code: "source-disconnected",
              message: `所属连接方式「${connectorTypeLabel(conn.type)}」当前未连接或已停用（${firstReason ?? conn.connectionState}），为防幻觉已暂停注入。`,
              missingCapabilities,
              missingDependencies,
            };
          } else if (missingContent) {
            warning = {
              code: "missing-content",
              message: `托管技能「${sk.name}」缺少已签名正文（${sk.path}），已暂停注入。`,
              missingCapabilities,
              missingDependencies,
            };
          } else if (missingDependencies.length > 0) {
            warning = {
              code: "missing-dependencies",
              message: firstReason ?? `缺少运行依赖: ${missingDependencies.join(", ")}`,
              missingCapabilities,
              missingDependencies,
            };
          } else {
            warning = {
              code: "missing-capabilities",
              message: `缺少前置能力 (${missingCapabilities.join(", ")}): ${firstReason ?? "未授权或依赖未就绪"}`,
              missingCapabilities,
              missingDependencies,
            };
          }
        }

        const enabled = this.state.enabledByKey[key] !== false;
        const updateAvailable = Boolean(
          customCopy && (customCopy.baseOfficialVersion !== conn.version || customCopy.baseOfficialDigest !== conn.digest),
        );

        out.push({
          key,
          sourceKey: formatManagedSkillSourceKey(tuple),
          tuple,
          scope: "connector",
          appName: app.name,
          connectorLabel: connectorTypeLabel(conn.type),
          rawName: sk.name,
          displayName: sk.name,
          description: sk.description,
          content: effectiveContent,
          officialVersion: conn.version,
          officialDigest: conn.digest,
          requiresCapabilities: effectiveRequiresCaps,
          optionalCapabilities: effectiveOptionalCaps,
          requiredDependencies: effectiveRequiredDeps,
          enabled,
          available,
          injectable: enabled && available,
          isCustomCopy: Boolean(customCopy),
          updateAvailable,
          ...(updateAvailable ? { upstreamVersion: conn.version } : {}),
          ...(warning ? { warning, unavailableReason: warning.message } : {}),
        });
      }
    }
  }

  private collectAppLevelSkills(
    host: AppHost,
    app: InspectedApp,
    bot: AppBot,
    checkDependency: ((dep: string) => DependencyCheckResult | undefined) | undefined,
    seenKeys: Set<string>,
    out: ResolvedManagedSkill[],
  ): void {
    const siblingConnectors = app.connectors.filter(c => c.pkg.type !== "skill");
    const availableAppCapIds = new Set<string>();
    for (const sibling of siblingConnectors) {
      for (const cap of sibling.capabilities) {
        if (cap.availability.available) availableAppCapIds.add(cap.declaration.id);
      }
    }

    for (const conn of app.connectors) {
      if (conn.pkg.type !== "skill") continue;
      const cfg = conn.pkg.config;
      const tuple: ManagedSkillKey = {
        botId: bot.id,
        source: app.source,
        appId: app.appId,
        connectorId: APP_LEVEL_SKILL_CONNECTOR,
        skillId: cfg.skillId,
      };
      const key = formatManagedSkillKey(tuple);
      seenKeys.add(key);

      const customCopy = this.state.customCopies[key];
      // A forked custom copy keeps its own required capabilities & runtime dependencies even if the official app skill later loosens them.
      const reqDeps = customCopy ? [...customCopy.requiredDependencies] : [...(cfg.requiredDependencies ?? [])];
      const reqCaps = customCopy ? [...customCopy.requiresCapabilities] : [...(cfg.requiresCapabilities ?? [])];
      const optCaps = customCopy ? [...customCopy.optionalCapabilities] : [...(cfg.optionalCapabilities ?? [])];

      const missingDependencies: string[] = [];
      let depReason: string | undefined;
      for (const dep of reqDeps) {
        const checked = host.checkRuntimeDependency(dep, { bot, connectorId: conn.connectorId, pkg: conn.pkg }, checkDependency);
        if (!checked || checked.ok !== true) {
          missingDependencies.push(dep);
          if (!depReason) depReason = checked?.reason ?? `Unrecognized or unavailable dependency: ${dep}`;
        }
      }

      const missingCapabilities = reqCaps.filter(capId => !availableAppCapIds.has(capId));
      const pkgDisabled = !conn.enabled || !conn.usable || conn.revoked;
      const effectiveContent = customCopy ? customCopy.content : cfg.content;
      const missingContent = !effectiveContent.trim();
      const available = !pkgDisabled && !missingContent && missingDependencies.length === 0 && missingCapabilities.length === 0;

      let warning: ManagedSkillWarning | undefined;
      if (!available) {
        if (pkgDisabled) {
          warning = {
            code: "source-disconnected",
            message: `应用级技能「${cfg.name}」已停用或不可用。`,
            missingCapabilities,
            missingDependencies,
          };
        } else if (missingContent) {
          warning = {
            code: "missing-content",
            message: `应用级技能「${cfg.name}」缺少已签名正文，已暂停注入。`,
            missingCapabilities,
            missingDependencies,
          };
        } else if (missingDependencies.length > 0) {
          warning = {
            code: "missing-dependencies",
            message: depReason ?? `缺少运行依赖: ${missingDependencies.join(", ")}`,
            missingCapabilities,
            missingDependencies,
          };
        } else {
          warning = {
            code: "missing-capabilities",
            message: `缺少应用前置能力 (${missingCapabilities.join(", ")})，已暂停注入以防幻觉。`,
            missingCapabilities,
            missingDependencies,
          };
        }
      }

      const enabled = this.state.enabledByKey[key] !== false;
      const updateAvailable = Boolean(
        customCopy && (customCopy.baseOfficialVersion !== conn.version || customCopy.baseOfficialDigest !== conn.digest),
      );

      out.push({
        key,
        sourceKey: formatManagedSkillSourceKey(tuple),
        tuple,
        scope: "app",
        appName: app.name,
        connectorLabel: "应用级",
        rawName: cfg.name,
        displayName: cfg.name,
        description: cfg.description,
        content: effectiveContent,
        officialVersion: conn.version,
        officialDigest: conn.digest,
        requiresCapabilities: reqCaps,
        optionalCapabilities: optCaps,
        requiredDependencies: reqDeps,
        enabled,
        available,
        injectable: enabled && available,
        isCustomCopy: Boolean(customCopy),
        updateAvailable,
        ...(updateAvailable ? { upstreamVersion: conn.version } : {}),
        ...(warning ? { warning, unavailableReason: warning.message } : {}),
      });
    }
  }
}
