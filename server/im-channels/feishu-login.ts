import { randomUUID } from "node:crypto";
import qrcode from "qrcode-generator";
import type { ChannelLoginStatus } from "../../shared/im-channels.ts";
import type { PrivateMessageChannel } from "./private-channel.ts";

export class FeishuLogin {
  private current?: { abort: AbortController; view: ChannelLoginStatus };
  private readonly channel: PrivateMessageChannel;
  constructor(channel: PrivateMessageChannel) { this.channel = channel; }
  status(): ChannelLoginStatus { return this.current?.view ?? { state: "idle" }; }
  cancel(id?: string): void {
    if (id && this.current?.view.id !== id) return;
    this.current?.abort.abort();
    this.current = undefined;
  }
  async start(): Promise<ChannelLoginStatus> {
    this.cancel();
    const current = { abort: new AbortController(), view: { id: randomUUID(), state: "waiting" } as ChannelLoginStatus };
    this.current = current;
    void this.register(current);
    return current.view;
  }
  private async register(current: NonNullable<FeishuLogin["current"]>): Promise<void> {
    const { id } = current.view;
    const signal = AbortSignal.any([current.abort.signal, AbortSignal.timeout(10 * 60_000)]);
    signal.addEventListener("abort", () => {
      if (current.view.state === "waiting") current.view = { id, state: "expired" };
    }, { once: true });
    try {
      const { appId, enabled } = this.channel.status();
      if (enabled && !appId) throw Error("Missing saved app identity");
      const { registerApp } = await import("@larksuiteoapi/node-sdk");
      if (signal.aborted) return;
      const result = await registerApp({
        signal, appId: appId || undefined,
        onQRCodeReady: ({ url }) => {
          if (signal.aborted) return;
          const qr = new URL(url);
          if (qr.protocol !== "https:" || !qr.hostname.endsWith(".feishu.cn") || qr.username || qr.password || qr.port || url.length > 4096) throw Error("Invalid registration URL");
          const code = qrcode(0, "M");
          code.addData(url); code.make();
          current.view = { id, state: "waiting", image: code.createDataURL(4, 16) };
        },
      });
      if (signal.aborted || this.current !== current) return;
      if (result.user_info?.tenant_brand === "lark" || (appId && appId !== result.client_id)) throw Error("Unexpected Feishu application");
      const owner = result.user_info?.open_id;
      const verified = typeof owner === "string" && /^ou_[a-zA-Z0-9_-]{1,197}$/.test(owner) ? owner : undefined;
      current.view = { id, state: "confirmed" };
      await this.channel.configureCredentials({ appId: result.client_id, appSecret: result.client_secret }, verified);
    } catch (error) {
      if (this.current !== current) return;
      const expired = signal.aborted || (typeof error === "object" && error !== null && "code" in error && error.code === "expired_token");
      current.view = { id, state: expired ? "expired" : "failed" };
    }
  }
}
