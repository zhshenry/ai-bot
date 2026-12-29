import { readFileSync } from "node:fs";
import { afterEach, expect, it } from "vitest";
import { codexAdapter, codexMapping } from "./codex-adapter.ts";
import { runAdapterCode, validateAdapter } from "./connector-packages/adapter.ts";
import { switchConnector } from "./connector-packages/runtime.ts";

const code = (source: string) => readFileSync(`connector-sources/apps/codex/connectors/${source}/adapter.js`, "utf8").trim().replace(/^export default /, "");
const use = (id: "codex" | "codex-desktop", adapter: string, tools = ["session"]) =>
  switchConnector(id, { instance: "fixture", config: { service: id, source: id === "codex" ? "cli" : "desktop" }, tools, adapter });

afterEach(() => {
  switchConnector("codex", undefined);
  switchConnector("codex-desktop", undefined);
});

it("continues to read native metadata without a package or with a version-only adapter", () => {
  const legacy = '(operation) => { if (operation !== "cliVersion") throw Error(); return "1.0.0" }';
  expect(codexMapping(legacy)).toBeUndefined();
  const row = { name: "Guardian", source: "cli" };
  expect(codexAdapter("codex").thread(row)).toBe(row);
  use("codex", legacy);
  const adapter = codexAdapter("codex");
  expect(adapter.isGuardian(row)).toBe(false);
  expect(adapter.isGuardian({ source: { subagent: { other: "guardian_review" } } })).toBe(false);
  expect(adapter.isGuardian({ source: { subagent: { other: "guardian" } } })).toBe(true);
  expect(adapter.isGuardian({ source: { subAgent: { other: "guardian" } } })).toBe(true);
  expect(adapter.isGuardian({ source: { sub_agent: { other: "guardian" } } })).toBe(true);
  expect(adapter.thread(row)).toBe(row);
});

it.each(["cli", "desktop"])("accepts version probes and bounded %s metadata mappings", source => {
  const id = source === "cli" ? "codex" : "codex-desktop";
  const script = code(source);
  validateAdapter(script);
  expect(runAdapterCode(script, "cliVersion", { tokens: ["codex", "cli", "0.183.0"] })).toBe("0.183.0");
  use(id, script);
  const adapter = codexAdapter(id);
  expect(codexAdapter(id)).toBe(adapter);
  const raw = { id: "child", cwd: "project", modelProvider: "original", preview: "thread", status: { state: "active" },
    source: { subAgent: { thread_spawn: { parent_thread_id: "parent", agent_role: "guardian" } } } };
  expect(adapter.isGuardian(raw)).toBe(true);
  expect(adapter.isGuardian({ source: { subagent: { other: "guardian-customer" } } })).toBe(false);
  expect(adapter.isGuardian({ source: { subagent: { other: "assistant" } }, name: "guardian" })).toBe(false);
  expect(adapter.lineage(raw)).toEqual({ subagent: true, parentThreadId: "parent" });
  expect(adapter.lineage({ source: { subagent: { threadSpawn: { parentThreadId: "parent" } } } })).toEqual({ subagent: true, parentThreadId: "parent" });
  expect(adapter.thread(raw)).toEqual({ ...raw, name: "thread", status: { state: "active", type: "active" } });
  expect(adapter.thread({ status: { type: "active", state: "idle" } }).status.type).toBe("active");
  expect(adapter.sourceKinds(false)).not.toContain("subAgent");
  expect(adapter.sourceKinds(true)).toContain("subAgent");
  expect(adapter.page({ items: [raw], next_cursor: "next" })).toMatchObject({ data: [raw], nextCursor: "next" });
  expect(() => adapter.page({ data: {}, items: [raw] })).toThrow();
  expect(() => adapter.page({ data: [], nextCursor: 3 })).toThrow();
  expect(adapter.model({ model_id: "m", supported_reasoning_efforts: ["high"], is_default: true }))
    .toMatchObject({ model: "m", supportedReasoningEfforts: ["high"], isDefault: true });
  expect(adapter.error(-32601)).toBe("unsupported");
  expect(adapter.error(-1234)).toBeUndefined();
});

it("invalidates only the upgraded adapter and blocks unavailable or unapproved connections", () => {
  use("codex", code("cli"));
  use("codex-desktop", code("desktop"));
  const cli = codexAdapter("codex"), desktop = codexAdapter("codex-desktop");
  const row = { displayTitle: "new" };
  expect(cli.thread(row).name).toBeUndefined();
  use("codex", code("cli").replace('["name", "preview"]', '["displayTitle", "name"]'));
  expect(codexAdapter("codex").thread(row).name).toBe("new");
  expect(codexAdapter("codex-desktop")).toBe(desktop);
  expect(desktop.thread(row).name).toBeUndefined();
  use("codex", code("cli"), ["discover"]);
  expect(() => codexAdapter("codex")).toThrow();
  switchConnector("codex", null);
  expect(() => codexAdapter("codex")).toThrow();
});

it("rejects identity, control, evidence and arbitrary field declarations", () => {
  for (const key of ["id", "cwd", "modelProvider", "execute", "latestTurn", "canControlCurrentTurn"]) {
    expect(() => codexMapping(code("cli").replace("title:", key + ":"))).toThrow("Invalid Codex mapping");
  }
  expect(() => codexMapping(code("cli").replace('"name", "preview"', '"account"'))).toThrow("Invalid Codex mapping");
});
