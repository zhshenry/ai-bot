import { createHash } from "node:crypto";
import { lstat, open, readFile, rm, type FileHandle } from "node:fs/promises";
import { join } from "node:path";
import { checkDownloadResponse, ConnectorFailure } from "../connector-packages/problem.ts";

export const tmeetArchive = {
  version: "1.1.5",
  bytes: 18_994_739,
  source: "https://registry.npmjs.org/@tencentcloud/tmeet/-/tmeet-1.1.5.tgz",
  digest: "JNjePhAxcJOvkXCd2PJk5jI/jGfevVlcH0mC1cXiMXSABKqiU2VeCbZr6P38K2zJd074vWigkPh6canHEV+9KQ==",
} as const;

const strongTag = /^"[!#-~]{1,256}"$/;

async function checkpoint(file: string) {
  const stat = await lstat(file).catch(() => undefined);
  if (!stat?.isFile() || stat.size > tmeetArchive.bytes + 512) return;
  const data = await readFile(file);
  const end = data.indexOf(10);
  if (end < 1 || end > 512) return;
  const [version, digest, tag] = data.toString("utf8", 0, end).split("\t");
  const bytes = data.subarray(end + 1);
  if (version === tmeetArchive.version && digest === tmeetArchive.digest && tag && strongTag.test(tag)
    && bytes.length > 0 && bytes.length < tmeetArchive.bytes) return { tag, bytes };
}

export async function downloadTmeet(dir: string, signal: AbortSignal, download: typeof fetch, progress?: (received: number) => void) {
  const { source, version, digest, bytes: total } = tmeetArchive;
  const file = join(dir, "tmeet.tgz.part");
  const saved = await checkpoint(file);
  const timeout = new AbortController();
  const combined = AbortSignal.any([signal, timeout.signal]);
  const timer = setTimeout(() => timeout.abort(new ConnectorFailure("timeout", "Tencent Meeting download stalled")), 30_000);
  let partial: FileHandle | undefined;
  let offset = saved?.bytes.length ?? 0;
  try {
    const request = (offset: number) => {
      combined.throwIfAborted();
      timer.refresh();
      return download(source, { redirect: "error", credentials: "omit", signal: combined, headers: {
        "Accept-Encoding": "identity",
        ...(offset && saved ? { Range: "bytes=" + offset + "-", "If-Range": saved.tag } : {}),
      } });
    };
    let response = await request(offset);
    if (saved && (response.status === 416 || response.status === 206 && (
      response.headers.get("etag") !== saved.tag
      || response.headers.get("content-range") !== "bytes " + offset + "-" + (total - 1) + "/" + total))) {
      await response.body?.cancel();
      await rm(file, { force: true });
      offset = 0;
      response = await request(0);
    }
    await checkDownloadResponse(response);
    if (response.status === 200) offset = 0;
    const encoding = response.headers.get("content-encoding");
    if (response.status !== (offset ? 206 : 200) || !response.body || encoding && encoding !== "identity"
      || Number(response.headers.get("content-length")) > total - offset) {
      await response.body?.cancel();
      throw new Error("Component download failed");
    }
    const chunks: Uint8Array[] = saved && offset ? [saved.bytes] : [];
    const tag = response.headers.get("etag");
    await rm(file, { force: true });
    if (tag && strongTag.test(tag)) {
      partial = await open(file, "wx", 0o600);
      await partial.writeFile([version, digest, tag].join("\t") + "\n");
      if (offset && saved) await partial.writeFile(saved.bytes);
    }
    timer.refresh();
    if (offset) progress?.(offset);
    for await (const chunk of response.body) {
      combined.throwIfAborted();
      if (!chunk.length) continue;
      if ((offset += chunk.length) > total) throw new Error("Component too large");
      chunks.push(chunk);
      await partial?.writeFile(chunk);
      timer.refresh();
      progress?.(offset);
    }
    combined.throwIfAborted();
    if (offset !== total) throw new Error("Unexpected component");
    const result = Buffer.concat(chunks);
    if (createHash("sha512").update(result).digest("base64") !== digest) throw new ConnectorFailure("integrity", "Unexpected component");
    return result;
  } catch (error) {
    combined.throwIfAborted();
    throw error;
  } finally {
    clearTimeout(timer);
    timeout.abort();
    if (partial) {
      await partial.close();
      if (offset >= total) await rm(file, { force: true });
    }
  }
}
