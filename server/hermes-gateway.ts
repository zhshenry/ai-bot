import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import WebSocket from "ws";
import { nativeCliEnvironment } from "./native-cli-environment.ts";
import { execCli } from "./procs.ts";

export interface HermesSource {
  cli: string; environment: Record<string, string>; home: string; signal: AbortSignal; assertCurrent(): void;
}
export interface HermesGateway {
  instance: string; epoch: number;
  request(method: string, params: unknown): Promise<any>;
}
export const hermesPath = (value: string) => {
  let path = resolve(value);
  try { path = realpathSync(path); } catch {}
  return process.platform === "win32" ? path.toLowerCase() : path;
};
const integer = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0;
const protocol = "hermes-gateway-v1";

export async function withHermesGateway<T>(source: HermesSource, work: (rpc: HermesGateway) => Promise<T>): Promise<T> {
  source.signal.throwIfAborted();
  source.assertCurrent();
  let target: any;
  try {
    // Hermes gateway attach mints one single-use ticket without starting or replacing its owner.
    const output = await new Promise<string>((resolve, reject) => execCli(source.cli, ["gateway", "attach", "--json", "--timeout", "5"], {
      env: { ...nativeCliEnvironment(source.environment), HERMES_HOME: source.home }, cwd: source.home,
      timeout: 10_000, maxBuffer: 128 * 1024, signal: source.signal,
    }, (error, out) => error ? reject(new Error("Hermes gateway attach failed.")) : resolve(out)));
    target = JSON.parse(output);
  } catch { throw new Error("The connected Hermes CLI could not attach to its existing local gateway. Open a supported Hermes gateway first."); }
  const endpoint = target?.endpoint;
  let url: URL, origin: URL;
  try { url = new URL(target.url); origin = new URL(endpoint.api_origin); }
  catch { throw new Error("Hermes did not return a valid local gateway endpoint."); }
  if (target.state !== "ready" || target.protocol !== protocol || endpoint?.runtime_protocol !== 1
    || typeof endpoint.profile_id !== "string" || hermesPath(endpoint.profile_id) !== hermesPath(source.home)
    || typeof endpoint.instance_id !== "string" || !endpoint.instance_id || !integer(endpoint.authority_epoch)
    || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.protocol !== "ws:"
    || origin.protocol !== "http:" || url.host !== origin.host || url.pathname !== "/api/ws" || origin.pathname !== "/"
    || url.username || url.password || url.search || url.hash || origin.username || origin.password || origin.search || origin.hash
    || typeof target.ticket !== "string" || !/^[A-Za-z0-9_.-]{1,2048}$/.test(target.ticket)
    || !Array.isArray(target.protocols) || target.protocols.length !== 2 || target.protocols[0] !== protocol
    || target.protocols[1] !== `hermes-gateway-ticket.${target.ticket}`) {
    throw new Error("The Hermes gateway profile, protocol or local endpoint could not be verified.");
  }
  source.assertCurrent();
  const socket = new WebSocket(url, target.protocols, { handshakeTimeout: 8_000, maxPayload: 4 * 1024 * 1024, followRedirects: false });
  let next = 0, bytes = 0, failure: Error | undefined;
  const pending = new Map<number, { resolve(value: any): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>();
  const fail = (error: Error) => {
    failure ??= error;
    for (const item of pending.values()) { clearTimeout(item.timer); item.reject(error); }
    pending.clear();
  };
  const abort = () => { fail(new Error("Hermes session control was cancelled.")); socket.terminate(); };
  socket.on("error", () => fail(new Error("The Hermes local gateway connection failed.")));
  socket.on("close", () => fail(new Error("The Hermes control connection closed. Check the original session before repeating a write.")));
  socket.on("message", data => {
    if (failure) return;
    bytes += Buffer.byteLength(data.toString());
    if (bytes > 16 * 1024 * 1024) { fail(new Error("Hermes control output exceeds the query budget.")); socket.terminate(); return; }
    let value: any;
    try { value = JSON.parse(data.toString()); } catch { fail(new Error("Hermes returned an invalid gateway response.")); return; }
    if (!value || value.jsonrpc !== "2.0") { fail(new Error("Hermes returned an invalid gateway envelope.")); return; }
    if (value.method && value.id !== undefined) {
      socket.send(JSON.stringify({ jsonrpc: "2.0", id: value.id, error: { code: -32601, message: "Session control does not grant native permissions or execute tools." } }));
    } else if (!value.method && pending.has(value.id)) {
      const item = pending.get(value.id)!; pending.delete(value.id); clearTimeout(item.timer);
      if (value.error) item.reject(Object.assign(new Error(value.error.code === -32601
        ? "This Hermes gateway version does not support the selected operation." : "Hermes rejected the session operation."), { code: value.error.code }));
      else item.resolve(value.result);
    }
  });
  const request: HermesGateway["request"] = (method, params) => new Promise((resolve, reject) => {
    source.signal.throwIfAborted();
    if (failure) { reject(failure); return; }
    const id = ++next;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error("Hermes did not confirm the operation in time.")); }, 8_000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }), error => {
      if (error) fail(new Error("The Hermes request could not be delivered."));
    });
  });
  source.signal.addEventListener("abort", abort, { once: true });
  try {
    await new Promise<void>((resolve, reject) => {
      const aborted = () => reject(new Error("Hermes session control was cancelled."));
      source.signal.addEventListener("abort", aborted, { once: true });
      const done = (error?: Error) => { source.signal.removeEventListener("abort", aborted); if (error) reject(error); else resolve(); };
      socket.once("open", () => done());
      socket.once("error", () => done(new Error("The Hermes local gateway could not open.")));
      socket.once("close", () => done(new Error("The Hermes local gateway closed before opening.")));
      if (source.signal.aborted) aborted();
    });
    if (socket.protocol !== protocol) throw new Error("Hermes did not negotiate its native gateway protocol.");
    const runtime = await request("runtime.describe", {});
    if (runtime?.instance_id !== endpoint.instance_id || runtime.authority_epoch !== endpoint.authority_epoch
      || typeof runtime.profile_id !== "string" || hermesPath(runtime.profile_id) !== hermesPath(source.home)) {
      throw new Error("The Hermes runtime identity changed. Read its original source again.");
    }
    source.assertCurrent();
    return await work({ instance: endpoint.instance_id, epoch: endpoint.authority_epoch, request });
  } finally {
    source.signal.removeEventListener("abort", abort);
    fail(new Error("Hermes control connection finished."));
    // Closing this viewer must never stop the shared Hermes authority or its original terminal.
    socket.terminate();
  }
}
