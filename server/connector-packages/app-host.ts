import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { writeFileAtomic } from "../atomic.ts";
import { readOpenX, type OpenXSnapshot } from "./openx.ts";
import { CatalogRefresh } from "./catalog-refresh.ts";
import { connectorProblem } from "./problem.ts";
import { readAsset, readPackageAsset } from "./download.ts";
import { compareVersions, type PublicSource } from "./format.ts";
import { appEntry, pair, readPair, unpack, type Pair, type DynamicPackage } from "./app-catalog.ts";

const approval = z.strictObject({
  bot: z.string().min(1), account: z.string().max(128), write: z.boolean(), profile: z.string(), instance: z.string(),
});
const item = z.strictObject({ appId: z.string(), name: z.string(), type: z.enum(["mcp", "web"]), entry: appEntry, data: z.string().max(90000), enabled: z.boolean(), grant: approval.optional() });
type Item = z.infer<typeof item>;
const storage = z.strictObject({
  pair, installed: z.array(item).max(128), history: z.array(appEntry).max(1024),
});
type Action = "enable" | "disable" | "disconnect" | "uninstall" | "authorize";
type Grant = z.infer<typeof approval>;
export interface AppBot { id: string; name?: string; profile: string }
export interface ActiveApp {
  key: string; pkg: DynamicPackage; grant: Grant; valid(): boolean;
}

export class AppHost {
  readonly source: PublicSource;
  readonly kind: "enterprise" | "public";
  private readonly path: string;
  private state?: z.infer<typeof storage>;
  private catalog?: ReturnType<typeof readPair>;
  private snapshot?: OpenXSnapshot;
  private plans = new Map<string, { token: string; expires: number; sha: string; digest?: string }>();
  private readonly checks = new CatalogRefresh();
  private problem?: ReturnType<typeof connectorProblem>;

  constructor(dir: string, source: PublicSource) {
    this.source = source;
    this.kind = source.kind ?? "public";
    this.path = join(dir, this.kind + "-apps.json");
    if (existsSync(this.path)) {
      const state = storage.parse(JSON.parse(readFileSync(this.path, "utf8")));
      this.catalog = readPair(state.pair, source);
      for (const record of state.installed) unpack(Buffer.from(record.data, "base64"), record.entry, source);
      this.state = state;
    } else mkdirSync(dir, { recursive: true });
  }

  private save(state: z.infer<typeof storage>) {
    storage.parse(state);
    writeFileAtomic(this.path, JSON.stringify(state), { mode: 0o600 });
    this.state = state;
  }

  private apply(data: Pair, snapshot?: OpenXSnapshot) {
    const next = readPair(data, this.source);
    const prev = this.catalog;
    if (next.expiresAt <= Date.now() || (prev && (next.sequence < prev.sequence
      || prev.revoked.some(hash => !next.revoked.includes(hash))
      || (next.sequence === prev.sequence && data.apps !== this.state?.pair.apps)))) throw Error("Stale catalog");
    const history = new Map(this.state?.history.map(entry => [entry.id, entry]));
    for (const entry of next.entries.values()) {
      const old = history.get(entry.id);
      if (old && (compareVersions(entry.version, old.version) < 0 || (entry.version === old.version && entry.sha256 !== old.sha256)))
        throw Error("Immutable version");
      history.set(entry.id, entry);
    }
    const installed = (this.state?.installed ?? []).map(record => {
      const id = record.entry.id;
      const parent = (catalog: typeof prev) => catalog?.apps.find(app => app.connectors.some(link => link.id === id))?.id;
      if (next.revoked.includes(record.entry.sha256) || !next.entries.has(id) || parent(prev) !== parent(next))
        return { ...record, enabled: false, grant: undefined };
      return record;
    });
    snapshot?.commit();
    this.save({ pair: data, installed, history: [...history.values()] });
    this.catalog = next;
    this.snapshot = snapshot;
  }

  async refresh(force = false) {
    return this.checks.run(this.source.mode === "openx", force, async signal => {
      if (this.source.mode) {
        const snapshot = await readOpenX(this.source, dirname(this.path), signal);
        this.apply(snapshot.pair, snapshot);
        this.problem = undefined;
        return;
      }
      const read = async (file: string) => (await readAsset(this.source, file, 262144, signal)).toString();
      const apps = await read("applications.json");
      this.apply({ apps, catalog: await read("connectors-v3.json") });
    }).catch(error => {
      if (this.source.mode) this.problem = connectorProblem(error) ?? "catalog";
      throw error;
    });
  }

  private usable(id: string) {
    const current = this.catalog;
    const entry = current?.entries.get(id);
    if (!current || current.expiresAt <= Date.now() || current.sequence < (this.source.minimumSequence ?? 0) || !entry || entry.format !== "dynamic"
      || ((entry.platform || entry.url) && (entry.platform ?? "win32-x64") !== this.source.platform)
      || compareVersions(this.source.hostVersion.replace(/-rc\.\d+$/, ""), entry.minHost) < 0) return;
    return entry;
  }

  private allowed(pkg: DynamicPackage) {
    const origins = this.kind === "public" ? process.env.AI_BOT_PUBLIC_APP_ORIGINS : process.env.AI_BOT_ENTERPRISE_APP_ORIGINS;
    return !!origins?.split(",").map(value => value.trim()).includes(new URL(pkg.config.url).origin);
  }

  private get(id: string) { return this.state?.installed.find(item => item.entry.id === id); }

  private load(record: Item) {
    const pkg = unpack(Buffer.from(record.data, "base64"), record.entry, this.source);
    const link = this.catalog?.apps.flatMap(app => app.connectors).find(link => link.id === pkg.id);
    if (link?.type !== pkg.type || this.catalog?.revoked.includes(record.entry.sha256)) return;
    return pkg;
  }

  list() {
    const apps = (this.catalog?.apps ?? []).map(app => ({ ...app, connectors: [...app.connectors] }));
    for (const record of this.state?.installed ?? []) {
      if (this.catalog?.entries.has(record.entry.id)) continue;
      let app = apps.find(candidate => candidate.id === record.appId);
      if (!app) {
        app = { id: record.appId, name: record.name, description: "", category: "other", connectors: [] };
        apps.push(app);
      }
      app.connectors.push({ id: record.entry.id, type: record.type });
    }
    return apps.flatMap(app => {
      const sources = app.connectors.flatMap(link => {
        if (this.catalog?.entries.get(link.id)?.format === "legacy") return [];
        const current = this.get(link.id);
        const offer = this.usable(link.id);
        const online = !this.source.mode || (!!this.snapshot && !this.problem);
        if (!online && !current) return [];
        const pkg = current && this.load(current);
        const allowed = !!pkg && !!offer && this.allowed(pkg);
        return [{
          key: this.kind + ":" + link.id, type: link.type, version: current?.entry.version, digest: current?.entry.sha256,
          revoked: !!current && !pkg, enabled: current?.enabled, allowed, url: pkg?.config.url, write: pkg?.type === "web" && !!pkg.config.submit,
          tools: pkg?.type === "mcp" ? pkg.config.tools : undefined, available: online ? offer?.version : undefined, problem: this.problem,
          update: online && !!offer && !!current && current.entry.sha256 !== offer.sha256,
          connected: allowed && !!current?.enabled && !!current.grant, bot: current?.grant?.bot, account: current?.grant?.account,
        }];
      });
      return sources.length ? [{ id: this.kind + ":" + app.id, name: app.name, description: app.description,
        category: app.category, connected: sources.some(s => s.connected), update: sources.some(s => s.update), sources }] : [];
    });
  }

  prepare(id: string) {
    if (this.source.mode && (this.problem || !this.snapshot)) throw Error("Online catalog required");
    const entry = this.usable(id);
    if (!entry) throw Error("Unavailable");
    const token = randomUUID();
    this.plans.set(id, { token, digest: this.snapshot?.digest, sha: entry.sha256, expires: Date.now() + 120000 });
    return { token, version: entry.version, changes: entry.changes, bytes: entry.bytes };
  }

  async install(id: string, token: string, signal: AbortSignal, inUse = () => false) {
    const plan = this.plans.get(id);
    if (this.source.mode && plan?.token === token) await this.refresh(true);
    const entry = this.usable(id);
    if (!plan || plan.token !== token || plan.expires < Date.now() || !entry || plan.digest !== this.snapshot?.digest || plan.sha !== entry.sha256) throw Error("Stale plan");
    this.plans.delete(id);
    const old = this.get(id);
    this.snapshot?.current();
    const bytes = await readPackageAsset(this.source, id + "/" + id + "-" + entry.version + ".aibot", entry.url, entry.bytes, signal);
    this.snapshot?.current();
    signal.throwIfAborted();
    const app = this.catalog?.apps.find(app => app.connectors.some(link => link.id === id));
    const pkg = unpack(bytes, entry, this.source);
    if (!app || plan.digest !== this.snapshot?.digest || inUse() || this.get(id) !== old || this.usable(id)?.sha256 !== entry.sha256
      || !app.connectors.some(link => link.id === id && link.type === pkg.type)) throw Error("Changed during download");
    const record = { appId: app.id, name: app.name, type: pkg.type, entry, data: bytes.toString("base64"), enabled: old?.enabled ?? true };
    this.replace(id, record);
  }

  private replace(id: string, record?: Item) {
    if (!this.state) throw Error("Missing catalog");
    this.plans.delete(id);
    const installed = this.state.installed.filter(item => item.entry.id !== id);
    if (record) installed.push(record);
    this.save({ ...this.state, installed });
  }

  manage(id: string, digest: string, action: Action, bot?: AppBot, account = "", write = false) {
    const current = this.get(id);
    if (!current || current.entry.sha256 !== digest) throw Error("Stale version");
    if (action === "uninstall") return this.replace(id);
    if (action === "enable" && (!this.load(current) || !this.usable(id))) throw Error("Unavailable");
    if (action === "disconnect" || action === "disable" || action === "enable")
      return this.replace(id, { ...current, enabled: action === "disconnect" ? current.enabled : action === "enable", grant: undefined });
    const pkg = this.load(current);
    if (action !== "authorize" || !bot || !current.enabled || !pkg || !this.allowed(pkg) || !this.usable(id)
      || (pkg.type === "web" && (!account.trim() || !bot.profile))
      || (write && (pkg.type !== "web" || !pkg.config.submit))) throw Error("Invalid grant");
    const grant = approval.parse({ bot: bot.id, account: account.trim(), write, profile: bot.profile, instance: randomUUID() });
    this.replace(id, { ...current, grant });
  }

  active(bot: AppBot): ActiveApp[] {
    return (this.state?.installed ?? []).flatMap(item => {
      const grant = item.grant;
      if (!grant || grant.bot !== bot.id || !item.enabled) return [];
      const pkg = this.load(item);
      if (!pkg || (pkg.type === "web" && grant.profile !== bot.profile)) return [];
      const valid = () => this.get(pkg.id) === item && !!this.usable(pkg.id) && this.allowed(pkg)
        && !this.catalog?.revoked.includes(item.entry.sha256);
      return valid() ? [{ key: this.kind + ":" + pkg.id, pkg, grant, valid }] : [];
    });
  }
}
