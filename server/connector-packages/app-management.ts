import { managedSkillKeySchema, type ManagedSkillKey, type ResolvedManagedSkill } from "../../shared/app-skills.ts";
import { fromPairedDevice, isLoopbackHost, isProxied, ownerOrAdmin } from "../request-auth.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import { packageOrigins } from "./app-catalog.ts";
import { ManagedSkillStore } from "./managed-skills.ts";
import type { DependencyCheckResult } from "../../shared/app-capabilities.ts";
import type { AppBot, AppHost } from "./app-host.ts";
import { AppPriorityStore } from "./app-router.ts";
import { AppApprovals } from "./app-approval.ts";

interface Pending { token: string; summary: string; answer(ok: boolean): void }

export class AppManagement {
  protected hosts: AppHost[] = [];
  protected running = new Map<string, number>();
  protected pending = new Map<string, Pending>();
  readonly approvals = new AppApprovals();
  readonly skills: ManagedSkillStore;
  readonly priorities: AppPriorityStore;

  protected readonly bots: () => AppBot[];
  constructor(dataDir: string, bots: () => AppBot[]) {
    this.bots = bots;
    this.skills = new ManagedSkillStore(dataDir);
    this.priorities = new AppPriorityStore(dataDir);
  }

  resolveManagedSkills(bot: AppBot, checkDependency?: (dep: string) => DependencyCheckResult | undefined): ResolvedManagedSkill[] {
    return this.skills.resolveForBot(this.hosts, bot, checkDependency);
  }

  getAppPriority(source: "public" | "enterprise", appId: string): string[] {
    return this.priorities.getPriority(source, appId);
  }

  setAppPriority(source: "public" | "enterprise", appId: string, connectorIds: readonly string[]): void {
    this.priorities.setPriority(source, appId, connectorIds);
  }

  private list() {
    const bots = this.bots();
    const active = new Set(this.hosts.flatMap(host => bots.flatMap(bot => host.active(bot).map(app => app.key))));
    const apps = this.hosts.flatMap(host => host.list(bots)).map(app => {
      const sources = app.sources.map(source => {
        const pending = this.pending.get(source.key);
        return { ...source, connected: source.connected && active.has(source.key),
          pending: pending && { token: pending.token, summary: pending.summary } };
      });
      return { ...app, sources, connected: sources.some(source => source.connected) };
    });
    return { apps, bots: bots.map(({ id, name, restricted }) => ({ id, name, restricted })) };
  }

  route: RouteHandler = async ({ path, auth, req, res, json, method, readBody }) => {
    if (path !== "/api/managed-apps") return PASS;
    res.setHeader("Cache-Control", "no-store");
    if (!ownerOrAdmin(auth) || isProxied(req) || fromPairedDevice(req, auth) || !isLoopbackHost(req.headers.host))
      return json(res, 403, { error: "Local owner only" });
    if (method === "GET") return json(res, 200, this.list());
    if (method !== "POST" || req.headers["content-type"]?.split(";")[0].trim() !== "application/json")
      return json(res, 400, { error: "Expected a JSON request" });
    try {
      const body = await readBody(req);
      if (body.action === "refresh") {
        const results = await Promise.allSettled(this.hosts.map(host => host.refresh(body.manual === true)));
        return json(res, 200, { ...this.list(), offline: results.some(r => r.status === "rejected") });
      }
      if (body.action === "set-priority") {
        if ((body.source !== "public" && body.source !== "enterprise")
          || typeof body.appId !== "string" || !body.appId
          || !Array.isArray(body.connectorIds) || body.connectorIds.some((v: unknown) => typeof v !== "string")) {
          throw Error("Invalid priority payload");
        }
        this.setAppPriority(body.source, body.appId, body.connectorIds);
        return json(res, 200, { priority: this.getAppPriority(body.source, body.appId) });
      }
      if (body.action === "list-skills") {
        const bot = this.bots().find(b => b.id === body.bot);
        if (!bot) throw Error("Unknown bot");
        return json(res, 200, { skills: this.resolveManagedSkills(bot) });
      }
      if (body.action === "set-skill-enabled") {
        const tuple: ManagedSkillKey = managedSkillKeySchema.parse(body.tuple);
        if (typeof body.enabled !== "boolean") throw Error("Invalid enabled flag");
        this.skills.setEnabled(tuple, body.enabled);
        return json(res, 200, {});
      }
      if (body.action === "fork-skill") {
        const tuple: ManagedSkillKey = managedSkillKeySchema.parse(body.tuple);
        const bot = this.bots().find(b => b.id === tuple.botId);
        if (!bot) throw Error("Unknown bot");
        const target = this.resolveManagedSkills(bot).find(s =>
          s.tuple.source === tuple.source && s.tuple.appId === tuple.appId
          && s.tuple.connectorId === tuple.connectorId && s.tuple.skillId === tuple.skillId);
        if (!target) throw Error("Unknown managed skill");
        const copy = this.skills.forkToCustomCopy(target, typeof body.content === "string" ? body.content : undefined);
        return json(res, 200, { copy });
      }
      if (body.action === "update-skill-copy") {
        const tuple: ManagedSkillKey = managedSkillKeySchema.parse(body.tuple);
        if (typeof body.content !== "string") throw Error("Invalid content");
        const copy = this.skills.updateCustomCopy(tuple, body.content);
        return json(res, 200, { copy });
      }
      if (body.action === "switch-skill-official") {
        const tuple: ManagedSkillKey = managedSkillKeySchema.parse(body.tuple);
        this.skills.switchBackToOfficial(tuple);
        return json(res, 200, {});
      }
      const [source, id, extra] = body.key.split(":");
      const host = this.hosts.find(h => h.kind === source);
      if (!host || !id || extra !== undefined) throw Error("Unknown application");
      const controller = new AbortController();
      res.once("close", () => controller.abort());
      if (body.action === "install" || body.action === "prepare") {
        if (this.running.has(body.key)) return json(res, 409, { error: "Application is in use", problem: "inUse" });
        if (body.batch) {
          const row = host.list().flatMap(app => app.sources).find(item => item.key === body.key);
          if (!row?.enabled || row.revoked || !row.update || row.digest !== body.digest
            || (body.action === "install" && (typeof body.reauthorize !== "boolean" || row.reauthorize !== body.reauthorize)))
            throw Error("Application changed");
        }
      }
      switch (body.action) {
        case "prepare": {
          const pkg = await host.preview(id, controller.signal);
          const row = host.list().flatMap(app => app.sources).find(item => item.key === body.key);
          if (!row || (body.batch && (!row.enabled || row.revoked || !row.update || typeof row.reauthorize !== "boolean"))
            || (body.digest && body.digest !== row.digest)) throw Error("Stale plan");
          return json(res, 200, { ...host.prepare(id), origins: packageOrigins(pkg),
            reauthorize: row.reauthorize, addedCapabilities: row.addedCapabilities });
        }
        case "bind-account": case "set-default": case "reconnect": {
          const bot = this.bots().find(b => b.id === body.bot);
          const row = host.list(this.bots()).find(app => app.id === body.appId)?.sources.find(item => item.key === body.key);
          const inst = row?.instances.find(i => i.instanceId === body.instanceId);
          if (!row || !bot || !row.enabled || !row.allowed || row.digest !== body.digest || !inst
            || inst.accountIdentity !== body.accountIdentity || inst.unavailableBots.includes(bot.id)
            || (inst.ownerBotId && bot.id !== inst.ownerBotId) || (bot.restricted && inst.shared)) throw Error("Account unavailable");
          const binding = row.botGrants.find(g => g.botId === bot.id);
          if ((binding?.grantInstance ?? null) !== body.expectedGrant) throw Error("Binding changed");
          if (body.action === "reconnect") {
            if (binding?.instanceId !== inst.instanceId || inst.status !== "expired") throw Error("Invalid target");
            host.setInstanceStatus(inst.instanceId, "valid");
          } else {
            if (inst.status !== "valid") throw Error("Invalid account");
            if (body.action === "set-default") host.setDefaultInstance(id, inst.instanceId);
            else if (!binding) host.setBotCapabilities(id, row.digest!, bot, { instanceId: inst.instanceId, capabilities: {} });
            else host.switchBotInstance(id, bot.id, inst.instanceId, bot.restricted);
          }
          break;
        }
        case "install": await host.install(id, body.token, controller.signal, () => this.running.has(body.key)); break;
        case "create-instance": {
          if (typeof body.accountIdentity !== "string" || body.accountIdentity.length > 128) throw Error("Invalid accountIdentity");
          if (body.digest !== undefined) {
            const row = host.list().find(a => a.id === body.appId)?.sources.find(s => s.key === body.key);
            const bot = this.bots().find(b => b.id === body.ownerBotId);
            if (!bot || (bot.restricted && body.shared) || !row?.allowed || !row.enabled || body.digest !== row.digest)
              throw Error("Invalid connection");
          }
          const inst = host.createInstance(id, {
            accountIdentity: body.accountIdentity,
            accountLabel: typeof body.accountLabel === "string" ? body.accountLabel : undefined,
            vaultCredentialId: typeof body.vaultCredentialId === "string" ? body.vaultCredentialId : undefined,
            readOnly: typeof body.readOnly === "boolean" ? body.readOnly : undefined,
            ownerBotId: typeof body.ownerBotId === "string" ? body.ownerBotId : undefined,
            shared: body.shared === true,
          });
          return json(res, 200, { instance: inst });
        }
        case "answer": {
          const pending = this.pending.get(body.key);
          if (!pending || pending.token !== body.token) throw Error("Expired");
          pending.answer(body.approve === true);
          return json(res, 200, {});
        }
        case "authorize": {
          const bot = this.bots().find(b => b.id === body.bot);
          if (body.confirmedCapabilityIds !== undefined
            && (!Array.isArray(body.confirmedCapabilityIds) || body.confirmedCapabilityIds.some((v: unknown) => typeof v !== "string"))) {
            throw Error("Invalid confirmedCapabilityIds");
          }
          if (body.instanceId !== undefined && (typeof body.instanceId !== "string" || !body.instanceId.trim())) {
            throw Error("Invalid instanceId");
          }
          if (body.write !== undefined && typeof body.write !== "boolean") {
            throw Error("Invalid write flag");
          }
          const confirmedIds = body.confirmedCapabilityIds as string[] | undefined;
          const instanceId = typeof body.instanceId === "string" ? body.instanceId.trim() : undefined;
          const confirmingNew = body.confirmNew === true || (confirmedIds !== undefined && confirmedIds.length > 0);
          if (confirmingNew && !instanceId) {
            throw Error("New capability confirmation requires explicit instanceId binding");
          }
          if (body.appId !== undefined) {
            const row = host.list(this.bots()).find(a => a.id === body.appId)?.sources.find(s => s.key === body.key);
            const current = row?.botGrants.find(g => g.botId === bot?.id);
            const account = row?.instances.find(i => i.instanceId === instanceId);
            if (!row || !bot || !account || account.status !== "valid" || account.unavailableBots.includes(bot.id)
                || account.accountIdentity !== body.accountIdentity || (current?.grantInstance ?? null) !== body.expectedGrant
                || (current && current.instanceId !== instanceId)
                || Object.keys(body.capabilities ?? {}).some(key => !row.capabilities.some(c => c.id === key)))
              throw Error("Authorization target changed");
          }
          if (body.capabilities !== undefined) {
            if (!bot || typeof body.capabilities !== "object" || !body.capabilities || Array.isArray(body.capabilities)
              || Object.values(body.capabilities).some(v => typeof v !== "boolean")) {
              throw Error("Invalid capabilities");
            }
            host.setBotCapabilities(id, body.digest, bot, {
              capabilities: body.capabilities as Record<string, boolean>,
              instanceId,
              confirmNew: body.confirmNew === true,
              confirmedCapabilityIds: confirmedIds,
              confirmAccountSwitch: body.confirmAccountSwitch === true,
            });
            break;
          }
          host.manage(
            id,
            body.digest,
            "authorize",
            bot,
            body.account,
            typeof body.write === "boolean" ? body.write : undefined,
            confirmedIds ?? (body.confirmNew === true),
            instanceId,
          );
          break;
        }
        case "disconnect": case "disable": case "enable": case "uninstall":
          host.manage(id, body.digest, body.action, this.bots().find(b => b.id === body.bot));
          break;
        default: throw Error("Unknown operation");
      }
      this.approvals.recheck();
      this.pending.get(body.key)?.answer(false);
      return json(res, 200, {});
    } catch { return json(res, 409, { error: "Application unavailable or changed" }); }
  };


}
