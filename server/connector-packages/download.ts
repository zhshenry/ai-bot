import { releaseUrl } from "./openx-url.ts";
import { getCACertificates } from "node:tls";
import { lstat, readFile, realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { publicConnectorSource, unifiedSource } from "./source.ts";
import { verifyCatalog, type PublicSource } from "./format.ts";
import { checkDownloadResponse, ConnectorFailure } from "./problem.ts";
import { remoteFetch, remoteRoute } from "../github/mcp-network.ts";

let enterpriseAgent: import("undici").Dispatcher1Wrapper | undefined;
export const enterpriseFetch: typeof fetch = async (input, init) => {
  const { Agent, Dispatcher1Wrapper } = await import("undici");
  // Enterprise URLs never inherit a global proxy dispatcher or desktop cookies.
  // Node 24's built-in fetch still uses the v1 dispatcher callbacks with Undici 8.
  enterpriseAgent ??= new Dispatcher1Wrapper(new Agent({ connect: {
    ca: [...new Set([...getCACertificates("default"), ...(process.platform === "win32" ? getCACertificates("system") : [])])],
    rejectUnauthorized: true,
  } }));
  const options = { ...init, dispatcher: enterpriseAgent };
  return fetch(input, options);
};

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

export class MissingCatalog extends Error {
  readonly path: string;
  constructor(path: string) {
    super(`Catalog not found: ${path}`);
    this.path = path;
  }
}

const OPTIONAL_CATALOG_FILES = new Set([
  "connectors-v2.json",
  "applications.json",
  "connectors-v3.json",
  "applications-v4.json",
  "connectors-v4.json",
]);

export interface ReadAssetOptions {
  /** Monotonic public catalog version floor: when >= 2, missing connectors-v2.json must never downgrade to V1. */
  minimumPublicVersion?: number;
}

export async function readLegacyCatalogWithVersion(
  source: PublicSource,
  limit: number,
  signal: AbortSignal,
  minimumPublicVersion = 0,
): Promise<{ bytes: Buffer; catalogVersion: 1 | 2 }> {
  if (source.kind !== "enterprise" && source.base === publicConnectorSource.base) {
    if (source.unified) {
      try {
        const bytes = await readPublicAsset(unifiedSource(source).base, "connectors-v2.json", limit, signal);
        if (!verifyCatalog(JSON.parse(bytes.toString("utf8")), source).versions)
          throw new ConnectorFailure("catalog", "Missing signed connector version history");
        return { bytes, catalogVersion: 2 };
      } catch (error) {
        if (!(error instanceof MissingCatalog)) throw error;
      }
    }
    try {
      const bytes = await readPublicAsset(source.base, "connectors-v2.json", limit, signal);
      return { bytes, catalogVersion: 2 };
    } catch (error) {
      if (!(error instanceof MissingCatalog)) throw error;
      if (minimumPublicVersion >= 2) {
        throw new ConnectorFailure("catalogRollback", "Public V2 catalog missing after V2 was accepted");
      }
    }
  }
  const bytes = await readAsset(source, "connectors.json", limit, signal, undefined, { minimumPublicVersion });
  return { bytes, catalogVersion: 1 };
}

export async function readAsset(source: PublicSource, path: string, limit: number, signal: AbortSignal,
  progress?: (bytes: number) => void, options?: ReadAssetOptions): Promise<Buffer> {
  if (source.kind !== "enterprise") {
    if (path === "connectors.json" && source.base === publicConnectorSource.base) {
      try {
        return await readPublicAsset(source.base, "connectors-v2.json", limit, signal, progress);
      } catch (error) {
        if (!(error instanceof MissingCatalog)) throw error;
        if ((options?.minimumPublicVersion ?? 0) >= 2) {
          throw new ConnectorFailure("catalogRollback", "Public V2 catalog missing after V2 was accepted");
        }
      }
    }
    return readPublicAsset(source.base, path, limit, signal, progress);
  }
  if (source.base.startsWith("file:")) {
    const root = await realpath(fileURLToPath(source.base));
    if (!/^(?:(?:connectors|applications|connectors-v3|applications-v4|connectors-v4)\.json|([a-z][a-z0-9-]{0,63})\/\1-\d+\.\d+\.\d+\.aibot)$/.test(path))
      throw new Error("Invalid enterprise asset");
    const file = resolve(root, path);
    let stat;
    try {
      stat = await lstat(file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === "ENOENT" && OPTIONAL_CATALOG_FILES.has(path)) {
        throw new MissingCatalog(path);
      }
      throw error;
    }
    if (!stat.isFile() || stat.size > limit || await realpath(file) !== file) throw new Error("Invalid enterprise file");
    const bytes = await readFile(file, { signal });
    if (bytes.length > limit) throw new Error("Enterprise asset too large");
    progress?.(bytes.length);
    return bytes;
  }
  if (source.mode === "openx") {
    if (new URL(source.base).origin !== "https://openx.huawei.com") throw Error("Invalid Pages source");
  } else if (!await source.company?.()) throw new ConnectorFailure("companyNetwork", "Company network unavailable");
  return readPublicAsset(source.base, path, limit, signal, progress, enterpriseFetch);
}

export async function readPackageAsset(source: PublicSource, path: string, url: string | undefined,
  bytes: number, signal: AbortSignal, progress?: (received: number) => void) {
  if (url === undefined || source.base.startsWith("file:"))
    return readAsset(source, path, bytes, signal, progress);
  if (source.kind !== "enterprise" || source.mode !== "openx") throw Error("Unexpected attachment");
  const target = releaseUrl(url);
  return download(target, path, bytes, AbortSignal.any([signal, AbortSignal.timeout(30000)]), progress, enterpriseFetch, true);
}

export async function readPublicAsset(base: string, path: string, limit: number, signal: AbortSignal,
  progress?: (bytes: number) => void, transport?: typeof fetch): Promise<Buffer> {
  const root = new URL(base);
  const url = new URL(path, root);
  if (root.protocol !== "https:" || root.username || root.password || root.search || root.hash
    || !root.pathname.endsWith("/") || url.origin !== root.origin || !url.pathname.startsWith(root.pathname)
    || url.username || url.password || url.search || url.hash) throw new Error("Invalid connector source");
  return download(url, path, limit, signal, progress, transport);
}

async function download(url: URL, path: string, limit: number, signal: AbortSignal,
  progress?: (bytes: number) => void, transport?: typeof fetch, exact = false): Promise<Buffer> {
  const timeout = new AbortController();
  const combined = AbortSignal.any([signal, timeout.signal]);
  combined.throwIfAborted();
  const expire = () => timeout.abort(new ConnectorFailure("timeout", "Connector download stalled"));
  let timer = setTimeout(expire, 30_000);
  try {
    const request = transport ?? connectorTransport(url.href);
    const response = await request(url, { signal: combined, redirect: "error", credentials: "omit", cache: "no-store" });
    await checkDownloadResponse(response);
    if (response.status !== 200 || response.redirected || (exact && response.headers.has("content-length")
      && Number(response.headers.get("content-length")) !== limit) || !response.body || Number(response.headers.get("content-length")) > limit) {
      await response.body?.cancel();
      if (response.status === 404 && OPTIONAL_CATALOG_FILES.has(path)) throw new MissingCatalog(path);
      if (transport === enterpriseFetch && url.origin === "https://openx.huawei.com" && response.status !== 200)
        throw new ConnectorFailure("openxHttp", "OpenX HTTP " + response.status);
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
    if (exact && received !== limit) throw new ConnectorFailure("integrity", "Unexpected attachment length");
    return Buffer.concat(chunks, received);
  } catch (error) {
    combined.throwIfAborted();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
