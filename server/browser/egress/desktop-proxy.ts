import { createHmac } from "node:crypto";
import { request } from "node:http";
import { request as secureRequest } from "node:https";
import { isIP, type Socket } from "node:net";
import { desktopPipe } from "../../github/mcp-network.ts";
import { bypassesProxy } from "../../mcp-proxy-bypass.ts";
import type { GateTarget } from "./gate.ts";
import { parseSocks5Proxy } from "./policy.ts";

export type BrowserProxy = GateTarget & { protocol?: "http:" | "https:" };

async function systemRoute(url: URL, secret: string) {
  if (!/^[a-f0-9]{64}$/.test(secret)) throw Error("Desktop network unavailable");
  const socketPath = (process.platform === "win32" ? "\\\\.\\pipe\\ai-bot-github-" : "\0ai-bot-github-") + secret.slice(0, 32);
  const signature = createHmac("sha256", secret.slice(32)).update("browser-route:" + url.origin).digest("hex");
  return new Promise<string>((resolve, reject) => {
    request({ socketPath, path: "/browser-route/", method: "GET", signal: AbortSignal.timeout(5000),
      headers: { "x-ai-bot-pipe": signature, "x-ai-bot-target": Buffer.from(url.href).toString("base64url") } }, response => {
      response.resume();
      const decision = response.headers["x-ai-bot-route"];
      if (response.statusCode !== 200 || typeof decision !== "string") return reject(Error("No proxy decision"));
      resolve(decision);
    }).on("error", reject).end();
  });
}

export async function browserProxy(target: GateTarget, env: NodeJS.ProcessEnv = process.env, secret = desktopPipe): Promise<BrowserProxy | null> {
  if (![443, 80].includes(target.port)) return null;
  const hostName = isIP(target.host) === 6 ? "[" + target.host + "]" : target.host;
  const url = new URL((target.port === 443 ? "https://" : "http://") + hostName);
  if (url.username || url.password || url.href !== url.origin + "/" || url.port) throw Error("Invalid browser destination");
  if (bypassesProxy(url, [env.no_proxy, env.NO_PROXY].join(","))) return null;
  let value = (target.port === 443 && (env.https_proxy || env.HTTPS_PROXY)) || env.http_proxy || env.HTTP_PROXY;
  if (!value && secret) {
    const route = await systemRoute(url, secret);
    if (route === "DIRECT") return null;
    const [kind, host] = route.split(" ");
    value = (kind === "PROXY" ? "http" : kind!.toLowerCase()) + "://" + host;
  }
  if (!value) return null;
  const socks = parseSocks5Proxy(value);
  if (socks) return socks;
  const proxy = new URL(value.includes("://") ? value : "http://" + value);
  if ((proxy.protocol !== "http:" && proxy.protocol !== "https:") || proxy.username || proxy.password || proxy.search || proxy.hash || proxy.pathname !== "/") throw Error("Unsupported browser proxy");
  return { host: proxy.hostname.replace(/^\[|\]$/g, ""), port: Number(proxy.port || (proxy.protocol === "https:" ? 443 : 80)), protocol: proxy.protocol };
}

export function connectHttpProxy(proxy: BrowserProxy, target: GateTarget): Promise<Socket> {
  const authority = (isIP(target.host) === 6 ? "[" + target.host + "]" : target.host) + ":" + target.port;
  return new Promise((resolve, reject) => {
    const send = proxy.protocol === "https:" ? secureRequest : request;
    const req = send({ host: proxy.host, port: proxy.port, agent: false, method: "CONNECT", path: authority, headers: { Host: authority } });
    const timer = setTimeout(() => req.destroy(Object.assign(Error("Proxy timeout"), { code: "ETIMEDOUT" })), 10000);
    req.once("error", error => { clearTimeout(timer); reject(error); });
    req.once("connect", (response, socket, head) => {
      clearTimeout(timer);
      if (response.statusCode !== 200) {
        socket.destroy();
        return reject(Object.assign(Error("Tunnel refused"), { code: response.statusCode === 407 ? "PROXY_AUTH" : "PROXY" }));
      }
      if (head.length) socket.unshift(head);
      resolve(socket);
    });
    req.end();
  });
}
