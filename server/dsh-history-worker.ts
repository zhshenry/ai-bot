import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import type { NativeConversationQuery } from "./native-conversations.ts";

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const limit = (query: NativeConversationQuery) => Math.max(1, Math.min(50, Math.trunc(query.limit || 20)));
const inside = (root: string, path: string) => {
  const rel = relative(realpathSync(root), realpathSync(path));
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new Error("DSH history is outside the configured store.");
};

async function main(input: { entry: string; root: string; compression: "zstd" | "none"; query: NativeConversationQuery }) {
  const require = createRequire(input.entry);
  const module = async (name: string) => import(pathToFileURL(require.resolve(name)).href);
  const persistenceFile = require.resolve("@deepseek-ai/dsh-session-persistence-jsonl");
  const version = JSON.parse(readFileSync(join(dirname(persistenceFile), "..", "package.json"), "utf8")).version;
  if (version !== "0.3.0-rc.1") throw Object.assign(new Error("This DSH persistence version has not been qualified for read-only local history."), { code: "unsupported-version" });
  const [{ Context }, { JsonlSessionPersistence }, session, { foldSurface }, { currentSessionMessageProjections },
    { modelSelectionProjectionDefinition: selection }, { foldSessionTitle }] = await Promise.all([
    module("@deepseek-ai/cordis"), module("@deepseek-ai/dsh-session-persistence-jsonl"), module("@deepseek-ai/dsh-session"),
    module("@deepseek-ai/dsh-session-store"), module("@deepseek-ai/dsh-session-format-catalog/message-projections"),
    module("@deepseek-ai/dsh-agent"), module("@deepseek-ai/dsh-session-title"),
  ]);
  if (session.SESSION_FORMAT_VERSION !== 4 || typeof JsonlSessionPersistence !== "function") throw new Error("Unsupported DSH history format.");
  let root: string;
  try { root = realpathSync(input.root); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT" || input.query.action !== "list") throw error;
    return { capabilities: { read: true, resume: true }, threads: [], nextCursor: null, source: "saved-native-log", liveStatus: "unknown" };
  }
  const ctx = new Context(), store = new JsonlSessionPersistence(ctx, { root: input.root, compression: input.compression });
  const signal = AbortSignal.timeout(25_000);
  let bytes = 0;
  const read = async (id: string) => {
    const before = await store.stat(id, { signal });
    if (!before?.location?.path || !Number.isSafeInteger(before.sizeBytes) || before.sizeBytes > 32 * 1024 * 1024) throw new Error("DSH history exceeds the read budget or has no verified artifact.");
    inside(input.root, before.location.path);
    bytes += before.sizeBytes;
    if (bytes > 64 * 1024 * 1024) throw new Error("DSH query exceeds the cumulative read budget.");
    // DSH 0.3.0-rc.1's read handle validates/decompresses historical generations without publishing migrations.
    const handle = await store.open(id, "read", { signal });
    try {
      const { events } = await handle.read(0, Number.MAX_SAFE_INTEGER, { signal });
      const after = await store.stat(id, { signal });
      if (before.revision !== after?.revision || handle.header.id !== id || events.length > 100_000) throw new Error("DSH history changed while reading. Refresh its list.");
      let modelState = selection.init();
      for (const event of events) modelState = selection.apply(modelState, event);
      const route = modelState.pending ?? modelState.lastUsed;
      const model = typeof route?.provider === "string" && route.provider && typeof route.model === "string" && route.model ? `${route.provider}/${route.model}` : undefined;
      const header = handle.header;
      if (header.origin === "subagent" || !isAbsolute(header.cwd ?? "")) throw new Error("This DSH history is not an original project conversation.");
      const thread = { id, title: String(foldSessionTitle(events)?.title ?? id).slice(0, 500), cwd: header.cwd,
        status: "notLoaded", ephemeral: false, ...(model ? { model } : {}), updatedAt: events.at(-1)?.time ?? header.createdAt };
      return { thread, events, revision: before.revision };
    } finally { await handle.close(); }
  };
  try {
    const query = input.query, count = limit(query), scope = hash([root, query.action, query.threadId ?? ""]);
    let cursor: { scope: string; revision: string; offset: number } | undefined;
    if (query.cursor) {
      try { cursor = JSON.parse(Buffer.from(query.cursor, "base64url").toString()); } catch { throw new Error("Invalid DSH history cursor."); }
      if (cursor?.scope !== scope || typeof cursor.revision !== "string" || !Number.isSafeInteger(cursor.offset) || cursor.offset < 0) throw new Error("Invalid DSH history cursor.");
    }
    const next = (revision: string, offset: number) => Buffer.from(JSON.stringify({ scope, revision, offset })).toString("base64url");
    if (query.action === "list") {
      const listed = (await store.list({ signal })).filter((row: any) => row.header.origin !== "subagent" && isAbsolute(row.header.cwd ?? ""))
        .sort((a: any, b: any) => b.header.createdAt - a.header.createdAt || String(a.header.id).localeCompare(b.header.id));
      if (listed.length > 10_000) throw new Error("DSH session list exceeds the query budget.");
      const revision = hash(listed.map((row: any) => [row.header.id, row.revision]));
      if (cursor && cursor.revision !== revision) throw new Error("DSH history changed between pages. Refresh its list.");
      const offset = cursor?.offset ?? 0, threads = [];
      for (const row of listed.slice(offset, offset + count)) threads.push((await read(row.header.id)).thread);
      return { capabilities: { read: true, resume: true }, threads, nextCursor: offset + threads.length < listed.length ? next(revision, offset + threads.length) : null,
        source: "saved-native-log", liveStatus: "unknown" };
    }
    if (!query.threadId) throw new Error("Choose an exact DSH session ID.");
    const { thread, events, revision } = await read(query.threadId);
    if (query.action === "inspect") return { thread, source: "saved-native-log", liveStatus: "unknown" };
    if (query.action !== "read") throw new Error("DSH local history is read-only.");
    if (cursor && cursor.revision !== revision) throw new Error("DSH history changed between pages. Refresh this transcript.");
    const surface = foldSurface(events, currentSessionMessageProjections), turns = [];
    for (const seq of [...surface.nodes].reverse()) {
      const message = session.deriveEventMessage(events[seq], surface.projectedMessages);
      if (message?.role !== "user" && message?.role !== "assistant") continue;
      const text = Array.isArray(message.content) ? message.content.filter((part: any) => part.type === "text" && typeof part.text === "string").map((part: any) => part.text).join("\n") : "";
      for (let start = 0; start < text.length; start += 4_000) turns.push({ id: `${seq}:${start}`, messages: [{ role: message.role, text: text.slice(start, start + 4_000) }] });
    }
    const offset = cursor?.offset ?? 0, page = []; let size = 0;
    for (const turn of turns.slice(offset, offset + count)) {
      const length = turn.messages[0]!.text.length;
      if (size + length > 8_000) break;
      size += length; page.push(turn);
    }
    return { thread, turns: page, nextCursor: offset + page.length < turns.length ? next(revision, offset + page.length) : null,
      source: "saved-native-log", liveStatus: "unknown", truncated: false };
  } finally { await ctx.fiber.dispose(); }
}

let input = "";
for await (const chunk of process.stdin) {
  input += chunk;
  if (input.length > 16_384) { process.exitCode = 1; break; }
}
try {
  if (process.exitCode) throw new Error("DSH query input exceeds its budget.");
  const value = JSON.parse(input);
  if (!isAbsolute(value.entry) || !isAbsolute(value.root) || !["zstd", "none"].includes(value.compression)) throw new Error("Invalid DSH history source.");
  console.log(JSON.stringify({ ok: true, result: await main(value) }));
} catch (error) {
  console.log(JSON.stringify({ ok: false, code: (error as { code?: string }).code === "unsupported-version" ? "unsupported-version" : "read-refused",
    text: "DSH local history is unsupported, changed, corrupt or outside its read budget. No session was changed; refresh the source or verify its native persistence version and configuration." }));
  process.exitCode = 1;
}
