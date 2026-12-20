import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";
import { DATA_DIR } from "./config.ts";
import { codexConversationSource, readCodexConversations } from "./codex-conversations.ts";
import { manageStatusHooks } from "./codex-status-plugin.ts";
import { recentCodexSignals, statusDirectory, statusRegistration } from "./codex-status-signals.ts";
import { removeTempDir } from "./testing/cleanup.ts";

const cli = fileURLToPath(new URL("./testing/fake-codex-conversations.ts", import.meta.url));
let home: string, directory: string, environment: Record<string, string>;
const account = { type: "chatgpt", email: "fixture@example.invalid" };
const thread = "private-session", turn = "private-turn";

beforeEach(() => {
  mkdirSync(DATA_DIR, { recursive: true });
  home = mkdtempSync(join(DATA_DIR, "codex-fixture-"));
  environment = { HOME: home, USERPROFILE: home, CODEX_HOME: home, CODEX_SQLITE_HOME: home, FAKE_CODEX_CONVERSATIONS: join(home, "state.json") };
  directory = statusDirectory(codexConversationSource(environment));
  chmodSync(cli, 0o755);
});
afterEach(async () => {
  await removeTempDir(home);
  if (existsSync(directory)) await removeTempDir(directory);
});

function plugin() {
  let hooks: any[] = [];
  const methods: string[] = [];
  let email = account.email;
  const request = async (method: string, params: any) => {
    methods.push(method);
    switch (method) {
      case "account/read": return { account: email ? { ...account, email } : null };
      case "config/read": return { config: {} };
      case "hooks/list": return { data: [{ hooks }] };
      case "plugin/install": {
        const market = JSON.parse(readFileSync(params.marketplacePath, "utf8"));
        const path = join(params.marketplacePath, "../../..", market.plugins[0].source.path);
        const sourcePath = join(path, "hooks", "hooks.json");
        const config = JSON.parse(readFileSync(sourcePath, "utf8"));
        hooks = Object.keys(config.hooks).map(event => ({
          eventName: event[0].toLowerCase() + event.slice(1), pluginId: params.pluginName + "@" + market.name,
          sourcePath, source: "plugin", handlerType: "command", enabled: true,
          command: config.hooks[event][0].hooks[0].command, trustStatus: "untrusted",
        }));
        return {};
      }
      case "plugin/uninstall": expect(params.pluginId).toBe(hooks[0].pluginId); hooks = []; return {};
      default: throw Error("Unexpected method " + method);
    }
  };
  return {
    run: (action: "install" | "inspect" | "remove") => manageStatusHooks(request, DATA_DIR, directory, action),
    hooks: () => hooks, methods, login(value: string) { email = value; },
    emit(event: string, extra: object = {}) {
      const input = JSON.stringify({ hook_event_name: event, session_id: thread, turn_id: turn, prompt: "private-prompt", tool_input: { body: "private-body" }, ...extra });
      expect(execFileSync(process.execPath, [join(hooks[0].sourcePath, "../../report.cjs")], { input, encoding: "utf8", windowsHide: true })).toBe("");
    },
  };
}

it("requires a verified profile, explicit installation and separate native hook trust", async () => {
  const p = plugin();
  p.login("");
  expect(await p.run("install")).toBe("signIn");
  p.login(account.email);
  expect(await p.run("inspect")).toBe("absent");
  expect(existsSync(directory)).toBe(false);
  expect(await p.run("install")).toBe("needsTrust");
  p.hooks().forEach(h => { h.trustStatus = "trusted"; });
  expect(await p.run("inspect")).toBe("enabled");
  p.hooks()[0].trustStatus = "modified";
  expect(await p.run("inspect")).toBe("needsTrust");
  p.hooks()[0].enabled = false;
  expect(await p.run("inspect")).toBe("inactive");
  p.login("changed@example.invalid");
  expect(await p.run("install")).toBe("accountChanged");
  expect(p.methods.filter(m => m === "plugin/install")).toHaveLength(1);
  expect(await p.run("remove")).toBe("absent");
  expect(statusRegistration(directory)).toBeUndefined();
});

it("limits delayed hints to exact account, profile, thread and open turn, never saving payloads or inferring a verdict", async () => {
  const p = plugin();
  await p.run("install");
  p.emit("PreToolUse", { tool_name: "exec_command" });
  p.emit("Unknown");
  const file = join(directory, "activity");
  expect(existsSync(file)).toBe(false);
  p.emit("PostToolUse", { tool_name: "request_user_input" });
  p.emit("PreToolUse", { tool_name: "request_user_input" });
  p.emit("PermissionRequest");
  p.emit("PostModelRequest", { status: "failed" });
  p.emit("PostModelRequest", { status: "completed" });
  p.emit("UserPromptSubmit");
  p.emit("PermissionRequest");
  expect(readFileSync(file, "utf8")).not.toMatch(/private-|example.invalid/);
  const get = recentCodexSignals(directory, statusRegistration(directory)!)!;
  expect(get("other", turn)).toBeUndefined();
  expect(get(thread, "other")).toBeUndefined();
  const data = {
    account, threads: [{ id: thread, cwd: home, path: join(home, "thread.jsonl"), modelProvider: "fixture", createdAt: 10, status: { type: "notLoaded" } }],
    turns: { [thread]: [{ id: turn, status: "interrupted", completedAt: null }] },
  };
  const read = async (changes: object = {}) => {
    writeFileSync(environment.FAKE_CODEX_CONVERSATIONS, JSON.stringify({ ...data, ...changes }));
    return (await readCodexConversations(cli, environment, { action: "status", threadId: thread }, AbortSignal.timeout(8000))).thread;
  };
  const row = await read();
  expect(row.latestTurn.status).toBe("unknown");
  expect(row.activityHints.map((h: any) => h.event).sort()).toEqual(["approvalRequested", "modelFailed", "modelResponded", "questionAnswered", "questionAsked", "submitted"]);
  expect((await read({ reportedHome: DATA_DIR })).activityHints).toBeUndefined();
  expect((await read({ account: { ...account, email: "changed@example.invalid" } })).activityHints).toBeUndefined();
  expect((await read({ turns: { [thread]: [{ id: turn, status: "completed", completedAt: 100 }] } })).activityHints).toBeUndefined();
  writeFileSync(file, readFileSync(file, "utf8").replace(/ \d+$/gm, " 1"));
  expect(get(thread, turn)).toHaveLength(6);
  expect(recentCodexSignals(directory, statusRegistration(directory)!)!(thread, turn)).toBeUndefined();
  await p.run("remove");
  expect(existsSync(file)).toBe(false);
}, 30000);
