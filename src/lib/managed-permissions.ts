import type { CapabilityDeclaration } from "../../shared/app-capabilities.ts";
import type { ConnectorProblem } from "../../shared/connector-packages.ts";

export interface Account {
  instanceId: string;
  accountIdentity: string;
  accountLabel: string;
  status: "valid" | "expired";
  readOnly: boolean;
  shared: boolean;
  denied: string[];
  unavailableBots: string[];
  ownerBotId?: string;
  browserProfileId?: string;
}
export type Bot = { id: string; name?: string; restricted?: boolean };
export interface Binding {
  botId: string;
  instanceId: string;
  capabilities: Record<string, boolean>;
  pendingCapabilities: string[];
  grantInstance: string;
  suspended: boolean;
}
export interface Source {
  problem?: ConnectorProblem;
  key: string; type: string; revoked?: boolean; version?: string; digest?: string; enabled?: boolean;
  connected: boolean; update: boolean; available?: string; url?: string; allowed: boolean;
  tools?: { name: string; description: string }[]; write?: boolean; bot?: string; account?: string;
  pending?: { token: string; summary: string };
  capabilities?: CapabilityDeclaration[]; instances?: Account[]; defaultInstanceId?: string; botGrants?: Binding[];
  reauthorize?: boolean; addedCapabilities?: string[]; description?: string; connectionState?: string;
}

export function connection(source: Source, bot: Bot) {
  const binding = source.botGrants?.find(g => g.botId === bot.id);
  const available = (source.instances ?? []).filter(i => (!i.ownerBotId || i.ownerBotId === bot.id)
    && !i.unavailableBots.includes(bot.id) && !(bot.restricted && i.shared));
  const valid = available.filter(i => i.status === "valid");
  const preferred = valid.find(i => i.instanceId === source.defaultInstanceId);
  const account = binding ? available.find(i => i.instanceId === binding.instanceId) : preferred ?? valid[0];
  return { source, bot, binding, account, preferred, valid };
}
export type Connection = ReturnType<typeof connection>;
export function canUse(account: Account, cap: CapabilityDeclaration, bot: Bot) {
  return !account.denied.includes(cap.id) && (cap.operation === "read" || !(account.readOnly || bot.restricted));
}
export function targets(c: Connection) {
  const { source, binding, account, bot } = c;
  if (!account || account.status !== "valid" || !source.enabled || !source.allowed || binding?.suspended) return [];
  return (source.capabilities ?? []).map(cap => {
    const permitted = canUse(account, cap, bot);
    return { account, cap, bot, source, binding, permitted, granted: permitted && binding?.capabilities[cap.id] === true,
      pending: !!binding?.pendingCapabilities.includes(cap.id), key: JSON.stringify([bot.id, source.key, account.instanceId, cap.id]) };
  });
}
export type Target = ReturnType<typeof targets>[number];
export function businessRows(items: Target[]) {
  const rows = new Map<string, Target[]>();
  for (const item of items) {
    const key = JSON.stringify([item.cap.id, item.account.accountIdentity]);
    const row = rows.get(key) ?? [];
    row.push(item);
    rows.set(key, row);
  }
  return [...rows.values()];
}
export function preset(items: Target[]) {
  const allowed = items.filter(i => i.permitted);
  if (!allowed.some(i => i.granted)) return "none";
  if (allowed.every(i => i.granted === (i.cap.operation === "read"))) return "read";
  return allowed.every(i => i.granted) ? "full" : "custom";
}
export type Change = { item: Target; grant: boolean };
export function grantRequests(appId: string, changes: Change[]) {
  const groups = new Map<string, Change[]>();
  for (const change of changes) {
    const item = change.item;
    if (change.grant === item.granted || !item.permitted) continue;
    const key = JSON.stringify([item.bot.id, item.source.key, item.account.instanceId]);
    const group = groups.get(key) ?? [];
    group.push(change);
    groups.set(key, group);
  }
  return [...groups.values()].map(group => {
    const { bot, source, account, binding } = group[0]!.item;
    return { action: "authorize", bot: bot.id, appId, key: source.key, digest: source.digest,
      instanceId: account.instanceId, accountIdentity: account.accountIdentity, expectedGrant: binding?.grantInstance ?? null,
      capabilities: Object.fromEntries(group.map(({ item, grant }) => [item.cap.id, grant])),
      confirmedCapabilityIds: group.filter(c => c.grant && c.item.pending).map(c => c.item.cap.id) };
  });
}
