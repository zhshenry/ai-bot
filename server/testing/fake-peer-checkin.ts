import { createServer } from "node:http";
import { verify } from "node:crypto";
import type { DesktopPeerId } from "../../shared/desktop-peer.ts";
import { PeerCheckinApi } from "../desktop-apps/peer-checkin-api.ts";
import { peerCheckinRequest } from "../desktop-apps/peer-checkin-http.ts";
import type { PeerSource } from "../desktop-apps/peer-protocol.ts";
import type { PeerCheckinConnection } from "../desktop-apps/peer-checkin-connection.ts";

export async function startFakePeerCheckin(id: DesktopPeerId) {
  const state = { account: "owner", approved: true, pending200: false, checked: false, expired: false, claims: 0, refreshes: 0, readOffline: false, mode: "normal" as "normal" | "lost" | "accepted-lost" | "unauthorized" | "busy", now: Date.parse("2026-12-14T12:00:00+08:00"), access: "fixture-access", refresh: "fixture-refresh", device: "12345678901234", machine: "fixture-machine-1234567890", failRefresh: false };
  const calls: Array<{ path: string; method: string; body: Record<string, any>; headers: Record<string, any> }> = [];
  let publicKey = "";
  const server = createServer(async (req, res) => {
    let raw = ""; for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {}, url = new URL(req.url!, "http://127.0.0.1"), path = url.pathname;
    calls.push({ path, method: req.method!, body, headers: req.headers });
    res.setHeader("content-type", "application/json"); res.setHeader("date", new Date(state.now).toUTCString());
    const answer = (value: unknown, status = 200) => { res.statusCode = status; res.end(JSON.stringify(value)); };
    const issue = () => id === "trae-cn-desktop" ? { Result: { Token: state.access, RefreshToken: state.refresh, TokenExpireAt: new Date(Date.now() + 3600000).toISOString() } } : { token: state.access, refresh_token: state.refresh, expires_in: 3600000 };
    if (path.endsWith("/deviceToken/poll")) return answer(state.approved ? issue() : {}, state.approved || state.pending200 ? 200 : 202);
    if (path.endsWith("/deviceToken/refresh") || path.endsWith("/oauth/ExchangeToken")) {
      if (body.RefreshToken || body.refresh_token) {
        state.refreshes++;
        if (state.failRefresh || (body.RefreshToken ?? body.refresh_token) !== state.refresh) return answer({}, 401);
        if (id === "trae-cn-desktop") {
          const proof = body.DeviceProof;
          const data = ["POST", path, body.ClientID, body.RefreshToken, String(proof?.Timestamp), proof?.Nonce].join("\n");
          if (!publicKey || !verify("sha256", Buffer.from(data), publicKey, Buffer.from(proof?.Signature ?? "", "base64"))) return answer({}, 401);
        }
        state.access += "-new"; state.refresh += "-new"; state.expired = false;
      } else {
        if (body.AuthCode !== "fixture-auth-code" || !body.CodeVerifier || body.DeviceInfo?.DeviceID !== state.device) return answer({}, 400);
        publicKey = body.DeviceInfo.DevicePublicKey;
      }
      return answer(issue());
    }
    const token = String(req.headers.authorization ?? req.headers["x-cloudide-token"] ?? "").replace(/^(?:Bearer|Cloud-IDE-JWT) /, "");
    if (state.expired || token !== state.access) return answer({}, 401);
    if (path === "/api/v1/userinfo") return answer({ id: state.account, name: "Fixture Qoder" });
    if (path.endsWith("/GetUserInfo")) return answer({ Result: { UserID: state.account, ScreenName: "Fixture TRAE" } });
    const validDevice = id === "trae-cn-desktop" ? req.headers["x-device-id"] === state.device && body.req_source === 1 : req.headers["cosy-machinetoken"] === "fixture-machine-token";
    if (!validDevice) return answer({ code: 9095 }, 403);
    if (path.endsWith("/claim")) {
      state.claims++;
      if (state.mode === "unauthorized") return answer({}, 401);
      if (state.mode === "busy") return answer({ code: 9074 });
      if (state.mode !== "lost") state.checked = true;
      if (state.mode === "lost" || state.mode === "accepted-lost") return req.socket.destroy();
      return answer({ code: 0, data: { credits: 37, grantId: "fixture-grant" } });
    }
    if (state.readOffline) return req.socket.destroy();
    if (path.endsWith("/checkin_credits/status")) return answer({ code: 0, enable: true, checked_in: state.checked, credits: 37 });
    if (path === "/sash/api/v1/me/campaigns") return answer({ data: { campaigns: [{ campaignId: "daily", campaignKey: "daily_credits", actionType: "CLAIM_BENEFIT", claimStatus: state.checked ? "CLAIMED" : "CLAIMABLE", benefit: { kind: "CREDITS", amount: 37 } }] } });
    answer({}, 404);
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return { state, calls, origin, api: (source: () => PeerSource) => new PeerCheckinApi(id, source, { request: peerCheckinRequest(id, origin), now: () => state.now,
    device: () => ({ machineId: state.machine, ...(id === "trae-cn-desktop" ? { registeredId: state.device } : {}) }),
    native: async () => ({ machineToken: "fixture-machine-token", machineType: "PC", machineCode: "fixture-machine-code" }) }),
    close: async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); } };
}

export async function authorizeFakePeer(connection: PeerCheckinConnection, id: string): Promise<void> {
  const state = await connection.start(id), url = new URL(state.login!.url!);
  if (url.hostname === "www.trae.cn") {
    const callback = new URL(url.searchParams.get("auth_callback_url")!);
    callback.search = new URLSearchParams({ loginTraceID: url.searchParams.get("login_trace_id")!, authCodeInfo: JSON.stringify({ AuthCode: "fixture-auth-code" }) }).toString();
    if (callback.hostname !== "127.0.0.1") throw new Error("Wrong fixture callback");
    const response = await fetch(callback); if (response.status !== 200) throw new Error("Fixture callback rejected");
  }
  const until = Date.now() + 5000;
  while (!connection.current().connected) { if (Date.now() > until || connection.current().login?.state === "failed") throw new Error(`Fixture login failed: ${JSON.stringify(connection.current())}`); await new Promise(resolve => setTimeout(resolve, 10)); }
}
