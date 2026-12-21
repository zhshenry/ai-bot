import { lstat, readFile, realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { publicConnectorSource } from "./source.ts";
import type { PublicSource } from "./format.ts";
import { checkDownloadResponse, ConnectorFailure } from "./problem.ts";
import { remoteFetch, remoteRoute } from "../github/mcp-network.ts";

export function connectorTransport(target: string): typeof fetch {
  const route = remoteRoute(target);
  if (!route?.proxy && !route?.pipe) return fetch;
  const request = remoteFetch(target, route);
  return async (input, init) => {
    const response = await request(input, init);
    await checkDownloadResponse(response, !!route.pipe);
    return response;
  };
}

export async function readAsset(source: PublicSource, path: string, limit: number, signal: AbortSignal,
  progress?: (bytes: number) => void): Promise<Buffer> {
  if (source.kind !== "enterprise") {
    if (path === "connectors.json" && source.base === publicConnectorSource.base) {
      try {
        return await readPublicAsset(source.base, "connectors-v2.json", limit, signal, progress);
      } catch (error) {
        if (!(error instanceof MissingCatalog)) throw error;
      }
    }
    return readPublicAsset(source.base, path, limit, signal, progress);
  }
  if (source.base.startsWith("file:")) {
    const root = await realpath(fileURLToPath(source.base));
    if (!/^(?:(?:connectors|applications|connectors-v3)\.json|([a-z][a-z0-9-]{0,63})\/\1-\d+\.\d+\.\d+\.aibot)$/.test(path)) throw new Error("Invalid enterprise asset");
    const file = resolve(root, path);
    const stat = await lstat(file);
    if (!stat.isFile() || stat.size > limit || await realpath(file) !== file) throw new Error("Invalid enterprise file");
    const bytes = await readFile(file, { signal });
    if (bytes.length > limit) throw new Error("Enterprise asset too large");
    progress?.(bytes.length);
    return bytes;
  }
  if (!await source.company?.()) throw new ConnectorFailure("companyNetwork", "Company network unavailable");
  return readPublicAsset(source.base, path, limit, signal, progress, fetch);
}

class MissingCatalog extends Error {}

export async function readPublicAsset(base: string, path: string, limit: number, signal: AbortSignal,
  progress?: (bytes: number) => void, transport?: typeof fetch): Promise<Buffer> {
  const root = new URL(base);
  const url = new URL(path, root);
  if (root.protocol !== "https:" || root.username || root.password || root.search || root.hash
    || !root.pathname.endsWith("/") || url.origin !== root.origin || !url.pathname.startsWith(root.pathname)
    || url.username || url.password || url.search || url.hash) throw new Error("Invalid connector source");
  const timeout = new AbortController();
  const combined = AbortSignal.any([signal, timeout.signal]);
  combined.throwIfAborted();
  const expire = () => timeout.abort(new ConnectorFailure("timeout", "Connector download stalled"));
  let timer = setTimeout(expire, 30_000);
  try {
    const request = transport ?? connectorTransport(url.href);
    const response = await request(url, { signal: combined, redirect: "error", credentials: "omit", cache: "no-store" });
    await checkDownloadResponse(response);
    if (response.status !== 200 || !response.body || Number(response.headers.get("content-length")) > limit) {
      await response.body?.cancel();
      if (response.status === 404 && path === "connectors-v2.json") throw new MissingCatalog();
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
  } catch (error) {
    combined.throwIfAborted();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
