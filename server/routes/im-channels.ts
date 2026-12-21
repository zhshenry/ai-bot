import { z } from "zod";
import type { ImChannelId } from "../../shared/im-channels.ts";
import type { PrivateMessageChannel } from "../im-channels/private-channel.ts";
import type { WeixinLogin } from "../im-channels/weixin-login.ts";
import type { FeishuLogin } from "../im-channels/feishu-login.ts";
import { ownerOrAdmin } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./table.ts";

export function createImChannelRoutes(channel: PrivateMessageChannel, id: ImChannelId = "feishu", login?: WeixinLogin | FeishuLogin): RouteHandler {
  const base = `/api/im-channels/${id}`;
  return async ({ path, method, auth, req, res, json, readBody }) => {
    if (path !== base && !path.startsWith(base + "/")) return PASS;
    if (!ownerOrAdmin(auth)) return json(res, 403, { error: "Messaging channels are managed by the owner or an administrator" });
    if (!channel.status().supported) return json(res, 409, { error: "Messaging channels are not available in a team workspace" });
    if (path === base && method === "GET") return json(res, 200, channel.status());
    if (channel.connectorPaused && (method === "POST" || method === "PUT")) return json(res, 409, { error: "Messaging connector unavailable" });
    try {
      if (login && path === base + "/login") {
        if (method === "GET") return json(res, 200, login.status());
        if (method === "POST") {
          const started = login.start(), loginId = login.status().id;
          const closed = () => { if (!res.writableEnded) login.cancel(loginId); };
          res.once("close", closed);
          try { return json(res, 200, await started); } finally { res.off("close", closed); }
        }
        if (method === "DELETE") { const body = z.object({ id: z.string().uuid() }).strict().parse(await readBody(req)); login.cancel(body.id); return json(res, 200, login.status()); }
        return PASS;
      }
      if (login && "pin" in login && path === base + "/login/pin" && method === "POST") {
        const body = z.object({ id: z.string().uuid(), pin: z.string().regex(/^\d{4,12}$/) }).strict().parse(await readBody(req)); login.pin(body.id, body.pin); return json(res, 200, login.status());
      }
      if (id === "feishu" && path === base + "/tables" && method === "POST") {
        await channel.grantTable(await readBody(req));
      } else if (id === "feishu" && path === base + "/tables" && method === "DELETE") {
        channel.revokeTable(z.object({ id: z.string().uuid() }).strict().parse(await readBody(req)).id);
      } else if (path === base && method === "PUT") {
        const body = z.object({ appId: z.string().trim().min(1).max(200), appSecret: z.string().min(1).max(2000).optional() }).strict().parse(await readBody(req));
        login?.cancel();
        await channel.configure(body.appId, body.appSecret);
      } else if (path === base && method === "DELETE") { login?.cancel(); channel.disconnect(); }
      else if (path === base + "/reconnect" && method === "POST") await channel.reconnect();
      else if (path === base + "/retry-replies" && method === "POST") channel.retryReplies();
      else if (path === base + "/reception" && method === "PATCH") {
        const body = z.object({ botId: z.string().min(1).nullable() }).strict().parse(await readBody(req)); channel.setReception(body.botId);
      } else if (path === base + "/pair" && method === "POST") {
        const body = z.object({ code: z.string().regex(/^\d{6}$/), groupBotId: z.string().min(1).optional() }).strict().parse(await readBody(req));
        if (body.groupBotId && id === "qq") channel.pair(body.code, body.groupBotId);
        else if (body.groupBotId) throw new Error("Group pairing requires QQ");
        else channel.pair(body.code);
      } else if ((id === "qq" || id === "feishu") && path === base + "/notifications" && method === "PATCH") {
        const body = z.object({ accountId: z.string().uuid(), botId: z.string().min(1).nullable() }).strict().parse(await readBody(req));
        channel.notifyAccount(body.accountId, body.botId);
      } else {
        const account = /^\/accounts\/([\w-]+)$/.exec(path.slice(base.length));
        if (!account) return PASS;
        if (method === "DELETE") channel.revoke(account[1]!);
        else if (method === "PATCH") { const body = z.object({ botId: z.string().min(1).nullable() }).strict().parse(await readBody(req)); channel.setAccountBot(account[1]!, body.botId); }
        else return PASS;
      }
      return json(res, 200, channel.status());
    } catch { return json(res, 400, { error: "Check the application credentials, Bot selection or pairing code" }); }
  };
}
