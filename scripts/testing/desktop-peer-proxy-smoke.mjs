import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";

export async function smokeDesktopPeerProxy(proxy) {
  const observed = [];
  const server = createServer((request, response) => {
    const chunks = []; request.on("data", chunk => chunks.push(chunk)); request.on("end", () => {
      assert.equal(request.url, "/api/internal/desktop/mcp");
      observed.push(request.headers.authorization);
      const value = JSON.parse(Buffer.concat(chunks).toString()); assert.equal(value.method, "tools/list");
      response.writeHead(200, { "content-type": "application/json" }); response.end(JSON.stringify({ result: { tools: [{ name: "fixture-tool", inputSchema: { type: "object" } }] } }));
    });
  });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const [id, token] of [["qoder-cn-desktop", "fixture-qoder"], ["trae-cn-desktop", "fixture-trae"]]) {
      const child = spawn(process.execPath, [proxy, "desktop", "00000000-0000-4000-8000-000000000001", id], { windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", AI_BOT_HARNESS_URL: origin, AI_BOT_MCP_TOKEN_DESKTOP_QODER_CN_DESKTOP: "fixture-qoder", AI_BOT_MCP_TOKEN_DESKTOP_TRAE_CN_DESKTOP: "fixture-trae" }, stdio: ["pipe", "pipe", "pipe"] });
      let stdout = "", stderr = ""; child.stdout.on("data", chunk => { stdout += chunk; }); child.stderr.on("data", chunk => { stderr += chunk; });
      const closed = once(child, "close"); let timer;
      const completion = Promise.race([closed, new Promise((_, reject) => { timer = setTimeout(() => { child.kill(); reject(new Error("Desktop proxy did not exit: " + stderr)); }, 10000); })]);
      child.stdin.end(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) + "\n");
      try {
        assert.equal((await completion)[0], 0); const lines = stdout.trim().split("\n").map(line => JSON.parse(line));
        assert.equal(lines.length, 1); assert.equal(lines[0].result.tools[0].name, "fixture-tool"); assert.equal(observed.at(-1), `Bearer ${token}`);
      } finally { clearTimeout(timer); if (child.exitCode === null) child.kill(); await closed; }
    }
    return { scopedTokens: true, sharedEnvironment: true, finalFramesFlushed: true, requests: observed.length };
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}
