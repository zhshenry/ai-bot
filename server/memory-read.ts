import { existsSync, lstatSync } from "node:fs";
import { recordTopicRead } from "./memory-navigation.ts";
import { hashMemoryText, MemoryStoreError, readMemoryDoc } from "./memory-store.ts";
import { memoryContextText, withoutExpired, withoutSuperseded } from "./memory-entries.ts";
import { MEMORY_FILE_MAX_BYTES, memoryDate, workspaceDir } from "./workspace.ts";

export const MEMORY_READ_PAGE_CHARS = 6_000;
const FIELDS = ["memoryFile", "memoryOffset", "memoryRevision", "memoryView"];
const ALLOWED = new Set(["fromBotId", "fromThreadId", "scope", ...FIELDS]);
const invalid = (message: string) => new MemoryStoreError("path", 400, message);

export function isMemoryReadQuery(params: URLSearchParams): boolean {
  return FIELDS.some(field => params.has(field));
}

export function readInternalMemoryPage(ownerId: string, file: string, options: {
  offset?: number; revision?: string; view?: "context" | "source";
} = {}) {
  const offset = options.offset ?? 0, view = options.view ?? "context";
  if (!Number.isSafeInteger(offset) || offset < 0) throw invalid("memoryOffset must be a nonnegative integer");
  if (view !== "context" && view !== "source") throw invalid("memoryView must be context or source");
  if (options.revision !== undefined && !/^[a-f0-9]{64}$/.test(options.revision)) throw invalid("invalid memory revision");
  if (offset > 0 && !options.revision) throw invalid("Continue with the memoryRevision returned by the previous page");
  const root = workspaceDir(ownerId);
  if (existsSync(root) && lstatSync(root).isSymbolicLink()) throw invalid("The memory workspace cannot be a link");
  const doc = readMemoryDoc(ownerId, file);
  if (Buffer.byteLength(doc.text, "utf8") > MEMORY_FILE_MAX_BYTES) throw new MemoryStoreError("too-large", 413, "Memory file exceeds the supported size");
  const text = view === "source" ? doc.text : memoryContextText(withoutSuperseded(withoutExpired(doc.text, memoryDate()).text));
  const revision = hashMemoryText(JSON.stringify([file, view, doc.hash, text]));
  if (options.revision && options.revision !== revision) throw new MemoryStoreError("conflict", 409, "Memory changed or the view differs; restart from offset 0");
  if (offset > text.length || (offset > 0 && /[\uD800-\uDBFF]/.test(text[offset - 1]) && /[\uDC00-\uDFFF]/.test(text[offset] ?? ""))) throw invalid("Use the next_offset returned by the previous page");
  let end = Math.min(text.length, offset + MEMORY_READ_PAGE_CHARS);
  if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1]) && /[\uDC00-\uDFFF]/.test(text[end])) end--;
  return { file, view, exists: doc.exists, text: text.slice(offset, end), offset, next_offset: end < text.length ? end : null, revision };
}

export function memoryReadResponse(ownerId: string, params: URLSearchParams, enabled: boolean) {
  try {
    if (!enabled) throw new MemoryStoreError("forbidden", 403, "Memory is disabled for this Bot");
    if (params.get("scope") !== "memory") throw invalid("Reading a memory file requires scope=memory");
    for (const key of params.keys()) {
      if (!ALLOWED.has(key) || params.getAll(key).length !== 1) throw invalid("A memory file read cannot be combined with other search modes");
    }
    const file = params.get("memoryFile");
    if (!file) throw invalid("memoryFile is required");
    const rawOffset = params.get("memoryOffset") ?? "0";
    if (!/^(0|[1-9]\d*)$/.test(rawOffset)) throw invalid("memoryOffset must be a nonnegative integer");
    const body = readInternalMemoryPage(ownerId, file, { offset: Number(rawOffset),
      revision: params.get("memoryRevision") ?? undefined, view: (params.get("memoryView") ?? "context") as "context" | "source" });
    if (body.exists && body.view === "context" && !body.offset && body.text.trim()) recordTopicRead(ownerId, file);
    return { status: 200, body };
  } catch (error) {
    if (!(error instanceof MemoryStoreError)) throw error;
    return { status: error.status, body: { error: error.message, code: error.code } };
  }
}
