// Reads approved gallery templates from their raw.githubusercontent.com folder. Only files named by the manifest are read, with timeouts and byte caps.
import { namedFolderFiles, readShareFolder, SHARE_FOLDER_MAX_BYTES, type ShareFolder, type ShareFolderFiles } from "../shared/share-folder.ts";

type Fetcher = typeof fetch;
const MANIFEST_MAX_BYTES = 1_000_000;
const FOLDER_MANIFESTS = ["bot.md", "team.md"] as const;

export class GithubTemplateError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

async function fetchBody(url: string, maxBytes: number, fetcher: Fetcher, binary: boolean): Promise<string | Uint8Array | null> {
  let response: Response;
  try {
    response = await fetcher(url, { redirect: "error", signal: AbortSignal.timeout(10_000), headers: { accept: binary ? "image/*" : "text/plain, application/json" } });
  } catch {
    throw new GithubTemplateError("Couldn't reach GitHub. Check that you're online and try again.", 502);
  }
  if (response.status === 404) return null;
  if (!response.ok) throw new GithubTemplateError(`GitHub answered with an error (${response.status}). Try again in a few minutes.`, 502);
  if (Number(response.headers.get("content-length") ?? 0) > maxBytes) throw new GithubTemplateError("This template is larger than 4 MB.", 413);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > maxBytes) throw new GithubTemplateError("This template is larger than 4 MB.", 413);
  return binary ? bytes : new TextDecoder().decode(bytes);
}

async function fetchFolder(base: string, names: readonly string[], fetcher: Fetcher): Promise<ShareFolderFiles | null> {
  for (const name of names) {
    const manifest = await fetchBody(`${base}/${name}`, MANIFEST_MAX_BYTES, fetcher, false);
    if (manifest === null) continue;
    const files: ShareFolderFiles = { [name]: manifest };
    let total = typeof manifest === "string" ? manifest.length : manifest.byteLength;
    if (name === "bot.md" || name === "team.md") {
      for (const path of namedFolderFiles(String(manifest))) {
        const body = await fetchBody(`${base}/${path.split("/").map(encodeURIComponent).join("/")}`, SHARE_FOLDER_MAX_BYTES - total, fetcher, path.startsWith("avatars/"));
        if (body === null) continue;
        total += typeof body === "string" ? body.length : body.byteLength;
        files[path] = body;
      }
    }
    return files;
  }
  return null;
}

/** A template folder at a raw.githubusercontent.com address, through the folder reader. */
export async function fetchGithubFolder(base: string, fetcher: Fetcher = fetch): Promise<ShareFolder> {
  const files = await fetchFolder(base, FOLDER_MANIFESTS, fetcher);
  if (!files) throw new GithubTemplateError("No bot.md or team.md was found in that folder.", 404);
  return readShareFolder(files);
}
