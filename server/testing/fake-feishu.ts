import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { WebSocketServer } from "ws";

const require = createRequire(import.meta.url);
const protobuf = require(require.resolve("protobufjs", { paths: [dirname(require.resolve("@larksuiteoapi/node-sdk"))] }));
const frame = protobuf.parse(`syntax = "proto2"; message Header { required string key = 1; required string value = 2; }
message Frame { required uint32 SeqID = 1; required uint32 LogID = 2; required int32 service = 3; required int32 method = 4;
repeated Header headers = 5; optional string payloadEncoding = 6; optional string payloadType = 7; optional bytes payload = 8; optional string LogIDNew = 9; }`, { keepCase: true }).root.lookupType("Frame");

export function feishuFixtureMessage(id: string, text: string, openId = "ou_fixture", chatId = "oc_fixture") {
  return { sender: { sender_type: "user", sender_id: { open_id: openId } }, message: { message_id: id, chat_id: chatId, chat_type: "p2p", message_type: "text", content: JSON.stringify({ text }) } };
}

export async function startFakeFeishu(base?: (path: string, body: Record<string, unknown>) => unknown) {
  const sent: { openId: string; text: string; uuid: string }[] = [];
  const replies: Array<{ messageId: string; text: string; uuid: string }> = [], credentials: unknown[] = [];
  let origin = "", failReplies = false, seq = 0, endpointCode = 0;
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    res.setHeader("content-type", "application/json");
    const json = (value: unknown) => res.end(JSON.stringify(value));
    if (base && req.url?.startsWith("/open-apis/bitable/") && req.headers.authorization === "Bearer fixture-tenant-token" && req.method === "POST") return json(base(req.url, body));
    if (req.url === "/callback/ws/endpoint") {
      credentials.push(body);
      if (endpointCode) return json({ code: endpointCode, msg: "private fixture error", data: {} });
      return json({ code: 0, data: { URL: origin.replace("http:", "ws:") + "/ws?device_id=fixture&service_id=1", ClientConfig: { PingInterval: 60, ReconnectCount: -1, ReconnectInterval: 1, ReconnectNonce: 0 } } });
    }
    if (req.url === "/open-apis/auth/v3/tenant_access_token/internal") return json({ code: 0, tenant_access_token: "fixture-tenant-token", expire: 7200 });
    if (req.method === "POST" && req.url === "/open-apis/im/v1/messages?receive_id_type=open_id"
        && req.headers.authorization === "Bearer fixture-tenant-token" && body.msg_type === "text") {
      sent.push({ openId: body.receive_id, text: JSON.parse(body.content).text, uuid: body.uuid });
      return json({ code: 0, data: { message_id: "out_" + sent.length } });
    }
    const match = /^\/open-apis\/im\/v1\/messages\/([^/]+)\/reply$/.exec(req.url ?? "");
    if (match) {
      if (failReplies) return json({ code: 999, msg: "fixture delivery failure" });
      replies.push({ messageId: decodeURIComponent(match[1]!), text: JSON.parse(body.content).text, uuid: body.uuid });
      return json({ code: 0, data: { message_id: `reply_${seq}` } });
    }
    res.statusCode = 404; return json({ code: 404 });
  });
  const socket = new WebSocketServer({ server, path: "/ws" });
  socket.on("connection", ws => ws.on("message", data => {
    const input = frame.decode(data), type = input.headers.find((item: { key: string }) => item.key === "type")?.value;
    if (type === "ping") ws.send(frame.encode({ SeqID: 0, LogID: 0, service: 1, method: 0, headers: [{ key: "type", value: "pong" }], payload: Buffer.from(JSON.stringify({ PingInterval: 60, ReconnectCount: -1, ReconnectInterval: 1, ReconnectNonce: 0 })) }).finish());
  }));
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("Fixture port unavailable");
  origin = `http://127.0.0.1:${address.port}`;
  return {
    origin, replies, sent, credentials, get connections() { return socket.clients.size; },
    failReplies(value: boolean) { failReplies = value; },
    refuseConnection(code: number) { endpointCode = code; },
    drop() { for (const ws of socket.clients) ws.terminate(); },
    emit(event: unknown, id = `fixture-event-${++seq}`) {
      const payload = Buffer.from(JSON.stringify({ schema: "2.0", header: { event_id: id, event_type: "im.message.receive_v1" }, event }));
      const value = frame.encode({ SeqID: seq, LogID: seq, service: 1, method: 1, headers: [{ key: "type", value: "event" }, { key: "message_id", value: id }, { key: "sum", value: "1" }, { key: "seq", value: "0" }], payload }).finish();
      for (const ws of socket.clients) ws.send(value);
    },
    async close() { for (const ws of socket.clients) ws.terminate(); server.closeAllConnections(); await new Promise<void>(resolve => socket.close(() => resolve())); await new Promise<void>(resolve => server.close(() => resolve())); },
  };
}
