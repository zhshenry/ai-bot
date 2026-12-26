import type { CdpSession, Params } from "./connection.ts";
import { graphqlRead } from "./graphql-read.ts";

type Request = {
  url: string; method: string; postData?: string;
  headers?: Record<string, string>; hasPostData?: boolean;
};
export type FetchPolicy = ((request: Request, resource: string, child: boolean, frame?: string) => boolean)
  & { detach?(): void };

export function fetchCoordinator(session: CdpSession, policy?: FetchPolicy, child = false) {
  return session.on("Fetch.requestPaused", (event: Params) => {
    const requestId = event.requestId;
    let allow = !policy;
    try {
      if (policy) allow = policy(event.request as Request, String(event.resourceType), child,
        typeof event.frameId === "string" ? event.frameId : undefined);
    } catch { allow = false; }
    void session.send(allow ? "Fetch.continueRequest" : "Fetch.failRequest",
      allow ? { requestId } : { requestId, errorReason: "BlockedByClient" }).catch(() => {});
  });
}

export interface WebAccess {
  business: string[];
  sso?: string[];
  asset?: string[];
  reads: string[];
  graphql?: string[];
  valid(): boolean;
  write?: { endpoint: string; method: string; values: Record<string, string>; used: boolean };
  blocked?: boolean;
}

function permits(access: WebAccess, req: Request, type: string, child: boolean): boolean {
  if (!access.valid()) return false;
  const url = new URL(req.url);
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.hash) return false;
  const business = access.business.includes(url.origin);
  const headers = new Map(Object.entries(req.headers ?? {}).map(([k,v]) => [k.toLowerCase(), v]));
  if (["x-http-method-override", "x-method-override", "x-http-method"].some(h => headers.has(h))) return false;
  if (["GET", "HEAD"].includes(req.method) && !req.hasPostData && !req.postData) {
    if (business && access.reads.includes(url.href)) return true;
    if (type === "Document") return !!access.sso?.includes(url.origin);
    return (business || !!access.asset?.includes(url.origin)) && ["Image", "Font", "Stylesheet", "Script", "Media"].includes(type);
  }
  if (child || !business || !req.postData || req.postData.length > 6 * 1024 * 1024 || !["XHR", "Fetch", "Document"].includes(type)) return false;
  const content = headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (req.method === "POST" && access.graphql?.includes(url.href))
    return content === "application/json" && graphqlRead(req.postData);
  const once = access.write;
  if (!once || once.used || once.endpoint !== url.href || req.method !== once.method) return false;
  const entries = content === "application/json" ? Object.entries(JSON.parse(req.postData))
    : content === "application/x-www-form-urlencoded" ? [...new URLSearchParams(req.postData)] : [];
  if (!entries.length || entries.length !== Object.keys(once.values).length || new Set(entries.map(([k]) => k)).size !== entries.length
    || entries.some(([k,v]) => typeof v !== "string" || !Object.hasOwn(once.values, k) || once.values[k] !== v)) return false;
  once.used = true;
  return true;
}

const active = new Map<string, WebAccess>();
const guarded = new Map<string, FetchPolicy>();
const writing = new Set<string>();

export function profileFetchPolicy(key: string): FetchPolicy | undefined {
  if (!active.has(key)) return;
  const documents = new Set<string>();
  const policy: FetchPolicy = (req, resource, child, frame) => {
    const access = active.get(key);
    if (!access || guarded.get(key) !== policy) return false;
    if (!child && resource === "Document" && frame) documents.add(frame);
    let allowed = false;
    try { allowed = permits(access, req, resource, child || !frame || !documents.has(frame)); }
    finally {
      const icon = req.method === "GET" && resource === "Other" && req.url.endsWith("/favicon.ico");
      if (!allowed && !icon && resource !== "Image" && resource !== "Font") access.blocked = true;
    }
    return allowed;
  };
  policy.detach = () => { if (guarded.get(key) === policy) guarded.delete(key); };
  guarded.set(key, policy);
  return policy;
}

export async function withWebAccess<T>(key: string, access: WebAccess, writeOrigin: string | undefined,
  run: (attached: () => boolean) => Promise<T>): Promise<T> {
  if (active.has(key) || writeOrigin && writing.has(writeOrigin)) throw Error("Application browser busy");
  active.set(key, access);
  if (writeOrigin) writing.add(writeOrigin);
  try { return await run(() => guarded.has(key)); }
  finally {
    active.delete(key);
    if (writeOrigin) writing.delete(writeOrigin);
  }
}
