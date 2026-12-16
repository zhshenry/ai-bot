import type { WelinkMailOwner } from "../../shared/welink-mail.ts";
import type { WelinkMessages } from "./welink-messages.ts";

type Page = {
  reader: WelinkMessages;
  input: Record<string, unknown>;
  conversation: string;
  expires: number;
  cursors: Set<string>;
  bodies: Set<string>;
};
const scope = (owner: WelinkMailOwner, query: string) => JSON.stringify([owner.botId, owner.threadId, owner.turnId, query]);

export class WelinkCardPages {
  private pages = new Map<string, Page>();
  clear() { this.pages.clear(); }
  prune() {
    for (const [id, page] of this.pages) if (page.expires <= Date.now()) this.pages.delete(id);
  }
  remember(owner: WelinkMailOwner, reader: WelinkMessages, args: unknown, result: Record<string, unknown>) {
    if (result.kind !== "welink-messages" || typeof result.queryId !== "string" || typeof result.conversation !== "string" ||
        typeof result.queryStartedAt !== "number" || !args || typeof args !== "object") return;
    const input = args as Record<string, unknown>;
    const flags = Array.isArray(input.args) ? input.args : [];
    if (flags.some((v, i) => v === "--query-direction" ? Number(flags[i + 1]) === 1 : typeof v === "string" && v.startsWith("--query-direction=") && Number(v.split("=")[1]) === 1)) return;
    const id = scope(owner, result.queryId);
    this.prune();
    const page = this.pages.get(id) ?? { reader, input, conversation: result.conversation, expires: result.queryStartedAt + 600_000, cursors: new Set<string>(), bodies: new Set<string>() };
    this.pages.set(id, page);
    while (new Set([...this.pages.values()].map(value => value.reader)).size > 4 || this.pages.size > 200) this.pages.delete(this.pages.keys().next().value!);
  }
  hasBody(owner: WelinkMailOwner, query: string, key: string) {
    this.prune();
    return this.pages.get(scope(owner, query))?.bodies.has(key) === true;
  }
  async read(owner: WelinkMailOwner, query: string, cursor: string, original: boolean, signal: AbortSignal, allowed: (args: unknown) => boolean) {
    this.prune();
    const page = this.pages.get(scope(owner, query));
    if (!page || (!original && !page.cursors.has(cursor)) || !allowed(page.input)) return;
    const controls = page.input.messages as { start?: string; end?: string } | undefined;
    const result = await page.reader.call({ ...page.input, messages: { start: controls?.start, end: controls?.end, cursor } }, signal);
    this.prune();
    if (!allowed(page.input) || result.queryId !== query || result.conversation !== page.conversation ||
        result.nextCursor === cursor || this.pages.get(scope(owner, query)) !== page) return;
    if (typeof result.nextCursor === "string") page.cursors.add(result.nextCursor);
    if (Array.isArray(result.items)) for (const item of result.items) if (typeof item.bodyKey === "string") page.bodies.add(item.bodyKey);
    return result;
  }
}
