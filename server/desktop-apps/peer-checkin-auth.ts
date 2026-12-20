import { createHash, generateKeyPairSync, randomBytes, randomInt } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { release } from "node:os";
import { z } from "zod";
import type { DesktopPeerId } from "../../shared/desktop-peer.ts";
import type { PeerCheckinDevice } from "./peer-checkin-device.ts";
import { checkinBody, checkinObject, checkinText, type PeerCheckinRequest } from "./peer-checkin-http.ts";
import { WorkBuddyError } from "./workbuddy-api.ts";

export const peerCheckinCredential = z.object({
  accessToken: z.string().min(1).max(32768), refreshToken: z.string().min(1).max(32768), expiresAt: z.number().finite(),
  machineId: z.string().min(16).max(128), registeredId: z.string().regex(/^\d{10,30}$/).optional(),
  native: z.object({ machineToken: z.string(), machineType: z.string(), machineCode: z.string() }).optional(),
  keys: z.object({ privateKey: z.string().max(4096), publicKey: z.string().max(4096) }).optional(),
}).strict();
export type PeerCheckinCredential = z.infer<typeof peerCheckinCredential>;
export interface PeerCheckinLogin { url: string; complete(): Promise<PeerCheckinCredential>; close(): void }
export const TRAE_CHECKIN_CLIENT = "ono9krqynydwx5";

function expiry(value: unknown): number {
  const date = typeof value === "number" ? value < 1e12 ? value * 1000 : value : typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(date) ? date : 0;
}
export function peerCredential(id: DesktopPeerId, body: Record<string, any>, previous: Omit<PeerCheckinCredential, "accessToken" | "refreshToken" | "expiresAt"> & Partial<PeerCheckinCredential>, now = Date.now()): PeerCheckinCredential {
  const value = id === "trae-cn-desktop" ? checkinObject(body.Result) : checkinObject(body.data ?? body);
  return peerCheckinCredential.parse({ ...previous, accessToken: value.Token ?? value.device_token ?? value.token,
    refreshToken: value.RefreshToken ?? value.refresh_token ?? previous.refreshToken,
    // Qoder CN 0.6.9 expresses expires_in in milliseconds.
    expiresAt: expiry(value.TokenExpireAt ?? value.expires_at) || (typeof value.expires_in === "number" && Number.isFinite(value.expires_in) && value.expires_in > 0 ? now + value.expires_in : 0) });
}

async function traeCallback(signal: AbortSignal) {
  const trace = randomBytes(16).toString("hex"); let resolve!: (code: string) => void, reject!: (error: unknown) => void, consumed = false;
  const result = new Promise<string>((yes, no) => { resolve = yes; reject = no; }); void result.catch(() => {});
  const server = createServer({ maxHeaderSize: 65536 }, (req, res) => {
    const address = server.address(), host = address && typeof address === "object" ? `127.0.0.1:${address.port}` : "";
    let url: URL; try { url = new URL(req.url ?? "/", `http://${host}`); } catch { res.writeHead(400).end(); return; }
    if (!["GET", "OPTIONS"].includes(req.method ?? "") || req.headers.host !== host || url.pathname !== "/authorize" || consumed || signal.aborted || (req.url?.length ?? 0) > 60000) { res.writeHead(404).end(); return; }
    if (req.headers.origin && req.headers.origin !== "https://www.trae.cn") { res.writeHead(403).end(); return; }
    if (req.headers.origin) { res.setHeader("Access-Control-Allow-Origin", "https://www.trae.cn"); res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS"); res.setHeader("Access-Control-Allow-Headers", "x-jwt-token"); if (req.headers["access-control-request-private-network"] === "true") res.setHeader("Access-Control-Allow-Private-Network", "true"); }
    if (req.method === "OPTIONS") { res.writeHead(204).end(); return; }
    let code = "", raw = url.searchParams.get("authCodeInfo") ?? "";
    for (let attempt = 0; attempt < 2; attempt++) { try { code = checkinText(checkinObject(JSON.parse(raw)).AuthCode); break; } catch { try { raw = decodeURIComponent(raw); } catch { break; } } }
    if (url.searchParams.get("loginTraceID") !== trace || !code || code.length > 16384) { res.writeHead(400).end(); return; }
    consumed = true; res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "content-security-policy": "default-src 'none'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'" });
    res.end('<!doctype html><meta charset="utf-8"><title>AI Bot</title><p>Return to AI Bot to check the connection.</p><script>history.replaceState(null,"",location.pathname)</script>'); resolve(code);
  });
  const close = () => { reject(new WorkBuddyError("auth")); signal.removeEventListener("abort", close); server.close(); server.closeAllConnections(); };
  signal.addEventListener("abort", close, { once: true }); server.requestTimeout = 10000;
  try {
    // A system-assigned port can fall on the Fetch blocked port list.
    for (let attempt = 0; attempt < 10; attempt++) {
      signal.throwIfAborted();
      try {
        server.listen(randomInt(49152, 65536), "127.0.0.1");
        await once(server, "listening", { signal });
        break;
      } catch (error) {
        if (!["EADDRINUSE", "EACCES"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
      }
    }
    signal.throwIfAborted();
    const address = server.address(); if (!address || typeof address === "string") throw new WorkBuddyError("network");
    return { url: `http://127.0.0.1:${address.port}/authorize`, trace, result, close };
  } catch (error) { close(); throw error; }
}

export async function beginPeerCheckin(id: DesktopPeerId, device: PeerCheckinDevice, version: string, request: PeerCheckinRequest, deviceInfo: (auth: PeerCheckinCredential) => unknown, signal: AbortSignal): Promise<PeerCheckinLogin> {
  const verifier = randomBytes(48).toString("base64url"), challenge = createHash("sha256").update(verifier).digest("base64url");
  if (id === "qoder-cn-desktop") {
    const nonce = randomBytes(16).toString("hex"), callback = new URL("https://qoder.cn/device/selectAccounts");
    // Qoder CN 0.6.9 uses this product client, without the retired QoderWork redirect.
    callback.search = new URLSearchParams({ challenge, challenge_method: "S256", nonce, machine_id: device.machineId, client_id: "732aef47-9cf2-46a2-95fe-4cebb5d0d1fa", sourceType: "Qoder" }).toString();
    const url = new URL("https://qoder.cn/users/sign-in"); url.search = new URLSearchParams({ biz_variant: "qoder", oauth_callback: callback.href }).toString();
    return { url: url.href, close() {}, async complete() {
      while (!signal.aborted) {
        const reply = await request(`/api/v1/deviceToken/poll?${new URLSearchParams({ nonce, verifier, challenge_method: "S256" })}`, "GET", signal);
        if (![202, 404].includes(reply.status)) {
          const body = checkinBody(reply), value = checkinObject(body.data ?? body);
          if (typeof (value.token ?? value.device_token) === "string" && typeof value.refresh_token === "string") return peerCredential(id, body, { machineId: device.machineId });
        }
        await delay(1500, undefined, { signal });
      }
      throw new WorkBuddyError("auth");
    } };
  }
  const callback = await traeCallback(signal), keys = generateKeyPairSync("ec", { namedCurve: "P-256", privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
  const seed = { machineId: device.machineId, registeredId: device.registeredId, keys, accessToken: "pending", refreshToken: "pending", expiresAt: 0 };
  const url = new URL("https://www.trae.cn/authorization");
  url.search = new URLSearchParams({ login_version: "1", auth_from: "trae", login_channel: "native_ide", plugin_version: device.pluginVersion ?? "local", auth_type: "local", client_id: TRAE_CHECKIN_CLIENT, redirect: "0", login_trace_id: callback.trace, auth_callback_url: callback.url, machine_id: device.machineId, device_id: device.registeredId!, x_device_id: device.registeredId!, x_machine_id: device.machineId, x_device_brand: "", x_device_type: "Windows", x_os_version: release(), x_app_version: version, x_app_type: "stable", code_challenge: challenge, code_challenge_method: "S256", doubao_passport: "1", loginScope: "toc" }).toString();
  return { url: url.href, close: callback.close, async complete() {
    try { const code = await callback.result; return peerCredential(id, checkinBody(await request("/trae/api/v3/oauth/ExchangeToken", "POST", signal, undefined, { ClientID: TRAE_CHECKIN_CLIENT, AuthCode: code, CodeVerifier: verifier, DeviceInfo: deviceInfo(seed), IDEVersion: version })), seed); }
    finally { callback.close(); }
  } };
}
