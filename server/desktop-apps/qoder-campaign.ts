import { setTimeout as delay } from "node:timers/promises";
import type { CdpConnection, CdpSession } from "../browser/cdp/connection.ts";

type Tree = { frame: { id: string; url: string }; childFrames?: Tree[] };
const frames = (tree: Tree): Tree[] => [tree, ...(tree.childFrames ?? []).flatMap(frames)];
export async function queryQoderCampaign(cdp: CdpConnection, page: CdpSession, key: string, campaignId: unknown, signal: AbortSignal, source: () => Promise<{ url: string }>) {
  const campaign = await source(), url = new URL(campaign.url);
  if (url.protocol !== "https:" || !/(^|\.)qoder\.com\.cn$/.test(url.hostname) || url.port || url.username || url.password) throw new Error("Unverified Qoder activity origin.");
  const frameKey = `${key}_campaign`;
  await page.send("Runtime.evaluate", { expression: `(()=>{const previous=document.getElementById(${JSON.stringify(frameKey)});previous?.remove();const frame=document.createElement('iframe');frame.id=${JSON.stringify(frameKey)};frame.hidden=true;frame.sandbox='allow-same-origin';frame.src=${JSON.stringify(url.href)};document.body.appendChild(frame);})()`, returnByValue: true }, { pageWorld: true });
  let target: CdpSession = page, attached: string | undefined;
  try {
    let frameId: string | undefined;
    const deadline = Date.now() + 15000;
    while (!frameId) {
      signal.throwIfAborted();
      const { frameTree } = await page.send<{ frameTree: Tree }>("Page.getFrameTree");
      frameId = frames(frameTree).find(tree => tree.frame.url === url.href)?.frame.id;
      if (!frameId) {
        const { targetInfos } = await cdp.root.send<{ targetInfos: Array<{ type: string; url: string; targetId: string }> }>("Target.getTargets");
        const candidate = targetInfos.find(info => info.type === "iframe" && info.url === url.href);
        if (candidate) {
          const value = await cdp.root.send<{ sessionId: string }>("Target.attachToTarget", { targetId: candidate.targetId, flatten: true });
          attached = value.sessionId; target = cdp.session(attached)!;
          const own = await target.send<{ frameTree: Tree }>("Page.getFrameTree"); frameId = own.frameTree.frame.id;
        }
      }
      if (!frameId) { if (Date.now() >= deadline) throw new Error("Qoder native activity frame is unavailable."); await delay(100, undefined, { signal }); }
    }
    const world = await target.send<{ executionContextId: number }>("Page.createIsolatedWorld", { frameId, worldName: frameKey });
    signal.throwIfAborted();
    let date: string | undefined;
    const stop = target.on("Network.responseReceived", event => {
      const response = event.response as { url?: string; headers?: Record<string, unknown> } | undefined;
      if (event.frameId !== frameId || response?.url !== "https://openapi.qoder.com.cn/sash/api/v1/me/campaigns") return;
      const value = Object.entries(response.headers ?? {}).find(([name]) => name.toLowerCase() === "date")?.[1];
      if (typeof value === "string") date = value;
    });
    try {
      await target.send("Network.enable");
      const expression = `(${campaignRequest.toString()})(${JSON.stringify(typeof campaignId === "string" ? campaignId : null)})`;
      const result = await target.send<{ result: { value?: Record<string, unknown> }; exceptionDetails?: unknown }>("Runtime.evaluate", { expression, contextId: world.executionContextId, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails || !result.result.value) throw new Error("Qoder activity request is unverified. Read status before any retry.");
      return { ...result.result.value, date: result.result.value.date || date || null };
    } finally { stop(); await target.send("Network.disable").catch(() => {}); }
  } finally {
    if (attached) await cdp.root.send("Target.detachFromTarget", { sessionId: attached }).catch(() => {});
    await page.send("Runtime.evaluate", { expression: `document.getElementById(${JSON.stringify(frameKey)})?.remove()`, returnByValue: true }, { pageWorld: true }).catch(() => {});
  }
}

// Qoder CN 0.6.9 injects account/device headers into its registered campaign frame's XHR.
async function campaignRequest(campaignId: string | null) {
  if (campaignId !== null && !/^[\w-]{1,160}$/.test(campaignId)) throw new Error("Invalid daily activity ID.");
  const base = "https://openapi.qoder.com.cn/sash/api/v1/me/campaigns";
  const response = await new Promise<{ status: number; date: string | null; body: any }>((resolve, reject) => {
    const request = new (globalThis as any).XMLHttpRequest();
    request.open(campaignId ? "POST" : "GET", campaignId ? `${base}/${encodeURIComponent(campaignId)}/claim` : base);
    request.timeout = 8000; request.setRequestHeader("Content-Type", "application/json");
    request.onload = () => {
      try { if (request.responseText.length > 512000) throw new Error("Activity result exceeds budget."); resolve({ status: request.status, date: request.getResponseHeader("date"), body: JSON.parse(request.responseText) }); }
      catch { reject(new Error("Invalid activity result.")); }
    };
    request.onerror = request.ontimeout = () => reject(new Error("Unverified activity request."));
    request.send(campaignId ? "{}" : null);
  });
  if (response.status !== 200 || response.body?.code !== undefined && ![0, 200].includes(Number(response.body.code)) || response.body?.success === false) throw new Error("Native account cannot access the daily activity.");
  const data = response.body?.data;
  if (campaignId) return { date: response.date, confirmed: response.body?.code === 200 || response.body?.code === 0, data: { reward: data?.benefit?.amount ?? data?.credits ?? null } };
  const campaigns = Array.isArray(data?.campaigns) ? data.campaigns : Array.isArray(data) ? data : [];
  return { date: response.date, campaigns: campaigns.map((item: any) => ({ campaignId: item.campaignId ?? item.campaign_id, campaignKey: item.campaignKey ?? item.campaign_key, title: `${item.title ?? ""} ${(item.placements ?? []).map((value: any) => `${value.content?.zh?.title ?? ""} ${value.content?.en?.title ?? ""}`).join(" ")}`, claimStatus: item.claimStatus ?? item.claim_status, actionType: item.actionType ?? item.action_type, benefit: { kind: item.benefit?.kind, amount: item.benefit?.amount } })) };
}
