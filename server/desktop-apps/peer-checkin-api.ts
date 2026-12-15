import { randomBytes, sign } from "node:crypto";
import { hostname, release } from "node:os";
import type { DesktopPeerId } from "../../shared/desktop-peer.ts";
import type { WorkBuddyCheckin } from "../../shared/workbuddy.ts";
import type { PeerSource } from "./peer-protocol.ts";
import { beginPeerCheckin, peerCredential, TRAE_CHECKIN_CLIENT, type PeerCheckinCredential } from "./peer-checkin-auth.ts";
import { peerCheckinDevice, qoderCheckinDevice, type PeerCheckinDevice } from "./peer-checkin-device.ts";
import { checkinBody, checkinObject, checkinText, peerCheckinRequest, type PeerCheckinRequest } from "./peer-checkin-http.ts";
import { WorkBuddyError } from "./workbuddy-api.ts";

export interface PeerCheckinStatus { value: WorkBuddyCheckin; campaignId?: string; serverTime: number; seen: number }
const amount = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
export class PeerCheckinApi {
  private readonly request: PeerCheckinRequest;
  private readonly device: (source: PeerSource) => PeerCheckinDevice;
  private readonly native: typeof qoderCheckinDevice;
  private readonly now: () => number;
  private readonly id: DesktopPeerId;
  private readonly source: () => PeerSource;
  constructor(id: DesktopPeerId, source: () => PeerSource, deps: { request?: PeerCheckinRequest; device?: (source: PeerSource) => PeerCheckinDevice; native?: typeof qoderCheckinDevice; now?: () => number } = {}) {
    this.id = id; this.source = source;
    this.request = deps.request ?? peerCheckinRequest(id); this.device = deps.device ?? peerCheckinDevice; this.native = deps.native ?? qoderCheckinDevice; this.now = deps.now ?? Date.now;
  }
  private deviceInfo(auth: PeerCheckinCredential) {
    if (!auth.keys || !auth.registeredId) throw new WorkBuddyError("blocked");
    return { DeviceID: auth.registeredId, MachineID: auth.machineId, PlatformCode: "IDE_PC", DeviceType: "PC", DeviceName: hostname(), DeviceModel: "", ClientVersion: this.source().version, DevicePublicKey: auth.keys.publicKey, DeviceBrand: "", DeviceCPU: "", OSInfo: "Windows", OSVersion: release() };
  }
  begin(signal: AbortSignal) {
    const source = this.source(), device = this.device(source);
    if (this.id === "trae-cn-desktop" && !device.registeredId) throw new WorkBuddyError("blocked");
    return beginPeerCheckin(this.id, device, source.version, this.request, auth => this.deviceInfo(auth), signal);
  }
  async prepare(auth: PeerCheckinCredential, account: string, signal: AbortSignal): Promise<PeerCheckinCredential> {
    return this.id === "qoder-cn-desktop" ? { ...auth, native: await this.native(this.source(), account, signal) } : auth;
  }
  assertDevice(auth: PeerCheckinCredential): void {
    const device = this.device(this.source());
    if (device.machineId !== auth.machineId || device.registeredId !== auth.registeredId) throw new WorkBuddyError("changed");
  }
  private headers(auth: PeerCheckinCredential): Record<string, string> {
    if (this.id === "qoder-cn-desktop") {
      if (!auth.native) throw new WorkBuddyError("blocked");
      return { Authorization: `Bearer ${auth.accessToken}`, "User-Agent": "Qoder", "Cosy-ClientType": "10", "cosy-version": this.source().version, "cosy-machineid": auth.machineId, "cosy-machinetoken": auth.native.machineToken, "cosy-machinetype": auth.native.machineType, "cosy-machinecode": auth.native.machineCode, "cosy-machineos": "windows" };
    }
    if (!auth.registeredId) throw new WorkBuddyError("blocked");
    return { Authorization: `Cloud-IDE-JWT ${auth.accessToken}`, "x-device-id": auth.registeredId, "X-User-Region": "CN", "x-device-brand": "PC", "x-device-type": "PC", "x-os-version": "Windows", "x-app-version": this.source().version };
  }
  async account(auth: PeerCheckinCredential, signal: AbortSignal): Promise<{ id: string; name: string }> {
    const reply = this.id === "qoder-cn-desktop" ? await this.request("/api/v1/userinfo", "GET", signal, { Authorization: `Bearer ${auth.accessToken}` })
      : await this.request("/cloudide/api/v3/trae/GetUserInfo", "POST", signal, { "x-cloudide-token": auth.accessToken }, { ReqSource: "IDE", IDEVersion: this.source().version, GetUIDFusionInfo: true });
    const body = checkinBody(reply), value = checkinObject(body.Result ?? body.data ?? body);
    const id = checkinText(value.id ?? value.user_id ?? value.uid ?? value.UserID);
    if (!/^[\w.:~@-]{1,128}$/.test(id)) throw new WorkBuddyError("account");
    return { id, name: checkinText(value.name ?? value.username ?? value.user_name ?? value.ScreenName).slice(0, 128) || id };
  }
  async refresh(auth: PeerCheckinCredential, signal: AbortSignal): Promise<PeerCheckinCredential> {
    if (this.id === "qoder-cn-desktop") return peerCredential(this.id, checkinBody(await this.request("/api/v1/deviceToken/refresh", "POST", signal, undefined, { refresh_token: auth.refreshToken })), auth, this.now());
    if (!auth.keys) throw new WorkBuddyError("auth");
    const path = "/trae/api/v3/oauth/ExchangeToken", timestamp = Math.floor(this.now() / 1000), nonce = randomBytes(16).toString("hex");
    const signature = sign("sha256", Buffer.from(["POST", path, TRAE_CHECKIN_CLIENT, auth.refreshToken, String(timestamp), nonce].join("\n")), auth.keys.privateKey).toString("base64");
    return peerCredential(this.id, checkinBody(await this.request(path, "POST", signal, { "x-cloudide-token": auth.accessToken }, { ClientID: TRAE_CHECKIN_CLIENT, ClientSecret: "", RefreshToken: auth.refreshToken, DeviceInfo: this.deviceInfo(auth), DeviceProof: { Signature: signature, Timestamp: timestamp, Nonce: nonce }, IDEVersion: this.source().version })), auth, this.now());
  }
  async status(auth: PeerCheckinCredential, account: string, signal: AbortSignal): Promise<PeerCheckinStatus> {
    this.assertDevice(auth);
    const qoder = this.id === "qoder-cn-desktop", reply = await this.request(qoder ? "/sash/api/v1/me/campaigns" : "/trae/api/v2/ug/checkin_credits/status", qoder ? "GET" : "POST", signal, this.headers(auth), qoder ? undefined : { req_source: 1 });
    const body = checkinBody(reply), value = checkinObject(body.data ?? body), serverTime = Date.parse(reply.date ?? ""), seen = this.now();
    if (!Number.isFinite(serverTime) || Math.abs(seen - serverTime) > 5 * 60000) throw new WorkBuddyError("protocol");
    const period = new Date(serverTime + 8 * 3600000 - (qoder ? 10 * 3600000 : 0)).toISOString().slice(0, 10);
    let status: WorkBuddyCheckin["status"], reward: number | null, campaignId: string | undefined;
    if (qoder) {
      if (!Array.isArray(value.campaigns)) throw new WorkBuddyError("protocol");
      const campaigns = value.campaigns.map(checkinObject).filter(item => {
        const titles = Array.isArray(item.placements) ? item.placements.map((p: unknown) => { const content = checkinObject(checkinObject(p).content); return `${checkinObject(content.zh).title ?? ""} ${checkinObject(content.en).title ?? ""}`; }).join(" ") : "";
        return /daily|check.?in|每日|每天|签到/i.test(`${item.campaignKey ?? item.campaign_key ?? ""} ${titles}`) && checkinObject(item.benefit).kind === "CREDITS" && ["CLAIM_BENEFIT", "", undefined].includes(item.actionType ?? item.action_type);
      });
      if (campaigns.length > 1) throw new WorkBuddyError("protocol");
      const item = campaigns[0]; campaignId = item && checkinText(item.campaignId ?? item.campaign_id);
      if (item && (!campaignId || !/^[\w-]{1,160}$/.test(campaignId))) throw new WorkBuddyError("protocol");
      const state = item?.claimStatus ?? item?.claim_status;
      status = state === "CLAIMABLE" ? "ready" : ["CLAIMED", "GRANTED"].includes(state) ? "claimed" : ["PENDING", "PROCESSING", "CLAIMING"].includes(state) ? "pending" : "unavailable";
      reward = amount(item?.benefit?.amount);
    } else {
      if (value.enable === false) { status = "unavailable"; reward = null; }
      else { if (value.enable !== true || typeof value.checked_in !== "boolean") throw new WorkBuddyError("protocol"); status = value.checked_in ? "claimed" : "ready"; reward = amount(value.credits); }
    }
    return { value: { account, period, status, reward, claimedThisRequest: false }, campaignId, serverTime, seen };
  }
  assertPeriod(status: PeerCheckinStatus, expected: string): void {
    const qoder = this.id === "qoder-cn-desktop", now = status.serverTime + this.now() - status.seen, end = Date.parse(`${expected}T${qoder ? "10" : "00"}:00:00+08:00`) + 86400000;
    if (status.value.period !== expected || now >= end - 10000 || now < end - 86400000) throw new WorkBuddyError("changed");
  }
  async claim(auth: PeerCheckinCredential, status: PeerCheckinStatus, signal: AbortSignal): Promise<{ confirmed: boolean; reward: number | null }> {
    this.assertDevice(auth); this.assertPeriod(status, status.value.period);
    if (this.id === "qoder-cn-desktop" && !status.campaignId) throw new WorkBuddyError("changed");
    const path = this.id === "qoder-cn-desktop" ? `/sash/api/v1/me/campaigns/${encodeURIComponent(status.campaignId!)}/claim` : "/trae/api/v2/ug/checkin_credits/claim";
    const reply = await this.request(path, "POST", signal, this.headers(auth), this.id === "trae-cn-desktop" ? { req_source: 1 } : {});
    if (reply.status === 409) return { confirmed: false, reward: null };
    const body = checkinBody(reply), value = checkinObject(body.data ?? body), reward = amount(value.credits ?? value.credit ?? value.reward ?? value.benefit?.amount);
    return { confirmed: !!checkinText(value.grantId) || reward !== null && value.credit_delayed !== true, reward };
  }
}
