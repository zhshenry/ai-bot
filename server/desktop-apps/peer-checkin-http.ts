import type { DesktopPeerId } from "../../shared/desktop-peer.ts";
import { WorkBuddyError } from "./workbuddy-api.ts";

export interface PeerCheckinReply { status: number; body: Record<string, unknown>; date: string | null }
export type PeerCheckinRequest = (path: string, method: "GET" | "POST", signal: AbortSignal, headers?: Record<string, string>, body?: unknown) => Promise<PeerCheckinReply>;
export const checkinObject = (value: unknown): Record<string, any> => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, any> : {};
export const checkinText = (value: unknown): string => typeof value === "string" ? value : "";

export function peerCheckinRequest(id: DesktopPeerId, origin = id === "qoder-cn-desktop" ? "https://openapi.qoder.com.cn" : "https://api.trae.cn"): PeerCheckinRequest {
  const expected = id === "qoder-cn-desktop" ? "https://openapi.qoder.com.cn" : "https://api.trae.cn";
  if (origin !== expected && !/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin)) throw new WorkBuddyError("protocol");
  return async (path, method, signal, headers, body) => {
    if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) throw new WorkBuddyError("protocol");
    try {
      const response = await fetch(new URL(path, origin), { method, redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]), headers: { accept: "application/json", "content-type": "application/json", ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      const reader = response.body?.getReader(), chunks: Uint8Array[] = []; let size = 0;
      try {
        while (reader) { const { done, value } = await reader.read(); if (done) break; size += value.byteLength; if (size > 512 * 1024) throw new WorkBuddyError("protocol"); chunks.push(value); }
      } finally { await reader?.cancel().catch(() => {}); }
      const raw = Buffer.concat(chunks).toString("utf8");
      let parsed: Record<string, unknown>;
      try { parsed = raw ? checkinObject(JSON.parse(raw)) : {}; } catch { throw new WorkBuddyError("protocol"); }
      return { status: response.status, body: parsed, date: response.headers.get("date") };
    } catch (error) { if (error instanceof WorkBuddyError) throw error; signal.throwIfAborted(); throw new WorkBuddyError("network"); }
  };
}

export function checkinBody(reply: PeerCheckinReply): Record<string, any> {
  const code = reply.body.code ?? reply.body.Code, meta = checkinObject(checkinObject(reply.body.ResponseMetadata).Error);
  if (reply.status === 401 || [1001, "1001", 12153, "12153", "TOKEN_EXPIRE"].includes(code as string | number) || /token.*(?:expir|invalid)/i.test(checkinText(meta.Code))) throw new WorkBuddyError("auth");
  if (reply.status === 429 || [9074, "9074"].includes(code as string | number)) throw new WorkBuddyError("busy");
  if (reply.status === 403 || [9095, "9095", 11140, "11140"].includes(code as string | number)) throw new WorkBuddyError("blocked");
  if (reply.status < 200 || reply.status >= 300 || code !== undefined && ![0, "0", 200, "200"].includes(code as string | number) || reply.body.success === false || Object.keys(meta).length) throw new WorkBuddyError("protocol");
  return reply.body;
}
