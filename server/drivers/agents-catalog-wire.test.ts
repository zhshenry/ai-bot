// Pins the agents proxy's tools/list wire byte for byte, from source and from the bundle, and budgets its
// size: every engine converts this JSON for its provider, and it rides every turn. To change a tool on
// purpose, run with UPDATE_AGENTS_CATALOG_GOLDENS=1, review the golden diff, and move BUDGET_BASELINE by hand.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { waitForExit } from "../testing/cleanup.ts";
import { availableTools, catalogProfileFromEnv } from "./agents-catalog.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const PROXY_SOURCE = join(HERE, "agents-proxy.ts");
const GOLDENS = join(HERE, "agents-catalog-goldens");
const UPDATE = process.env.UPDATE_AGENTS_CATALOG_GOLDENS === "1";

interface Profile {
  env: Record<string, string>;
}

const flag = (on: boolean) => (on ? "1" : "0");

/** Every combination agentsIntegration() can produce; a name without "+non-chief" is a Chief of Staff's conversation, and
 * every one is a direct chat whose bot may pick its computer, unless it says otherwise. */
function profiles(): Record<string, Profile> {
  const all: Record<string, Profile> = {};
  for (const chief of [true, false]) {
    for (const skills of [false, true]) {
      for (const shared of [false, true]) {
        for (const voice of [false, true]) {
          const name = [skills && "skills", shared && "shared", voice && "voice", !chief && "non-chief"]
            .filter(Boolean).join("+") || "default";
          all[name] = {
            env: {
              AI_BOT_SKILL_AUTHORING_ENABLED: flag(skills),
              AI_BOT_SHARED_COMPUTERS_ENABLED: flag(shared),
              AI_BOT_VOICE_NOTES: flag(voice),
              AI_BOT_CHIEF_OF_STAFF: flag(chief),
              AI_BOT_COMPUTER_SELECTION: "1",
            },
          };
        }
      }
    }
  }
  for (const name of ["skills+shared+voice", "skills+shared+voice+non-chief"]) {
    all[`${name}+cloud-home`] = { env: { ...all[name]!.env, AI_BOT_CLOUD_HOME: "1" } };
  }
  all["skills+shared+voice+x"] = { env: { ...all["skills+shared+voice"]!.env, AI_BOT_X_RESEARCH: "1", AI_BOT_RESEARCH: "1" } };
  // A Team Cloud mounts message_person; the fullest profile carries it.
  all["skills+shared+voice+x+team"] = { env: { ...all["skills+shared+voice+x"]!.env, AI_BOT_TEAM_PEOPLE: "1" } };
  all["skills+shared+voice+x+team+images"] = { env: { ...all["skills+shared+voice+x+team"]!.env, AI_BOT_IMAGE_GENERATION: "1" } };
  all["default+legacy-switches"] = {
    env: { ...all.default!.env, AI_BOT_ROOM_TURN: "1", AI_BOT_OWN_THREAD_CREATION: "1", AI_BOT_EXTERNAL_RUNTIME: "1", AI_BOT_ACTIVE_WAITS: "0" },
  };
  // The person's MausBot holds a Chief's powers and adds its notification pair; AI_BOT_ADDS bounds what that costs.
  for (const name of ["default", "skills+shared+voice"]) all[`${name}+mausbot`] = { env: { ...all[name]!.env, AI_BOT_MAUSBOT: "1" } };
  // A chat that can never pick its computer: its Works on is Off, or it works on its team's computer. A room is one too.
  all["default+no-computer-pick"] = { env: { ...all.default!.env, AI_BOT_COMPUTER_SELECTION: "0" } };
  for (const name of ["default", "non-chief"]) all[`${name}+room`] = { env: { ...all[name]!.env, AI_BOT_COMPUTER_SELECTION: "0", AI_BOT_ROOM: "1" } };
  all["default+images"] = { env: { ...all.default!.env, AI_BOT_IMAGE_GENERATION: "1" } };
  all["skills+shared+voice+x+team+images+hosting"] = { env: { ...all["skills+shared+voice+x+team+images"]!.env, AI_BOT_APP_HOSTING: "1" } };
  all["default+hosting"] = { env: { ...all.default!.env, AI_BOT_APP_HOSTING: "1" } };
  // A bot whose person turned groups off; the fullest profile has every group on.
  all["default+tools-off"] = { env: { ...all.default!.env, AI_BOT_TOOLS_OFF: "pages,meetings" } };
  return all;
}

const PROFILES = profiles();
const CHIEF_ONLY_TOOLS = ["retry_thread"];
const CHIEF_TARGET_TOOLS = ["reset_cloud_computer"];
const TEAMWORK_TOOLS = ["list_room_targets", "coordinate_bots", "assignment_status", "list_bots", "list_rooms", "list_threads", "post_to_room"];
const AI_BOT_TOOLS = ["list_unread_notifications", "mark_notifications_read"];
/** MausBot's tools may make its list at most this much longer than the same Chief's without them. */
const AI_BOT_ADDS = 0.02;
const RESEARCH_TOOLS = ["x_search", "research_search", "research_endpoint", "research_call"];
/** Only on the person's own Cloud: never on the fullest profile, a Team Cloud's. */
const OWN_CLOUD_TOOLS = ["ask_for_computer"];
/** The fullest profile, checked in whole; every other one is pinned by tool names, bytes and sha256. */
const FULL = "skills+shared+voice+x+team+images+hosting";

/** Bytes when the budget was last set; a profile may move at most 2% either way (lower it to lock in a win). */
const BUDGET_BASELINE: Record<string, number> = {
  "default": 50108,
  "voice": 50889,
  "shared": 52373,
  "shared+voice": 53154,
  "skills": 52429,
  "skills+voice": 53210,
  "skills+shared": 54694,
  "skills+shared+voice": 55475,
  "non-chief": 49046,
  "voice+non-chief": 49827,
  "shared+non-chief": 51311,
  "shared+voice+non-chief": 52092,
  "skills+non-chief": 51367,
  "skills+voice+non-chief": 52148,
  "skills+shared+non-chief": 53632,
  "skills+shared+voice+non-chief": 54413,
  "skills+shared+voice+cloud-home": 55231,
  "skills+shared+voice+non-chief+cloud-home": 54169,
  "skills+shared+voice+x": 55475,
  "skills+shared+voice+x+team": 55475,
  "skills+shared+voice+x+team+images": 57940,
  "default+legacy-switches": 50108,
  "default+mausbot": 50759,
  "skills+shared+voice+mausbot": 56126,
  "default+no-computer-pick": 48906,
  "default+room": 46320,
  "non-chief+room": 45258,
  "default+images": 52573,
  "skills+shared+voice+x+team+images+hosting": 57940,
  "default+hosting": 50108,
  "default+tools-off": 47245
};

const RPC_PREFIX = '{"jsonrpc":"2.0","id":1,"result":';

/** One tools/list `result` from a fresh proxy, sliced out of the raw stdout line, never re-serialized. */
async function toolsListWire(entry: string, env: Record<string, string>): Promise<string> {
  // A developer shell or an AI Bot turn can carry AI_BOT_* switches; the profile must be the only source.
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("AI_BOT_")));
  const child = spawn(process.execPath, [entry], {
    env: { ...inherited, AI_BOT_HARNESS_URL: "http://127.0.0.1:9", AI_BOT_BOT_ID: "bot-golden", AI_BOT_THREAD_ID: "thread-golden", AI_BOT_COMMS_TOKEN: "unused", ...env },
    stdio: ["pipe", "pipe", "inherit"],
  });
  try {
    const line = await new Promise<string>((resolve, reject) => {
      let buffer = "";
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        buffer += chunk;
        const newline = buffer.indexOf("\n");
        if (newline !== -1) resolve(buffer.slice(0, newline));
      });
      child.on("error", reject);
      child.on("exit", (code) => reject(new Error(`agents proxy exited (${code}) before answering tools/list`)));
      // stdin stays open until the answer is read: on Windows a pipe write in flight dies with the proxy.
      child.stdin.write('{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n');
    });
    expect(line.startsWith(RPC_PREFIX) && line.endsWith("}")).toBe(true);
    return line.slice(RPC_PREFIX.length, -1);
  } finally {
    await waitForExit(child, { signal: "SIGTERM" });
  }
}

async function wireForEveryProfile(entry: string): Promise<Record<string, string>> {
  const names = Object.keys(PROFILES);
  const wires = await Promise.all(names.map((name) => toolsListWire(entry, PROFILES[name]!.env)));
  return Object.fromEntries(names.map((name, index) => [name, wires[index]!]));
}

const bytes = (text: string) => Buffer.byteLength(text, "utf8");
const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
type Tool = { name: string };
const toolsOf = (wire: string) => (JSON.parse(wire) as { tools: Tool[] }).tools;

const goldenPath = join(GOLDENS, "full.tools-list.json");
const manifestPath = join(GOLDENS, "profiles.json");
// Pretty-printed for readable diffs and compared after JSON.parse, so a CRLF checkout cannot fail them.
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const writeJson = (path: string, value: unknown) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
};

const manifestOf = (wires: Record<string, string>) =>
  Object.fromEntries(Object.entries(wires).map(([name, wire]) => [
    name,
    { bytes: bytes(wire), sha256: sha256(wire), tools: toolsOf(wire).map((tool) => tool.name) },
  ]));

let wires: Record<string, string> = {};

beforeAll(async () => {
  wires = await wireForEveryProfile(PROXY_SOURCE);
  if (UPDATE) {
    writeJson(goldenPath, JSON.parse(wires[FULL]!));
    writeJson(manifestPath, manifestOf(wires));
  }
}, 120_000);

describe("agents proxy tools/list golden", () => {
  it("round-trips through JSON.parse unchanged, so a parsed golden can stand for the bytes", () => {
    for (const wire of Object.values(wires)) expect(JSON.stringify(JSON.parse(wire))).toBe(wire);
  });

  it("the fullest profile is byte-identical to its golden", () => {
    const golden = readJson(goldenPath);
    const wire = wires[FULL]!;
    expect(JSON.parse(wire)).toEqual(golden);
    expect(wire).toBe(JSON.stringify(golden));
  });

  it("offers the three wait tools right after the trigger tools in every chat, with or without a wait, and none in a room", () => {
    for (const [name, wire] of Object.entries(wires)) {
      const names = toolsOf(wire).map((tool) => tool.name);
      const at = names.indexOf("delete_trigger");
      expect(at, name).toBeGreaterThan(-1);
      const waits = PROFILES[name]!.env.AI_BOT_ROOM === "1" ? [] : ["wait_until", "list_waits", "cancel_wait"];
      expect(names.slice(at + 1, at + 1 + waits.length), name).toEqual(waits);
      expect(names.filter((tool) => /wait/.test(tool) && tool !== "assignment_status"), name).toEqual(waits);
    }
  });

  it("every profile matches its pinned tool names, byte count and sha256", () => {
    expect(manifestOf(wires)).toEqual(readJson(manifestPath));
  });

  it("every profile is a by-name subset of the full golden, tool bytes included", () => {
    const full = new Map(toolsOf(wires[FULL]!).map((tool) => [tool.name, JSON.stringify(tool)]));
    for (const [name, profile] of Object.entries(PROFILES)) {
      for (const tool of toolsOf(wires[name]!)) {
        if (profile.env.AI_BOT_CLOUD_HOME === "1" && (tool.name === "select_computer" || OWN_CLOUD_TOOLS.includes(tool.name))) continue;
        if (profile.env.AI_BOT_CHIEF_OF_STAFF === "0" && CHIEF_TARGET_TOOLS.includes(tool.name)) continue;
        if (profile.env.AI_BOT_MAUSBOT === "1" && AI_BOT_TOOLS.includes(tool.name)) continue;
        expect(JSON.stringify(tool), `${name}: ${tool.name}`).toBe(full.get(tool.name));
      }
    }
  });

  it("keeps teammate work available without separate bot chats", () => {
    type SchemaTool = Tool & { description: string; inputSchema: { properties: Record<string, { enum?: string[]; description?: string }> } };
    for (const [name, wire] of Object.entries(wires)) {
      const tools = new Map((toolsOf(wire) as SchemaTool[]).map((tool) => [tool.name, tool]));
      for (const tool of TEAMWORK_TOOLS) expect(tools.has(tool), `${name}: ${tool}`).toBe(true);
      for (const alias of ["delegate_bot", "ask_bot", "send_to_bot", "check_delegation", "wait_delegation"]) expect(tools.has(alias), `${name}: ${alias}`).toBe(false);
      expect(JSON.stringify([...tools.values()])).not.toMatch(/Deprecated alias|works for this release/);
      const coordinate = tools.get("coordinate_bots")!.inputSchema.properties;
      expect(Object.keys(coordinate)).toEqual(["group_id", "bot_ids", "message", "reason", "rework", "thread", "title", "in_my_folder", "reply", "consult", "done_when", "answers", "files"]);
      expect(coordinate.thread).toMatchObject({ type: "string", description: expect.stringContaining("threadId") });
      expect(coordinate.thread!.enum).toBeUndefined();
      expect(coordinate.reply!.enum).toEqual(["resume", "none"]);
      expect(Object.keys(tools.get("assignment_status")!.inputSchema.properties)).toEqual(["id", "wait_ms"]);
      for (const retired of ["start_thread", "close_thread", "burst"]) expect(tools.has(retired), `${name}: ${retired}`).toBe(false);
      expect(wire).not.toMatch(/Brief synchronous consultation|DEFAULT FOR ASSIGNING WORK|BLOCKING status tool/);
    }
  });

  // Providers cache a prompt from its start, tools first: one bot's id in a schema makes every other bot rewrite the whole list.
  it("lists the same bytes for two bots of the same role", () => {
    for (const chief of [true, false]) {
      const lists = ["bot-one", "bot-two"].map((botId) => JSON.stringify(availableTools({ ...catalogProfileFromEnv({}), chief, botId })));
      expect(lists[1]).toBe(lists[0]);
      expect(lists[0]).not.toContain("bot-one");
    }
  });


  it("mounts message_person everywhere: every plan's bots can reach the person's Inbox", () => {
    const names = (wire: string) => toolsOf(wire).map((tool) => tool.name);
    for (const name of Object.keys(PROFILES)) expect(names(wires[name]!), name).toContain("message_person");
  });

  it("mounts ask_for_computer only on a person's own Cloud that is lent their computer, never a Team Cloud", () => {
    for (const [name, profile] of Object.entries(PROFILES)) {
      expect(toolsOf(wires[name]!).some((tool) => tool.name === "ask_for_computer"), name)
        .toBe(profile.env.AI_BOT_CLOUD_HOME === "1" && profile.env.AI_BOT_SHARED_COMPUTERS_ENABLED === "1" && profile.env.AI_BOT_TEAM_PEOPLE !== "1");
    }
    const team = catalogProfileFromEnv({ ...PROFILES["skills+shared+voice+cloud-home"]!.env, AI_BOT_TEAM_PEOPLE: "1", AI_BOT_BOT_ID: "bot-golden" });
    expect(availableTools(team).map((tool) => tool.name)).not.toContain("ask_for_computer");
  });

  it("never mounts paid app hosting tools, including with saved hosting switches", () => {
    for (const [name, wire] of Object.entries(wires)) {
      const names = toolsOf(wire).map((tool) => tool.name);
      expect(names, name).not.toContain("publish_app");
      expect(names, name).not.toContain("check_app_hosting");
    }
    expect(wires["default+hosting"]).toBe(wires.default);
  });

  it("mounts generate_image and edit_image only when an image provider is set up, and adds nothing else", () => {
    const names = (wire: string) => toolsOf(wire).map((tool) => tool.name);
    expect(names(wires["default+images"]!).filter((tool) => tool !== "generate_image" && tool !== "edit_image")).toEqual(names(wires.default!));
    for (const [name, profile] of Object.entries(PROFILES)) {
      expect(names(wires[name]!).includes("generate_image"), name).toBe(profile.env.AI_BOT_IMAGE_GENERATION === "1");
    }
  });

  it("leaves out only the tools of the groups a bot has off", () => {
    const names = (wire: string) => toolsOf(wire).map((tool) => tool.name);
    const PAGE_TOOLS = ["show_html", "publish_page", "unpublish_page", "share"];
    expect(names(wires["default+tools-off"]!)).toEqual(names(wires.default!).filter((tool) => !PAGE_TOOLS.includes(tool)));
    for (const [name, profile] of Object.entries(PROFILES)) {
      expect(names(wires[name]!).includes("show_html"), name).toBe(profile.env.AI_BOT_TOOLS_OFF === undefined);
    }
  });

  it("ignores the switches that once picked a catalog profile", () => {
    expect(wires["default+legacy-switches"]).toBe(wires.default);
    const profile = catalogProfileFromEnv({ AI_BOT_BOT_ID: "bot-golden", AI_BOT_CHIEF_OF_STAFF: "1", AI_BOT_COMPUTER_SELECTION: "1", AI_BOT_ROOM_TURN: "1", AI_BOT_OWN_THREAD_CREATION: "1", AI_BOT_EXTERNAL_RUNTIME: "1", AI_BOT_ACTIVE_WAITS: "0" });
    expect(JSON.stringify({ tools: availableTools(profile) })).toBe(wires.default);
    expect(profile).not.toHaveProperty("activeWaits");
    expect(profile).not.toHaveProperty("coordinating");
    expect(profile).not.toHaveProperty("externalRuntime");
    expect(profile).not.toHaveProperty("ownThreadCreation");
  });

  it("shows a Cloud home's bots no Local VM and no this computer, and every other server both", () => {
    type SelectTool = Tool & { inputSchema: { properties: { surface: { enum: string[]; description: string } } } };
    const select = (wire: string) => toolsOf(wire).find((tool) => tool.name === "select_computer") as SelectTool;
    const cloudHome = Object.keys(PROFILES).filter((name) => name.endsWith("+cloud-home"));
    expect(cloudHome).toHaveLength(2);
    for (const name of cloudHome) {
      const desktop = wires[name.slice(0, -"+cloud-home".length)]!;
      const names = toolsOf(wires[name]!).map((tool) => tool.name);
      expect(names).toEqual(expect.arrayContaining(OWN_CLOUD_TOOLS));
      expect(names.filter((tool) => !OWN_CLOUD_TOOLS.includes(tool))).toEqual(toolsOf(desktop).map((tool) => tool.name).filter((tool) => tool !== "vm_exec"));
      expect(select(desktop).inputSchema.properties.surface.enum).toEqual(["auto", "cloud", "vm", "local", "browser"]);
      expect(toolsOf(desktop).map((tool) => tool.name)).toContain("vm_exec");
      const surface = select(wires[name]!).inputSchema.properties.surface;
      expect(surface.enum).toEqual(["auto", "cloud", "browser"]);
      expect(surface.description).not.toMatch(/\b(?:vm|local) =/);
    }
  });

  it("shares basic profile, room and creation tools across roles and removes person-only operations", () => {
    type SchemaTool = Tool & { description: string; inputSchema: { properties: Record<string, unknown> } };
    const nonChief = Object.keys(PROFILES).filter((name) => PROFILES[name]!.env.AI_BOT_CHIEF_OF_STAFF === "0");
    expect(nonChief).toHaveLength(10);
    for (const name of nonChief) {
      const chiefTools = toolsOf(wires[name.startsWith("non-chief") ? name.replace("non-chief", "default") : name.replace("+non-chief", "")]!) as SchemaTool[];
      const tools = new Map((toolsOf(wires[name]!) as SchemaTool[]).map((tool) => [tool.name, tool]));
      expect(tools.has("create_bot"), name).toBe(true);
      expect(chiefTools.map((tool) => tool.name)).toEqual(expect.arrayContaining(CHIEF_ONLY_TOOLS));
      expect([...tools.keys()], name).toEqual(chiefTools.map((tool) => tool.name).filter((tool) => !CHIEF_ONLY_TOOLS.includes(tool)));
      for (const chiefTool of chiefTools.filter((tool) => tools.has(tool.name))) {
        let expected: SchemaTool = chiefTool;
        if (chiefTool.name === "reset_cloud_computer") {
          const { for_bot_id: target, ...properties } = chiefTool.inputSchema.properties;
          expect(target, name).toBeDefined();
          expected = { ...chiefTool, inputSchema: { ...chiefTool.inputSchema, properties } };
        }
        expect(JSON.stringify(tools.get(chiefTool.name)), `${name}: ${chiefTool.name}`).toBe(JSON.stringify(expected));
      }
      for (const retired of ["list_team_setup", "propose_team_setup", "propose_bot_deletion"]) expect(tools.has(retired)).toBe(false);
      for (const shared of ["manage_room", "list_team_library"]) expect(tools.has(shared)).toBe(true);
      expect(tools.get("propose_profile")!.inputSchema.properties).toHaveProperty("for_bot_id");
      expect(JSON.stringify(tools.get("propose_profile"))).not.toContain("browserProfile");
      expect(tools.get("create_bot")!.inputSchema.properties).toHaveProperty("copy_from_bot_id");
      expect(tools.get("create_bot")!.inputSchema.properties).toHaveProperty("section");
      expect(tools.get("trigger_info")!.inputSchema.properties).toHaveProperty("for_bot_id");
      for (const own of ["propose_model", "trigger", "delete_trigger"]) {
        expect(tools.get(own)!.inputSchema.properties, `${name}: ${own}`).not.toHaveProperty("for_bot_id");
      }
    }
  });

  it("leaves out only what a room, and a chat that can never pick its computer, would be refused", () => {
    const names = (name: string) => toolsOf(wires[name]!).map((tool) => tool.name);
    expect(names("default+no-computer-pick")).toEqual(names("default").filter((tool) => tool !== "select_computer"));
    for (const name of ["default", "non-chief"]) {
      expect(names(`${name}+room`), name).toEqual(names(name).filter((tool) => !["select_computer", "wait_until", "list_waits", "cancel_wait", "check_back", "burst", "rename_thread"].includes(tool)));
    }
    for (const [name, profile] of Object.entries(PROFILES)) {
      expect(names(name).includes("select_computer"), name).toBe(profile.env.AI_BOT_COMPUTER_SELECTION === "1");
      expect(names(name).includes("show_widget"), name).toBe(true);
      expect(names(name).includes("show_html"), name).toBe(profile.env.AI_BOT_TOOLS_OFF === undefined);
      expect(names(name).includes("wait_until"), name).toBe(profile.env.AI_BOT_ROOM !== "1");
    }
  });

  it("never mounts retired research tools, including with saved research switches", () => {
    for (const [name, wire] of Object.entries(wires)) {
      const names = toolsOf(wire).map((tool) => tool.name);
      for (const tool of RESEARCH_TOOLS) expect(names, name).not.toContain(tool);
    }
    expect(wires["skills+shared+voice+x"]).toBe(wires["skills+shared+voice"]);
  });

  it("is what the catalog module computes in-process, so another front end mounts the same tools", () => {
    for (const [name, profile] of Object.entries(PROFILES)) {
      const tools = availableTools(catalogProfileFromEnv({ AI_BOT_BOT_ID: "bot-golden", ...profile.env }));
      expect(JSON.stringify({ tools }), name).toBe(wires[name]);
    }
  });

  it("writes the trigger fields out once, for every action of the trigger tool", () => {
    type TriggerTool = Tool & { inputSchema: { properties: Record<string, unknown> } };
    const trigger = toolsOf(wires[FULL]!).find((tool) => tool.name === "trigger") as TriggerTool;
    expect(Object.keys(trigger.inputSchema.properties)).toEqual(expect.arrayContaining(["action", "trigger_id", "when", "name", "instructions", "schedule", "run_on", "timing", "result_mode", "same_conversation"]));
    expect(trigger.inputSchema.properties).not.toHaveProperty("for_bot_id");
    for (const field of ["changes", "filter", "event_config", "app", "account", "timeout_minutes", "clear_timeout", "continuity", "overlap", "run_on_startup"]) expect(trigger.inputSchema.properties).not.toHaveProperty(field);
    for (const wire of Object.values(wires)) expect(wire.match(/"every_minutes":/g)).toHaveLength(1);
  });

  it("uses no JSON-Schema keyword a provider conversion is known to drop or mangle", () => {
    for (const [name, wire] of Object.entries(wires)) {
      expect(wire.match(/"(\$ref|\$defs|definitions|oneOf|anyOf|allOf)":/g), name).toBeNull();
    }
  });
});

describe("agents proxy tools/list from the packaged bundle", () => {
  let directory = "";
  afterAll(() => {
    if (directory) rmSync(directory, { recursive: true, force: true });
  });

  it("serves the same bytes with no source tree beside it", async () => {
      // Same esbuild options as scripts/bundle-server.mjs: the proxy runs as its own process from one inlined file.
    directory = realpathSync(mkdtempSync(join(tmpdir(), "aibot-agents-proxy-bundle-")));
    await build({
      entryPoints: [PROXY_SOURCE],
      bundle: true,
      platform: "node",
      target: "node20",
      format: "esm",
      outbase: join(HERE, ".."),
      outdir: directory,
      logLevel: "silent",
    });
    const bundled = join(directory, "drivers", "agents-proxy.js");
    expect(existsSync(bundled)).toBe(true);
    expect(readFileSync(bundled, "utf8")).not.toMatch(/from\s+["']\.{1,2}\//);
    expect(await wireForEveryProfile(bundled)).toEqual(wires);
  }, 120_000);
});

describe("agents proxy tools/list wire size", () => {
  it("prints per-tool and total UTF-8 bytes", () => {
    const shown = [FULL, "skills+shared+voice+non-chief"];
    const perTool = new Map<string, Record<string, number>>();
    for (const name of shown) {
      for (const tool of toolsOf(wires[name]!)) {
        perTool.set(tool.name, { ...perTool.get(tool.name), [name]: bytes(JSON.stringify(tool)) });
      }
    }
    const largest = (sizes: Record<string, number>) => Math.max(...Object.values(sizes));
    const rows = [...perTool.entries()].sort((a, b) => largest(b[1]) - largest(a[1]));
    const lines = [
      "agents proxy tools/list, UTF-8 bytes of the serialized result",
      "",
      "total per profile:",
      ...Object.entries(wires).map(([name, wire]) => `  ${String(bytes(wire)).padStart(6)}  ${String(toolsOf(wire).length).padStart(2)} tools  ${name}`),
      "",
      `per tool (${shown.join(" | ")}); every other profile is a by-name subset with identical tool bytes:`,
      ...rows.map(([tool, sizes]) => `  ${shown.map((name) => String(sizes[name] ?? "-").padStart(6)).join(" ")}  ${tool}`),
    ];
    console.log(lines.join("\n"));
    expect(rows.length).toBeGreaterThan(0);
  });

  it.each(Object.keys(PROFILES).filter((name) => name.endsWith("+mausbot")))("%s adds at most 2% to the same Chief's list", (name) => {
    const without = name.slice(0, -"+mausbot".length);
    const tools = toolsOf(wires[name]!).map((tool) => tool.name);
    expect(tools.slice(-AI_BOT_TOOLS.length)).toEqual(AI_BOT_TOOLS);
    expect(tools.slice(0, -AI_BOT_TOOLS.length)).toEqual(toolsOf(wires[without]!).map((tool) => tool.name));
    expect(bytes(wires[name]!)).toBeLessThanOrEqual(Math.floor(bytes(wires[without]!) * (1 + AI_BOT_ADDS)));
  });

  it.each(Object.keys(PROFILES))("%s stays within 2% of its budget baseline", (name) => {
    const baseline = BUDGET_BASELINE[name];
    expect(baseline, `${name} has no BUDGET_BASELINE entry`).toBeTypeOf("number");
    const actual = bytes(wires[name]!);
    expect(actual, `${name} grew past its budget (${baseline} + 2%). Trim the catalog, or raise BUDGET_BASELINE on purpose.`)
      .toBeLessThanOrEqual(Math.floor(baseline! * 1.02));
    expect(actual, `${name} shrank by more than 2%. Lower BUDGET_BASELINE to ${actual} so the saving cannot creep back.`)
      .toBeGreaterThanOrEqual(Math.ceil(baseline! * 0.98));
  });
});
