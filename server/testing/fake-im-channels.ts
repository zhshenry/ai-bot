import { createServer } from "node:http";
import { WebSocketServer } from "ws";

export function weixinFixtureMessage(id: string, text: string, user = "wx_fixture", context = "fixture-private-context") {
  return { message_id: id, from_user_id: user, to_user_id: "weixin-fixture-bot", message_type: 1, message_state: 2, context_token: context, item_list: [{ type: 1, text_item: { text } }] };
}

export async function startFakeWeixin(scanner: string | null = "wx_fixture") {
  const messages: unknown[] = [], replies: Array<{ user: string; text: string; uuid: string; context: string }> = [];
  const requests: Array<{ path: string; body: Record<string, unknown>; authorization?: string }> = [];
  let loginState = "wait", pin: string | undefined, failReplies = false, expired = false, serial = 0, origin = "", cursor = "", baseUrl = "https://ilinkai.weixin.qq.com";
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, origin), chunks: Buffer[] = []; for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    requests.push({ path: url.pathname, body, authorization: req.headers.authorization });
    res.setHeader("content-type", "application/json"); const json = (value: unknown) => res.end(JSON.stringify(value));
    if (url.pathname === "/ilink/bot/get_bot_qrcode") { loginState = "wait"; return json({ qrcode: "fixture-qr-" + ++serial, qrcode_img_content: "https://weixin.qq.com/fixture?qr=" + serial }); }
    if (url.pathname === "/ilink/bot/get_qrcode_status") {
      if (loginState === "confirmed" && pin && url.searchParams.get("verify_code") !== pin) return json({ status: "need_verifycode" });
      return json(loginState === "confirmed" ? { status: "confirmed", bot_token: "fixture-weixin-token", ilink_bot_id: "weixin-fixture-bot", ilink_user_id: scanner ?? undefined, baseurl: baseUrl } : { status: loginState });
    }
    if (url.pathname === "/ilink/bot/getupdates") {
      if (expired) return json({ ret: -14 });
      const batch = messages.splice(0); if (batch.length) cursor = "cursor-" + ++serial;
      return json({ ret: 0, msgs: batch, get_updates_buf: cursor });
    }
    if (url.pathname === "/ilink/bot/sendmessage") {
      if (failReplies) return json({ ret: -1 });
      const message = body.msg;
      if (!replies.some(reply => reply.uuid === message.client_id)) replies.push({ user: message.to_user_id, text: message.item_list[0].text_item.text, uuid: message.client_id, context: message.context_token });
      return json({ ret: 0 });
    }
    res.statusCode = 404; return json({ ret: -1 });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve)); const address = server.address(); if (!address || typeof address === "string") throw new Error("Fixture port unavailable"); origin = `http://127.0.0.1:${address.port}`;
  return { origin, replies, requests,
    confirm(requiredPin?: string) { pin = requiredPin; loginState = "confirmed"; },
    expireQr() { loginState = "expired"; },
    expireSession() { expired = true; },
    loginBaseUrl(value: string) { baseUrl = value; },
    failReplies(value: boolean) { failReplies = value; },
    emit(message: unknown) { messages.push(message); },
    async close() { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); },
  };
}

export async function startFakeQq() {
  const requests: Array<{ path: string; method: string; body: Record<string, unknown> }> = [];
  const replies: Array<{ user: string; text: string; messageId: string; sequence: number }> = [], authorizations: unknown[] = [];
  let origin = "", seq = 0, failReplies = false, connections = 0;
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString() || "{}"); res.setHeader("content-type", "application/json");
    const json = (value: unknown) => res.end(JSON.stringify(value));
    if (req.url === "/app/getAppAccessToken") return json({ access_token: "fixture-qq-token", expires_in: 7200 });
    if (req.url === "/gateway" || req.url === "/gateway/bot") return json({ url: origin.replace("http:", "ws:") + "/ws", shards: 1, session_start_limit: { total: 1000, remaining: 1000, reset_after: 1000, max_concurrency: 1 } });
    requests.push({ path: req.url ?? "", method: req.method!, body });
    if (req.method === "DELETE") return json({});
    if (req.url?.endsWith("/stream_messages")) return json({ id: "stream-fixture" });
    if (req.url?.endsWith("/files")) return json({ file_uuid: "fixture", file_info: "test", ttl: 120 });
    const match = /^\/v2\/(?:users|groups)\/([^/]+)\/messages$/.exec(req.url ?? "");
    if (match) {
      if (failReplies) { res.statusCode = 500; return json({ code: 500, message: "Fixture delivery failed" }); }
      if (!replies.some(reply => reply.user === match[1] && reply.messageId === body.msg_id && reply.sequence === body.msg_seq)) replies.push({ user: decodeURIComponent(match[1]!), text: body.content, messageId: body.msg_id, sequence: body.msg_seq });
      return json({ id: "qq-reply-" + replies.length, timestamp: new Date().toISOString() });
    }
    res.statusCode = 404; return json({ code: 404 });
  });
  const sockets = new WebSocketServer({ server, path: "/ws" });
  sockets.on("connection", ws => {
    // qqbot-nodejs 1.0.6 schedules both a jittered beat and a fixed beat from HELLO.
    connections++; ws.send(JSON.stringify({ op: 10, d: { heartbeat_interval: 45_000 } }));
    ws.on("message", raw => {
      const data = JSON.parse(raw.toString());
      if (data.op === 2) { authorizations.push(data.d); ws.send(JSON.stringify({ op: 0, t: "READY", s: ++seq, d: { session_id: "fixture-session", version: 1, user: { id: "qq-bot" } } })); }
      else if (data.op === 6) ws.send(JSON.stringify({ op: 0, t: "RESUMED", s: ++seq, d: {} }));
      else if (data.op === 1) ws.send(JSON.stringify({ op: 11, d: null }));
    });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve)); const address = server.address(); if (!address || typeof address === "string") throw new Error("Fixture port unavailable"); origin = `http://127.0.0.1:${address.port}`;
  return { origin, replies, requests, authorizations, get connections() { return connections; },
    emit(id: string, text: string, user = "qq_fixture", group = false) { const data = { id, content: text, timestamp: new Date().toISOString(), author: group ? { member_openid: user } : { user_openid: user }, ...(group ? { group_openid: "fixture-group" } : {}) }; for (const ws of sockets.clients) ws.send(JSON.stringify({ op: 0, t: group ? "GROUP_AT_MESSAGE_CREATE" : "C2C_MESSAGE_CREATE", s: ++seq, d: data })); },
    drop() { for (const ws of sockets.clients) ws.terminate(); },
    failReplies(value: boolean) { failReplies = value; },
    async close() { for (const ws of sockets.clients) ws.terminate(); server.closeAllConnections(); await new Promise<void>(resolve => sockets.close(() => resolve())); await new Promise<void>(resolve => server.close(() => resolve())); },
  };
}
