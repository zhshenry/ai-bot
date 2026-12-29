import { z } from "zod";
import { adapterDeclaration } from "./connector-packages/adapter.ts";
import { activeConnector, type ActiveConnector } from "./connector-packages/runtime.ts";
import { localConnectorAllows } from "./desktop-apps/connector.ts";

const keys = (pattern: RegExp) => z.array(z.string().max(48).regex(pattern)).min(1).max(16);
const mapping = z.strictObject({
  sourceKinds: keys(/^(?!sub)[a-z][a-z0-9_]*$/i),
  childKinds: keys(/^sub_?agent[a-z0-9_]*$/i),
  childKeys: keys(/^sub_?agent$/i),
  guardian: keys(/^[a-z][a-z0-9_-]{2,}$/i),
  title: keys(/^(?:(?:display|thread|conversation|session)_?)?(?:name|title|preview)$/i),
  status: keys(/^(?:status_?)?(?:type|state|kind)$/i),
  data: keys(/^(?:data|items|results|rows|threads|turns|models)$/),
  cursor: keys(/^next_?(?:page_?)?(?:cursor|token)$/i),
  model: keys(/^(?:id|model(?:_?id)?)$/i),
  efforts: keys(/^(?:supported_?)?(?:reasoning_?)?efforts$/i),
  errors: z.record(z.string().regex(/^-?\d{1,10}$/), z.enum(["unsupported", "not-found", "denied"])),
});
type Mapping = z.infer<typeof mapping>;

export function codexMapping(code: string) {
  const value = adapterDeclaration(code, "codexMapping");
  if (value === undefined) return;
  const parsed = mapping.safeParse(value);
  if (!parsed.success) throw new Error("Invalid Codex mapping");
  return parsed.data;
}

function field(row: any, names: string[]) {
  if (row && typeof row === "object") for (const name of names) {
    if (Object.hasOwn(row, name) && row[name] != null) return row[name];
  }
}

function createAdapter(rules?: Mapping) {
  const child = (raw: any) => field(raw?.source, rules?.childKeys ?? ["subagent", "subAgent", "sub_agent"]);
  const spawn = (value: any) => value?.thread_spawn ?? value?.threadSpawn;
  return {
    sourceKinds(includeSubagents: boolean) {
      const main = rules?.sourceKinds ?? ["cli", "vscode", "exec", "appServer", "unknown"];
      const children = rules?.childKinds ?? ["subAgent", "subAgentReview", "subAgentCompact", "subAgentThreadSpawn", "subAgentOther"];
      return includeSubagents ? [...main, ...children] : [...main];
    },
    lineage(raw: any): { subagent?: true; parentThreadId?: string } {
      const origin = child(raw);
      if (!origin) return {};
      const parent = spawn(origin)?.parent_thread_id ?? spawn(origin)?.parentThreadId;
      return { subagent: true, ...(typeof parent === "string" && parent && parent !== raw.id ? { parentThreadId: parent } : {}) };
    },
    isGuardian(raw: any): boolean {
      const origin = child(raw);
      if (!origin) return false;
      const roles = [origin.other, spawn(origin)?.agent_role, spawn(origin)?.agentRole, origin.agentRole];
      return roles.some(role => typeof role === "string" && (rules?.guardian ?? ["guardian"]).includes(role));
    },
    page(raw: any) {
      const data = raw?.data ?? (rules && field(raw, rules.data));
      const nextCursor = raw && Object.hasOwn(raw, "nextCursor") ? raw.nextCursor : rules && field(raw, rules.cursor);
      if (!Array.isArray(data) || nextCursor != null && typeof nextCursor !== "string") throw new Error("Invalid Codex page");
      return { ...raw, data, nextCursor };
    },
    thread(raw: any) {
      if (!rules || !raw) return raw;
      const name = field(raw, rules.title);
      const type = raw.status?.type ?? field(raw.status, rules.status);
      return { ...raw, ...(typeof name === "string" && { name }),
        ...(typeof type === "string" && { status: { ...raw.status, type } }) };
    },
    model(row: any) {
      if (!rules || !row) return row;
      return { ...row, model: row.model ?? field(row, rules.model),
        supportedReasoningEfforts: row.supportedReasoningEfforts ?? field(row, rules.efforts),
        hidden: row.hidden || row.is_hidden, isDefault: row.isDefault ?? row.is_default };
    },
    error(code: number) {
      return rules?.errors[code];
    },
  };
}

const legacy = createAdapter();
const adapters = new WeakMap<ActiveConnector, typeof legacy>();

export function codexAdapter(application?: string) {
  if (application !== "codex" && application !== "codex-desktop") return legacy;
  const active = activeConnector(application);
  if (!localConnectorAllows(application, "session")) throw new Error("Codex connection unavailable");
  if (!active?.adapter) return legacy;
  let adapter = adapters.get(active);
  if (!adapter) {
    adapter = createAdapter(codexMapping(active.adapter));
    adapters.set(active, adapter);
  }
  return adapter;
}
