import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import qrcode from "qrcode-generator";
import type { ChannelLoginStatus } from "../../shared/im-channels.ts";
import { channelCredentials, weixinOrigin } from "./transport.ts";
import { WeixinClient } from "./weixin.ts";

export class WeixinLogin {
  private current: { abort: AbortController; view: ChannelLoginStatus; pin?: string } | null = null;
  private readonly client: WeixinClient;
  private readonly connect: (credentials: unknown, scanOwner?: string) => Promise<void>;
  constructor(connect: (credentials: unknown, scanOwner?: string) => Promise<void>, fixtureOrigin?: string) { this.connect = connect; this.client = new WeixinClient(fixtureOrigin); }
  status(): ChannelLoginStatus { return this.current?.view ?? { state: "idle" }; }
  cancel(id?: string): void { if (id && this.current?.view.id !== id) return; if (this.current) { this.current.pin = undefined; this.current.abort.abort(); } this.current = null; }
  pin(id: string, pin: string): void {
    if (this.current?.view.id !== id || this.current.view.state !== "need-pin" || !/^\d{4,12}$/.test(pin)) throw new Error("Invalid login PIN");
    this.current.pin = pin; this.current.view = { ...this.current.view, state: "waiting" };
  }
  async start(): Promise<ChannelLoginStatus> {
    this.cancel();
    const current = { abort: new AbortController(), view: { id: randomUUID(), state: "waiting" } as ChannelLoginStatus, pin: undefined as string | undefined }; this.current = current;
    try {
      const response = await this.client.request("/ilink/bot/get_bot_qrcode?bot_type=3", { body: { local_token_list: [] }, signal: current.abort.signal });
      if (current.abort.signal.aborted) return this.status();
      if (typeof response.qrcode !== "string" || !response.qrcode || response.qrcode.length > 4096 || typeof response.qrcode_img_content !== "string" || !response.qrcode_img_content || response.qrcode_img_content.length > 4096) throw new Error("Invalid Weixin QR code");
      const code = qrcode(0, "M"); code.addData(response.qrcode_img_content); code.make();
      current.view.image = code.createDataURL(4, 16);
      void this.poll(current, response.qrcode).catch(() => { if (!current.abort.signal.aborted) { current.pin = undefined; current.view = { id: current.view.id, state: "failed" }; } });
    } catch { if (!current.abort.signal.aborted) current.view = { id: current.view.id, state: "failed" }; }
    return this.status();
  }
  private async poll(current: NonNullable<WeixinLogin["current"]>, qr: string): Promise<void> {
    const deadline = AbortSignal.timeout(5 * 60_000), signal = AbortSignal.any([current.abort.signal, deadline]);
    let origin = "https://ilinkai.weixin.qq.com";
    while (!signal.aborted) {
      let result: Record<string, unknown>;
      try {
        const query = new URLSearchParams({ qrcode: qr }); if (current.pin) query.set("verify_code", current.pin);
        result = await this.client.request("/ilink/bot/get_qrcode_status?" + query, { origin, signal, timeoutMs: 40_000 });
      } catch { if (signal.aborted) break; await delay(1000, undefined, { signal }).catch(() => {}); continue; }
      if (signal.aborted) break;
      const status = result.status;
      if (typeof status === "string" && status.includes("need_verifycode")) { current.pin = undefined; current.view = { ...current.view, state: "need-pin" }; }
      else if (status === "scaned") { current.pin = undefined; current.view = { ...current.view, state: "scanned" }; }
      else if (status === "scaned_but_redirect" && typeof result.redirect_host === "string") origin = weixinOrigin("https://" + result.redirect_host);
      else if (status === "confirmed") {
        const userId = result.ilink_user_id;
        const owner = typeof userId === "string" && /^[a-zA-Z0-9_.@-]{1,200}$/.test(userId) ? userId : undefined;
        const credentials = channelCredentials("weixin", { botId: result.ilink_bot_id, botToken: result.bot_token, userId: owner, baseUrl: result.baseurl });
        if (signal.aborted) break;
        await this.connect(credentials, owner); current.pin = undefined; current.view = { id: current.view.id, state: "confirmed" }; return;
      } else if (status === "expired" || status === "verify_code_blocked" || status === "binded_redirect") { current.pin = undefined; current.view = { id: current.view.id, state: status === "expired" ? "expired" : "failed" }; return; }
      await delay(1000, undefined, { signal }).catch(() => {});
    }
    if (!current.abort.signal.aborted) { current.pin = undefined; current.view = { id: current.view.id, state: "expired" }; }
  }
}
