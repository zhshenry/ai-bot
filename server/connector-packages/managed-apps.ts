import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { z } from "zod";
import { fromPairedDevice, isLoopbackHost, isProxied, ownerOrAdmin } from "../request-auth.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import { AppHost, type AppBot } from "./app-host.ts";
import { publicSource, enterpriseSource } from "./host.ts";
import { runWeb, webInput, type WebContext } from "./web.ts";
import { runAppMcp } from "./app-mcp.ts";

const call = z.strictObject({
  key: z.string().optional(), tool: z.string().optional(), input: z.record(z.string(), z.unknown()).optional(),
});
interface Turn {
  bot: AppBot;
  valid(): boolean;
  signal: AbortSignal;
  browser(): Promise<Pick<WebContext, "browser" | "target">>;
  takeover(): void;
  notify(key: string): void;
}
interface Pending { token: string; summary: string; answer(ok: boolean): void }

export class ManagedApps {
  private hosts: AppHost[] = [];
  private running = new Map<string, number>();
  private pending = new Map<string, Pending>();
  private bots: () => AppBot[];

  constructor(dataDir: string, version: string, bots: () => AppBot[]) {
    this.bots = bots;
    for (const get of [publicSource, enterpriseSource]) {
      try {
        const source = get(version);
        if (source) this.hosts.push(new AppHost(join(dataDir, "connector-packages"), source));
      } catch { console.warn("Application catalog disabled for this source."); }
    }
  }

  hasAccess(bot: AppBot) {
    return this.hosts.some(host => host.active(bot).length > 0);
  }

  private list() {
    const bots = this.bots();
    const active = new Set(this.hosts.flatMap(host => bots.flatMap(bot => host.active(bot).map(app => app.key))));
    const apps = this.hosts.flatMap(host => host.list()).map(app => {
      const sources = app.sources.map(source => {
        const pending = this.pending.get(source.key);
        return { ...source, connected: source.connected && active.has(source.key),
          pending: pending && { token: pending.token, summary: pending.summary } };
      });
      return { ...app, sources, connected: sources.some(source => source.connected) };
    });
    return { apps, bots: bots.map(({ id, name }) => ({ id, name })) };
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
      const [source, id, extra] = body.key.split(":");
      const host = this.hosts.find(h => h.kind === source);
      if (!host || !id || extra !== undefined) throw Error("Unknown application");
      const controller = new AbortController();
      res.once("close", () => controller.abort());
      if (body.action === "install" || body.action === "prepare") {
        if (this.running.has(body.key)) return json(res, 409, { error: "Application is in use", problem: "inUse" });
        if (body.batch) {
          const row = host.list().flatMap(app => app.sources).find(item => item.key === body.key);
          if (!row?.enabled || row.revoked || !row.update || row.digest !== body.digest || !!row.bot !== body.reauthorize)
            throw Error("Application changed");
        }
      }
      switch (body.action) {
        case "prepare": return json(res, 200, host.prepare(id));
        case "install": await host.install(id, body.token, controller.signal, () => this.running.has(body.key)); break;
        case "answer": {
          const pending = this.pending.get(body.key);
          if (!pending || pending.token !== body.token) throw Error("Expired");
          pending.answer(body.approve === true);
          return json(res, 200, {});
        }
        case "authorize": case "disconnect": case "disable": case "enable": case "uninstall":
          host.manage(id, body.digest, body.action, this.bots().find(b => b.id === body.bot), body.account, body.write === true);
          break;
        default: throw Error("Unknown operation");
      }
      this.pending.get(body.key)?.answer(false);
      return json(res, 200, {});
    } catch { return json(res, 409, { error: "Application unavailable or changed" }); }
  };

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
      try { turn.notify(key); } catch { reject(); }
    });
  }

  async invoke(raw: unknown, turn: Turn) {
    const { key, tool, input = {} } = call.parse(raw);
    if (!key) return this.execute(key, tool, input, turn);
    this.running.set(key, (this.running.get(key) ?? 0) + 1);
    try { return await this.execute(key, tool, input, turn); }
    finally {
      const left = this.running.get(key)! - 1;
      if (left) this.running.set(key, left);
      else this.running.delete(key);
    }
  }

  private async execute(key: string | undefined, tool: string | undefined, input: Record<string, unknown>, turn: Turn) {
    const active = this.hosts.flatMap(host => host.active(turn.bot).map(app => ({ ...app, host })));
    if (!turn.valid()) throw Error("Expired turn");
    if (!key) return active.map(({ key, pkg, grant }) => ({ key, type: pkg.type,
      tools: pkg.type === "mcp" ? pkg.config.tools : grant.write ? ["status", "query", "fill", "submit"] : ["status", "query"],
      fields: pkg.type === "web" && grant.write ? Object.keys(pkg.config.fields ?? {}) : undefined }));
    const app = active.find(item => item.key === key);
    if (!app || !tool || (app.host.source.company && !await app.host.source.company())) throw Error("Unavailable");
    const { grant, pkg } = app;
    const valid = () => !turn.signal.aborted && turn.valid() && app.valid();
    const approve = (details: object) => this.confirm(key, details, turn, valid);
    if (!valid()) throw Error("Changed");
    if (pkg.type === "mcp") {
      if (!pkg.config.tools.some(t => t.name === tool) || !await approve({ url: pkg.config.url, tool, input })) throw Error("Not approved");
      const result = await runAppMcp(pkg, tool, input, valid, turn.signal, app.host.kind);
      if (!valid()) throw Error("Changed");
      return result;
    }
    const request = webInput.parse({ ...input, action: tool });
    if ("values" in request && !grant.write) throw Error("Read only");
    const browser = await turn.browser();
    const result = await runWeb({ ...browser, approve,
      grant: () => valid() ? { url: pkg.config.url, account: grant.account, write: grant.write } : undefined,
    }, pkg.config, request);
    if (!valid()) throw Error("Changed");
    if (result.status === "takeover") turn.takeover();
    return result;
  }
}
