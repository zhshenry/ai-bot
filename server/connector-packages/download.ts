import { remoteFetch, remoteRoute } from "../github/mcp-network.ts";

export function connectorTransport(target: string): typeof fetch {
  const route = remoteRoute(target, process.env, "");
  return route?.proxy ? remoteFetch(target, route) : fetch;
}

export async function readPublicAsset(base: string, path: string, limit: number, signal: AbortSignal,
  progress?: (bytes: number) => void): Promise<Buffer> {
  const root = new URL(base);
  const url = new URL(path, root);
  if (root.protocol !== "https:" || root.username || root.password || root.search || root.hash
    || !root.pathname.endsWith("/") || url.origin !== root.origin || !url.pathname.startsWith(root.pathname)
    || url.username || url.password || url.search || url.hash) throw new Error("Invalid connector source");
  const timeout = new AbortController();
  const combined = AbortSignal.any([signal, timeout.signal]);
  combined.throwIfAborted();
  const expire = () => timeout.abort(new Error("Connector download stalled"));
  let timer = setTimeout(expire, 30_000);
  try {
    const request = connectorTransport(url.href);
    const response = await request(url, { signal: combined, redirect: "error", credentials: "omit", cache: "no-store" });
    if (response.status !== 200 || !response.body || Number(response.headers.get("content-length")) > limit) {
      await response.body?.cancel();
      throw new Error("Invalid connector download");
    }
    const chunks: Buffer[] = [];
    let received = 0;
    for await (const chunk of response.body) {
      combined.throwIfAborted();
      if (!chunk.length) continue;
      received += chunk.length;
      if (received > limit) throw new Error("Connector download too large");
      chunks.push(Buffer.from(chunk));
      timer.refresh();
      progress?.(received);
    }
    combined.throwIfAborted();
    return Buffer.concat(chunks, received);
  } finally {
    clearTimeout(timer);
  }
}
