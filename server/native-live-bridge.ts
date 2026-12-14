import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer, type Socket } from "node:net";
import { chmodSync, lstatSync, mkdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { homedir, tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

export const LIVE_BRIDGE_PROTOCOL = "aibot-native-control-v1";
export interface LiveSession {
  threadId: string; title: string; project: string; model?: string;
  status: "running" | "idle" | "notLoaded"; generation: number; pending: boolean;
}
export interface LiveAdapter {
  list(): Promise<LiveSession[]>;
  status(threadId: string): Promise<LiveSession>;
  write(action: "steer" | "queue" | "interrupt" | "rename", session: LiveSession, value: string, requestId: string): Promise<Record<string, unknown>>;
}
export const liveHash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const livePath = (value: string) => {
  let path = value; try { path = realpathSync(value); } catch {}
  return process.platform === "win32" ? path.toLowerCase() : path;
};
export function liveNativeHome(application: "pi" | "dsh") {
  const value = application === "pi" ? process.env.PI_CODING_AGENT_DIR : process.env.DSH_HOME;
  const home = homedir();
  return resolve(!value ? join(home, application === "pi" ? ".pi/agent" : ".dsh")
    : value === "~" ? home : /^~[/\\]/.test(value) ? join(home, value.slice(2)) : value);
}

export function liveBridgeDirectory(home: string): string {
  const root = realpathSync(home), target = join(root, "aibot-control");
  if (!lstatSync(root).isDirectory()) throw new Error("Native profile is not a directory.");
  try { if (lstatSync(target).isSymbolicLink() || !lstatSync(target).isDirectory()) throw new Error("Invalid native control directory."); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; mkdirSync(target, { mode: 0o700 }); }
  if (process.platform !== "win32") {
    const stat = lstatSync(target);
    if (stat.uid !== process.getuid?.() || (stat.mode & 0o077)) throw new Error("Native control directory must be private to its OS user.");
  }
  return target;
}

export function liveSessionKeys(application: string, home: string, instance: string, session: LiveSession) {
  const sessionKey = liveHash([application, livePath(home), session.threadId, livePath(session.project), session.model]);
  return { sessionKey, runtimeKey: liveHash([sessionKey, instance, session.generation, session.status, session.pending, session.title]) };
}

export function nativeSessionInside(home: string, file: string): void {
  const rel = relative(realpathSync(join(home, "sessions")), realpathSync(file));
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new Error("This session is outside the connected native profile.");
}

export async function startLiveBridge(application: "pi" | "dsh", home: string, entry: string, moduleFile: string, adapter: LiveAdapter) {
  const root = liveBridgeDirectory(home), instance = randomUUID(), token = randomBytes(32).toString("hex");
  const endpoint = process.platform === "win32" ? `\\\\.\\pipe\\aibot-live-${instance}` : join(tmpdir(), `aibot-live-${instance}.sock`);
  const manifest = join(root, `${instance}.json`), sockets = new Set<Socket>();
  const completed = new Map<string, { threadId: string; result: Record<string, unknown> }>();
  let closed = false;
  const validate = (session: LiveSession) => {
    if (!session.threadId || !isAbsolute(session.project) || !Number.isSafeInteger(session.generation) || session.generation < 0) throw new Error("Native session identity is unavailable.");
    return { ...session, title: session.title.slice(0, 200), ...liveSessionKeys(application, home, instance, session) };
  };
  const dispatch = async (request: any) => {
    if (closed || request?.protocol !== LIVE_BRIDGE_PROTOCOL || request.instance !== instance || typeof request.token !== "string"
      || request.token.length !== token.length || !timingSafeEqual(Buffer.from(request.token), Buffer.from(token))) throw new Error("Native control authentication failed.");
    if (request.action === "active_list") {
      const sessions = await adapter.list();
      return { sessions: sessions.slice(0, 20).map(validate), truncated: sessions.length > 20 };
    }
    if (typeof request.threadId !== "string" || !request.threadId || request.threadId.length > 4096) throw new Error("Choose one native session.");
    const current = validate(await adapter.status(request.threadId));
    if (current.threadId !== request.threadId) throw new Error("The original session changed.");
    if (request.action === "status") return { ...current, recentRequests: [...completed].filter(([, row]) => row.threadId === current.threadId).slice(-10).map(([requestId, row]) => ({ requestId, status: row.result.status })) };
    if (!["steer", "queue", "interrupt", "rename"].includes(request.action) || !/^[a-f0-9-]{36}$/.test(request.requestId ?? "")) throw new Error("Unsupported native control operation.");
    if (completed.has(request.requestId)) throw new Error("This native write was already submitted. Inspect its status; do not replay it.");
    if (request.sessionKey !== current.sessionKey || request.runtimeKey !== current.runtimeKey) throw new Error("The native session or execution changed. Check status again.");
    if ((request.action === "steer" || request.action === "interrupt") && current.status !== "running") throw new Error("The selected native execution ended.");
    if ((request.action === "steer" || request.action === "queue") && (typeof request.value !== "string" || !request.value.trim() || request.value.length > 4000)
      || request.action === "rename" && (typeof request.value !== "string" || !request.value.trim() || request.value.length > 200)) throw new Error("Invalid native control input.");
    const receipt = { threadId: current.threadId, status: "unverified", requestId: request.requestId };
    completed.set(request.requestId, { threadId: current.threadId, result: receipt });
    while (completed.size > 100) completed.delete(completed.keys().next().value!);
    try {
      const result = { ...await adapter.write(request.action, current, request.value ?? "", request.requestId), threadId: current.threadId, requestId: request.requestId };
      completed.set(request.requestId, { threadId: current.threadId, result });
      return result;
    } catch { return receipt; }
  };
  const server = createServer(socket => {
    sockets.add(socket); socket.setEncoding("utf8"); socket.setTimeout(15_000, () => socket.destroy());
    let data = "", answered = false;
    socket.on("error", () => {}); socket.on("close", () => sockets.delete(socket));
    socket.on("data", chunk => {
      if (answered) return;
      data += chunk.toString("utf8");
      if (Buffer.byteLength(data) > 24 * 1024) { socket.destroy(); return; }
      if (!data.includes("\n")) return;
      answered = true;
      void (async () => {
        try { const result = await dispatch(JSON.parse(data.slice(0, data.indexOf("\n")))); socket.end(`${JSON.stringify({ ok: true, result })}\n`); }
        catch { socket.end(`${JSON.stringify({ ok: false, error: "Native control rejected the request. Refresh status and check its source and authorization." })}\n`); }
      })();
    });
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(endpoint, () => { server.off("error", reject); resolve(); }); });
  if (process.platform !== "win32") chmodSync(endpoint, 0o600);
  server.unref(); server.on("error", () => {});
  writeFileSync(manifest, JSON.stringify({ protocol: LIVE_BRIDGE_PROTOCOL, application, home: livePath(home), entry: livePath(entry), pid: process.pid,
    instance, endpoint, token, moduleHash: createHash("sha256").update(readFileSync(moduleFile)).digest("hex"),
    runtimeHash: createHash("sha256").update(readFileSync(fileURLToPath(import.meta.url))).digest("hex") }), { mode: 0o600, flag: "wx" });
  const cleanup = () => {
    try { const saved = JSON.parse(readFileSync(manifest, "utf8")); if (saved.instance === instance) unlinkSync(manifest); } catch {}
  };
  process.once("exit", cleanup);
  return { instance, async close() {
    if (closed) return; closed = true; process.off("exit", cleanup); cleanup();
    for (const socket of sockets) socket.destroy();
    await new Promise<void>(resolve => server.close(() => resolve()));
  } };
}
