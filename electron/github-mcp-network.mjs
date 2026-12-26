import { execFile } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const githubTarget = "https://api.githubcopilot.com/mcp/";
const allowed = /^(authorization|accept|content-type|mcp-[\w-]+|x-mcp-[\w-]+|last-event-id|user-agent)$/i;
const returned = ["content-type", "mcp-session-id", "www-authenticate", "retry-after", "x-ratelimit-remaining"];

function networkError(error) {
  const detail = String(error?.cause?.message ?? error?.message ?? "");
  if (/PROXY_AUTH|AUTH_CREDENTIALS/.test(detail)) return "proxy-auth";
  if (/CERT_|SSL_/.test(detail)) return "tls";
  if (/PROXY|TUNNEL_CONNECTION|SOCKS|PAC_/.test(detail)) return "proxy";
  if (/TIMED_OUT/.test(detail)) return "timeout";
  return "unreachable";
}

function gitProxy(target) {
  return new Promise(resolve => {
    execFile("git", ["config", "--global", "--get-urlmatch", "http.proxy", target],
      { windowsHide: true, timeout: 1500, maxBuffer: 4096 }, (error, stdout) => resolve(error ? "" : stdout.trim()));
  });
}

export function gitFallback(session, read = gitProxy) {
  let until = 0;
  let active;
  const select = async (system, target) => {
    if (Date.now() >= until || await system.resolveProxy(target) !== "DIRECT") return system;
    if (!active) active = (async () => {
      const value = await read(target);
      if (!value) return system;
      const proxy = URL.parse(value.includes("://") ? value : "http://" + value);
      if (!proxy || !["http:", "https:"].includes(proxy.protocol) || proxy.username || proxy.password) return system;
      const isolated = session.fromPartition("ai-bot-git-mcp", { cache: false });
      await isolated.setProxy({ mode: "fixed_servers", proxyRules: proxy.origin });
      return isolated;
    })().catch(() => system);
    return active;
  };
  select.failed = () => {
    if (Date.now() >= until) {
      until = Date.now() + 300_000;
      active = undefined;
    }
  };
  return select;
}

// The pipe has no TCP listener. Neither the sender nor a redirect may select a different destination for a PAT.
export async function startGithubMcpNetwork(network, githubFallback) {
  const id = randomBytes(32).toString("hex");
  const address = (process.platform === "win32" ? "\\\\.\\pipe\\ai-bot-github-" : "\0ai-bot-github-") + id.slice(0, 32);
  const server = createServer(async (req, res) => {
    const controller = new AbortController();
    res.on("close", () => controller.abort());
    const encoded = req.headers["x-ai-bot-target"];
    const url = typeof encoded === "string" && URL.parse(Buffer.from(encoded, "base64url").toString());
    const github = url && !url.search && url.href.replace(/\/$/, "") === githubTarget.slice(0, -1);
    if (req.url === "/browser-route/") {
      req.resume();
      if (req.method !== "GET" || !url || !["https:", "http:"].includes(url.protocol) || url.href !== url.origin + "/" || url.port ||
          req.headers["x-ai-bot-pipe"] !== createHmac("sha256", id.slice(32)).update("browser-route:" + url.origin).digest("hex")) {
        return res.writeHead(403).end();
      }
      try {
        const first = (await network.resolveProxy(url.href)).split(";")[0].trim();
        if (!/^(?:DIRECT|(?:PROXY|HTTPS|SOCKS5) [\w.[\]:-]+:\d{1,5})$/.test(first)) return res.writeHead(502).end();
        return res.writeHead(200, { "x-ai-bot-route": first }).end();
      } catch { return res.writeHead(502).end(); }
    }
    if (!url || !["https:", "http:"].includes(url.protocol) || url.username || url.password ||
        req.headers["x-ai-bot-pipe"] !== createHmac("sha256", id.slice(32)).update(github ? "github" : url.origin).digest("hex")) {
      req.resume();
      return res.writeHead(403).end();
    }
    if (!["POST", "GET", "DELETE"].includes(req.method) || req.url !== "/mcp/") {
      req.resume();
      return res.writeHead(400).end();
    }
    try {
      const body = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 8 * 1024 * 1024) return res.writeHead(413).end();
        body.push(chunk);
      }
      if (controller.signal.aborted) return;
      const headers = Object.fromEntries(Object.entries(req.headers).filter(([key]) => github ? allowed.test(key)
        : !/^(?:x-ai-bot-|proxy-|sec-|cookie|host$|content-length$|transfer-encoding$|connection$|upgrade$|accept-encoding$)/i.test(key)));
      const transport = github && githubFallback ? await githubFallback(network, githubTarget) : network;
      const reply = await transport.fetch(github ? githubTarget : url.href, {
        method: req.method, headers, body: size ? Buffer.concat(body) : undefined,
        redirect: "manual", credentials: "omit", cache: "no-store", signal: controller.signal,
      });
      const output = {};
      for (const key of returned) if (reply.headers.has(key)) output[key] = reply.headers.get(key);
      // Electron decodes compressed bodies. Their original length and range validators cannot describe the decoded bytes.
      const encoding = reply.headers.get("content-encoding");
      if (!github && req.method === "GET" && reply.body && (reply.status === 200 || reply.status === 206)
          && (!encoding || /^identity$/i.test(encoding))) {
        for (const key of ["etag", "content-range", "content-length"]) if (reply.headers.has(key)) output[key] = reply.headers.get(key);
      }
      if (req.method === "GET" && url.origin === "https://github.com"
          && /^\/(openai\/codex|earendil-works\/pi)\/releases\/download\//.test(url.pathname)
          && [301, 302, 303, 307, 308].includes(reply.status)) {
        const next = URL.parse(reply.headers.get("location"));
        if (next?.origin === "https://release-assets.githubusercontent.com" && !next.username && !next.password && !next.hash) output.location = next.href;
      }
      res.writeHead(reply.status, output);
      if (!reply.ok || !reply.body) {
        res.end();
        void reply.body?.cancel().catch(() => {});
      } else await pipeline(Readable.fromWeb(reply.body), res);
    } catch (error) {
      if (github && /^(timeout|unreachable)$/.test(networkError(error))) githubFallback?.failed();
      if (res.headersSent) res.destroy();
      else res.writeHead(502, { "x-ai-bot-network": networkError(error) }).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(address, resolve);
  });
  server.unref();
  return { id, address, close() { server.close(); server.closeAllConnections(); } };
}
