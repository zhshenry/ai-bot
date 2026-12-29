import type { BrowserDocumentFailure } from "../../shared/browser-source.ts";
import { localDevToolsUrl } from "../browser-dialogs.ts";
import type { RelayRead } from "../browser-page-health.ts";
import { connectCdp } from "../browser-sites.ts";
import type { CdpPage } from "./cdp/page.ts";

type Node = { nodeName?: string; attributes?: unknown[]; childNodeCount?: number; children?: Node[] };

export function emptyHtml(document: { root?: Node }) {
  const html = document.root?.children?.find(node => node.nodeName === "HTML");
  return !!html && !html.attributes?.length && html.children?.length === 2 &&
    ["HEAD", "BODY"].every(name => html.children?.some(n => n.nodeName === name && n.childNodeCount === 0 && !n.attributes?.length));
}

export function watchDocument(page: CdpPage, url: string, stopped: () => boolean) {
  const previous = page.documentResponse;
  return async (): Promise<BrowserDocumentFailure | undefined> => {
    const response = page.documentResponse;
    if (!response || response === previous || response.url?.split("#")[0] !== url.split("#")[0] ||
      response.status < 400 || response.status > 599 || !response.loaderId) return;
    const result = { status: response.status };
    const current = () => !stopped() && page.documentResponse === response && page.lifecycle.loaderId === response.loaderId;
    if (!current()) return result;
    const doc = await page.session.send("DOM.getDocument", { depth: 2 }, { timeoutMs: 400, readOnly: true }).catch(() => undefined);
    return doc && current() && emptyHtml(doc) ? { ...result, empty: true } : result;
  };
}

type FrameTree = { frameTree?: { frame?: { id?: string; parentId?: string; url?: string; loaderId?: string } } };

export function mainDocumentFailure(tree: FrameTree, target: string, url: string, failures: ReadonlyMap<string, number>) {
  const frame = tree.frameTree?.frame;
  if (!frame?.loaderId || frame.id !== target || frame.parentId || frame.url?.split("#")[0] !== url.split("#")[0]) return;
  const status = failures.get(frame.loaderId);
  if (status && status >= 400 && status <= 599) return { status };
}

export async function relayDocumentFailure(read: RelayRead, url: string, target: unknown, failures: ReadonlyMap<string, number>,
  stopped: () => boolean): Promise<BrowserDocumentFailure | undefined> {
  if (stopped() || !failures.size) return;
  const tabs = (await read({ action: "tab_list" }))?.data?.tabs;
  const active = Array.isArray(tabs) && tabs.find(tab => tab?.active === true);
  if (!active || typeof active.targetId !== "string" || target && active.targetId !== target || stopped()) return;
  const endpoint = localDevToolsUrl((await read({ action: "cdp_url" }))?.data?.cdpUrl);
  if (!endpoint || stopped()) return;
  const cdp = await connectCdp(endpoint, 400);
  try {
    if (stopped()) return;
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId: active.targetId, flatten: true });
    if (typeof sessionId !== "string" || stopped()) return;
    const tree = () => cdp.send("Page.getFrameTree", {}, sessionId) as Promise<FrameTree>;
    const before = await tree();
    // The relay's Document list includes same-URL subframes. Only the root loader identifies the main request.
    const result = mainDocumentFailure(before, active.targetId, url, failures);
    if (!result || stopped()) return;
    const document = await cdp.send("DOM.getDocument", { depth: 2 }, sessionId).catch(() => undefined);
    if (stopped()) return;
    if (!document || !emptyHtml(document)) return result;
    const after = await tree().catch(() => undefined);
    if (!stopped() && after?.frameTree?.frame?.loaderId === before.frameTree?.frame?.loaderId) return { ...result, empty: true };
    return result;
  } finally { cdp.close(); }
}
