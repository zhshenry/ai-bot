import { createHash } from "node:crypto";
import { readFileSync, realpathSync, unlinkSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { DATA_DIR } from "./config.ts";
import { accountKey, codexConversationSource, withCodexConversationRpc } from "./codex-conversations.ts";
import { codexStatusHook, statusDirectory, statusRegistration } from "./codex-status-signals.ts";
import { codexHome } from "./drivers/codex-identity.ts";
import { nativeCliEnvironment } from "./native-cli-environment.ts";
import { writeOwnedFile } from "./native-live-install.ts";

const events = ["UserPromptSubmit", "Stop", "Interrupt", "PermissionRequest", "PreToolUse", "PostToolUse", "PostModelRequest"];
const name = "aibot-status";
const version = "1.0.0";
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const pending = new Set<string>();
type Action = "inspect" | "install" | "remove";
type Request = (method: string, params: unknown) => Promise<any>;

function packageFor(directory: string) {
  const market = "aibot-" + hash(directory).slice(0, 16);
  const id = name + "@" + market;
  const root = join(directory, version), plugin = join(root, "plugins", name);
  const marketplacePath = join(root, ".agents", "plugins", "marketplace.json");
  const script = codexStatusHook(directory);
  const command = `node -e "const p=process.env.CLAUDE_PLUGIN_ROOT+'/report.cjs';if(require('node:crypto').createHash('sha256').update(require('node:fs').readFileSync(p)).digest('hex')==='${hash(script)}')require(p)"`;
  const hooks = Object.fromEntries(events.map(event => [event, [{
    ...(event.endsWith("ToolUse") ? { matcher: "request_user_input$" } : {}),
    hooks: [{ type: "command", command, async: true, timeout: 3 }],
  }]]));
  const manifest = { name, version, description: "Local AI Bot activity hints. No chat content is saved." };
  const marketFile = { name: market, interface: { displayName: "AI Bot" }, plugins: [{ name, category: "Productivity",
    source: { source: "local", path: "./plugins/" + name }, policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" } }] };
  return { id, command, script, marketplacePath, write() {
    writeOwnedFile(DATA_DIR, marketplacePath, JSON.stringify(marketFile));
    writeOwnedFile(DATA_DIR, join(plugin, ".codex-plugin", "plugin.json"), JSON.stringify(manifest));
    writeOwnedFile(DATA_DIR, join(plugin, "hooks", "hooks.json"), JSON.stringify({ hooks }));
    writeOwnedFile(DATA_DIR, join(plugin, "report.cjs"), script);
  } };
}

export async function manageStatusHooks(request: Request, home: string, directory: string, action: Action) {
  const pkg = packageFor(directory);
  const hooks = async () => {
    const row = (await request("hooks/list", { cwds: [home] })).data?.[0];
    if (!Array.isArray(row?.hooks) || row.errors?.length) throw Error("Codex hooks are unavailable.");
    return row.hooks.filter((hook: any) => hook.pluginId === pkg.id);
  };
  let installed = await hooks();
  const registration = statusRegistration(directory);
  if (!registration && installed.length) return "conflict";
  if (action === "remove" && registration) {
    if (installed.length || (await request("config/read", {})).config?.plugins?.[pkg.id]) {
      await request("plugin/uninstall", { pluginId: pkg.id });
      if ((await hooks()).length) throw Error("Codex removal was not verified.");
    }
    unlinkSync(join(directory, "account"));
    try { unlinkSync(join(directory, "activity")); } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    return "absent";
  }
  const account = await accountKey(request);
  if (registration && registration !== account) return "accountChanged";
  if (!registration) {
    if ((await request("config/read", {})).config?.plugins?.[pkg.id]) return "conflict";
    if (!account) return "signIn";
    if (action !== "install") return "absent";
    pkg.write();
    if (account !== await accountKey(request)) throw Error("The Codex account changed.");
    writeOwnedFile(DATA_DIR, join(directory, "account"), account);
    await request("plugin/install", { marketplacePath: pkg.marketplacePath, pluginName: name });
    installed = await hooks();
  }
  if (!installed.length) return "inactive";
  if (installed.length !== events.length || events.some(event => !installed.some((h: any) => h.eventName === event[0].toLowerCase() + event.slice(1)))) return "inactive";
  for (const hook of installed) {
    if (hook.source !== "plugin" || hook.handlerType !== "command" || hook.command !== pkg.command || !isAbsolute(hook.sourcePath)) return "inactive";
    const file = realpathSync(join(hook.sourcePath, "..", "..", "report.cjs"));
    const localPath = relative(realpathSync(home), file);
    if (isAbsolute(localPath) || localPath.startsWith("..") || readFileSync(file, "utf8") !== pkg.script) return "inactive";
    if (!hook.enabled) return "inactive";
  }
  return installed.every((h: any) => ["trusted", "managed"].includes(h.trustStatus)) ? "enabled" : "needsTrust";
}

export async function codexStatusPlugin(cli: string, environment: Record<string, string>, action: Action) {
  const home = codexHome(nativeCliEnvironment(environment));
  if (!home) throw Error("Missing Codex home.");
  const source = codexConversationSource(environment);
  if (pending.has(source)) throw Error("Codex status plugin is busy.");
  pending.add(source);
  try {
    return await withCodexConversationRpc(cli, environment, AbortSignal.timeout(15000), async (request, peer) => {
      if (!peer || !isAbsolute(peer) || relative(home, peer)) throw Error("Codex profile changed.");
      return manageStatusHooks(request, home, statusDirectory(source), action);
    }, "plugin");
  } finally { pending.delete(source); }
}
