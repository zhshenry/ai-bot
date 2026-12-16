import { readWeclawChatRegistry, type DesktopChatIdentity, type DesktopChat } from "./weclaw-chats.ts";
import { readWeclawAgentLinks, type WeclawAgentLink } from "./weclaw-desktop.ts";
import { WeclawFailure } from "./weclaw-gateway.ts";

export function desktopProfile(identity: DesktopChatIdentity, links: () => WeclawAgentLink[] = () => readWeclawAgentLinks(identity.env)) {
  const registry = readWeclawChatRegistry(identity.env, identity.account, identity);
  if (registry.state !== "verified") throw new WeclawFailure("Employee Assistant could not verify this account's Desktop history.", { reason: registry.reason, preflight: true });
  const index = new Map(registry.chats.map(chat => [chat.agentId, chat]));
  const owned = () => links().filter(link => index.has(link.agentId) && !index.get(link.agentId)?.sharedId);
  const verify = (target: WeclawAgentLink) => {
    const fresh = readWeclawChatRegistry(identity.env, identity.account, identity);
    if (fresh.state !== "verified" || !fresh.chats.some(chat => chat.agentId === target.agentId && !chat.sharedId) ||
      !links().some(row => row.agentId === target.agentId && row.groupId === target.groupId && row.sessionId === target.sessionId && row.directory === target.directory))
      throw new WeclawFailure("Desktop session ownership changed.", { reason: "source-changed", preflight: true });
  };
  return { identity, registry, owned, verify };
}

export function desktopRows(chats: DesktopChat[], links: WeclawAgentLink[]) {
  const byAgent = new Map<string, WeclawAgentLink[]>();
  for (const row of links) {
    const list = byAgent.get(row.agentId) ?? [];
    list.push(row);
    byAgent.set(row.agentId, list);
  }
  return chats.flatMap<DesktopChat & Partial<WeclawAgentLink> & { id: string; titleSource: string; desktopVisibility: string; readOnly: boolean; sendRestriction?: string }>(chat => {
    const targets = byAgent.get(chat.agentId);
    const meta = { agentId: chat.agentId, title: chat.title, projectId: chat.projectId, updated: chat.updated, titleSource: "desktop", desktopVisibility: "registered" };
    return targets?.length ? targets.map(link => ({ ...meta, ...link, id: link.sessionId, readOnly: false })) :
      [{ ...meta, id: chat.agentId, readOnly: true, sendRestriction: "history-only" }];
  });
}
