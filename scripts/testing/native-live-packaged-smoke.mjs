import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export async function smokeNativeLiveResources(paths, home) {
  for (const key of ["piControlExtension", "dshControlPlugin", "nativeLiveBridge"]) assert(paths[key]?.endsWith(".js") && existsSync(paths[key]), `Missing packaged ${key}`);
  const profile = join(home, "native-live-package"), project = join(profile, "project"), sessions = join(profile, "sessions");
  mkdirSync(project, { recursive: true }); mkdirSync(sessions);
  const file = join(sessions, "original.jsonl"); writeFileSync(file, "{}\n");
  const prior = process.env.PI_CODING_AGENT_DIR, priorMcp = process.env.AI_BOT_MCP_CONFIG, argv = process.argv[1];
  process.env.PI_CODING_AGENT_DIR = profile; delete process.env.AI_BOT_MCP_CONFIG; process.argv[1] = paths.piControlExtension;
  const hooks = new Map();
  try {
    const { default: extension } = await import(pathToFileURL(paths.piControlExtension).href);
    extension({ on: (name, handler) => hooks.set(name, handler), getSessionName: () => "Packaged original", setSessionName() {}, sendUserMessage() {} });
    await hooks.get("session_start")({}, { cwd: project, model: { provider: "fixture", id: "original-model" }, sessionManager: { getSessionFile: () => file }, isIdle: () => true, hasPendingMessages: () => false, abort() {} });
    const manifestFile = readdirSync(join(profile, "aibot-control")).find(path => path.endsWith(".json")); assert(manifestFile);
    const manifest = JSON.parse(readFileSync(join(profile, "aibot-control", manifestFile), "utf8"));
    const result = await new Promise((resolve, reject) => {
      const socket = connect(manifest.endpoint); let data = ""; socket.setEncoding("utf8");
      socket.setTimeout(5000, () => { socket.destroy(); reject(new Error("Packaged native bridge did not answer")); });
      socket.on("error", reject); socket.on("connect", () => socket.write(JSON.stringify({ protocol: manifest.protocol, instance: manifest.instance, token: manifest.token, action: "status", threadId: file }) + "\n"));
      socket.on("data", chunk => { data += chunk; if (data.includes("\n")) { socket.destroy(); resolve(JSON.parse(data)); } });
    });
    assert.equal(result.ok, true); assert.equal(result.result.threadId, file); assert.equal(result.result.status, "idle");
    const dsh = await import(pathToFileURL(paths.dshControlPlugin).href); assert.equal(typeof dsh.apply, "function"); assert(dsh.inject.includes("typertGateway"));
    return { piExtensionLoaded: true, privateBridgeResponded: true, dshPluginLoaded: true, standaloneResources: true };
  } finally {
    await hooks.get("session_shutdown")?.();
    if (prior === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = prior;
    if (priorMcp === undefined) delete process.env.AI_BOT_MCP_CONFIG; else process.env.AI_BOT_MCP_CONFIG = priorMcp;
    process.argv[1] = argv;
  }
}
