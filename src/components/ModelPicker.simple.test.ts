import { Children, createElement, isValidElement, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { Bot, InstanceInfo } from "@/state/store";
import type { EffortLevel } from "../../shared/wire";
import type { MenuGroup, SimpleMenu } from "@/lib/simple-model-menu";
import type { SimpleThinking } from "./SimpleModelMenu";
import { Select } from "./Select";

// Hook-by-call-order harness: the picker's own state survives between renders, effects never run, and handlers are read
// off the element tree.
const fixture = vi.hoisted(() => {
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
  return {
    cloudHome: false,
    ownerOrAdmin: true as boolean | null,
    values: [] as unknown[],
    index: 0,
    own: 0,
    instances: [] as InstanceInfo[],
    bots: [] as Bot[],
    dispatch: (() => {}) as (...args: unknown[]) => void,
    refreshModels: (() => Promise.resolve()) as (instanceId: string) => Promise<void>,
    refreshInstances: (() => Promise.resolve()) as () => Promise<void>,
  };
});
vi.mock("@/state/store-select", async (importOriginal) => (await import("@/testing/plain-store-select")).plainStoreSelect(await importOriginal()));
vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useState: (initial: unknown) => {
    const index = fixture.index++;
    if (!(index in fixture.values)) fixture.values[index] = typeof initial === "function" ? initial() : initial;
    return [fixture.values[index], (next: unknown) => {
      fixture.values[index] = typeof next === "function" ? next(fixture.values[index]) : next;
    }];
  },
  useEffect: () => {},
}));
vi.mock("./MenuMotion", () => ({ useMenuMotion: (open: boolean) => ({ shown: open, closing: false, className: "", exitProps: {} }) }));

vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => fixture.ownerOrAdmin }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/state/store")>()),
  useStore: () => ({
    state: { instances: fixture.instances, bots: fixture.bots, modelVariantSessions: {}, config: { cloudHome: fixture.cloudHome } },
    dispatch: fixture.dispatch,
    refreshInstances: fixture.refreshInstances,
    refreshModels: fixture.refreshModels,
  }),
}));

const { ModelPicker, ModelVariantRow, SIMPLE_POPOVER_WIDTH } = await import("./ModelPicker");
const { ModelEngineRail } = await import("./ModelPickerFull");
const { SimpleModelMenu } = await import("./SimpleModelMenu");
const { EngineSetup } = await import("./EngineSetup");

afterAll(() => vi.unstubAllGlobals());

type Node = ReactElement<Record<string, unknown> & { children?: ReactNode }>;
function nodes(value: ReactNode): Node[] {
  return Children.toArray(value).flatMap((child) => {
    if (!isValidElement(child)) return [];
    const node = child as Node;
    return [node, ...nodes(node.props.children)];
  });
}

type Option = InstanceInfo["models"]["options"][number];
const levels: EffortLevel[] = ["low", "medium", "high", "xhigh", "max"];
const claudeModels: Option[] = [
  { id: "claude-opus-5-5", label: "Opus 5.5" },
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5" },
  { id: "claude-haiku-4-5-20251001", label: "Haiku 4.5" },
];
const claude = (authenticated = true, options: Option[] = claudeModels): InstanceInfo => ({
  instanceId: "claude", driverKind: "pi-agent", displayName: "Claude", access: "api",
  snapshot: { state: "available", version: "2.1.300", authenticated },
  models: { default: "claude-opus-5-5", options },
  capabilities: { effortLevels: levels },
  authentication: { method: "paste-code", signOut: true },
  install: { command: { win32: "npm i -g @anthropic-ai/claude-code", linux: "npm i -g @anthropic-ai/claude-code" }, signInCommand: "claude" },
});
const engine = (instanceId: string, driverKind: string, displayName: string, access: InstanceInfo["access"], options: Option[]): InstanceInfo => ({
  instanceId, driverKind, displayName, access,
  snapshot: { state: "available", version: "1.0.0", authenticated: true },
  models: { default: options.find((option) => !option.custom)?.id ?? "", options },
});
const codex = engine("codex", "codex", "Codex", "subscription", [{ id: "gpt-5.6", label: "GPT-5.6" }]);
const grok = engine("grok", "grokAgent", "Grok", "subscription", [{ id: "grok-5", label: "Grok 5" }]);
const cursor = engine("cursor", "cursorAgent", "Cursor", "subscription", [{ id: "auto", label: "Auto" }]);
const openaiKey = engine("openai", "pi-agent", "OpenAI", "api", [{ id: "gpt-5.6", label: "GPT-5.6" }]);
const claudeKey = engine("claudeApi", "pi-agent", "Claude (API key)", "api", claudeModels);
const local = engine("pi", "pi-agent", "pi", "custom", [
  { id: "qwen", label: "Qwen 3", custom: true },
  { id: "mistral", label: "Mistral Small", custom: true },
  { id: "phi", label: "Phi 4", custom: true },
  { id: "llama", label: "Llama 4", custom: true, loaded: true },
  { id: "deepseek", label: "DeepSeek R2", custom: true },
  { id: "gemma", label: "Gemma 4", custom: true, loaded: true },
  { id: "granite", label: "Granite 4", custom: true },
]);
const many = (count: number): Option[] =>
  Array.from({ length: count }, (_, index) => ({ id: `model-${index + 1}`, label: `Model ${index + 1}` }));

function bot(effort?: EffortLevel, instanceId = "claude", model = "claude-opus-5-5"): Bot {
  return {
    id: "scout", threadId: "thread-scout", name: "Scout", title: "", description: "", notifications: true,
    color: "green", unread: false, messages: [],
    modelSelection: { instanceId, model, ...(effort ? { effort } : {}) },
  };
}

function render(forBot: Bot, options: { contained?: boolean; thread?: boolean } = {}) {
  fixture.values.length = Math.min(fixture.values.length, fixture.own);
  let tree: ReactNode = null;
  function Capture() {
    fixture.index = 0;
    tree = options.contained
      ? ModelPicker({ bot: forBot, contained: true, label: "Default model", ...(options.thread ? { threadId: forBot.threadId } : {}) })
      : ModelPicker({ bot: forBot, threadId: forBot.threadId });
    fixture.own = fixture.index;
    return tree;
  }
  const html = renderToStaticMarkup(createElement(Capture));
  return { html, nodes: nodes(tree) };
}

function open(forBot: Bot, options: { contained?: boolean; thread?: boolean } = {}) {
  const trigger = render(forBot, options).nodes.find((node) => node.props["data-tour"] === "model")!;
  (trigger.props.onClick as () => void)();
  return render(forBot, options);
}

type Rendered = ReturnType<typeof render>;
/** The class of the button a trigger element draws (Simple's trigger is its own component). */
const buttonClass = (trigger: ReactElement) => /^<button[^>]*\sclass="([^"]*)"/.exec(renderToStaticMarkup(trigger))?.[1] ?? "";
const pane = (rendered: Rendered) =>
  rendered.nodes.find((node) => node.type === SimpleModelMenu) as ReactElement<ComponentProps<typeof SimpleModelMenu>> | undefined;
const list = (rendered: Rendered): SimpleMenu => pane(rendered)!.props.menu;
const menu = (html: string) => html.slice(html.indexOf("data-model-picker-content"));
const region = (html: string, marker: string, next?: string) =>
  html.slice(html.indexOf(marker), next ? html.indexOf(next) : undefined);
const group = (rendered: Rendered, instanceId: string): MenuGroup | undefined =>
  list(rendered).groups.find((entry) => entry.instance.instanceId === instanceId);
const labels = (rendered: Rendered, instanceId = "claude") => {
  const body = group(rendered, instanceId)?.body;
  return body?.kind === "models" ? body.rows.map((row) => row.label) : [];
};
const instance = (instanceId: string) => fixture.instances.find((entry) => entry.instanceId === instanceId)!;
const thinking = (rendered: Rendered) => pane(rendered)!.props.thinking as Extract<SimpleThinking, { levels: readonly EffortLevel[] }>;
const click = (node: Node | undefined) => (node!.props.onClick as (event: { detail: number }) => void)({ detail: 1 });

beforeEach(() => {
  fixture.cloudHome = false;
  fixture.ownerOrAdmin = true;
  fixture.values = [];
  fixture.index = 0;
  fixture.own = 0;
  fixture.instances = [claude()];
  fixture.bots = [];
  fixture.dispatch = vi.fn();
  fixture.refreshModels = vi.fn(() => Promise.resolve());
  fixture.refreshInstances = vi.fn(() => Promise.resolve());
});

describe("the current model connection picker", () => {
  it("lists the complete catalog with one checked model, reasoning and model settings", () => {
    const opened = open(bot("high"));
    const html = menu(opened.html);
    expect(opened.nodes.some(node => node.type === ModelEngineRail)).toBe(false);
    expect(list(opened).modelList).toBe(true);
    expect(list(opened).current).toBeNull();
    expect(labels(opened)).toEqual(["Opus 5.5", "Sonnet 5.5", "Haiku 4.5"]);
    const body = group(opened, "claude")!.body;
    expect(body.kind).toBe("models");
    if (body.kind !== "models") throw new Error("missing catalog");
    expect(body.rows.filter(row => row.current).map(row => row.option.id)).toEqual(["claude-opus-5-5"]);
    expect(html.indexOf("data-current-model")).toBeLessThan(html.indexOf("data-simple-effort-band"));
    const bottom = region(html, "data-simple-effort-band");
    for (const step of ["Low", "Medium", "High", "X-High", "Max"]) expect(bottom).toContain(">" + step + "</button>");
    expect(bottom).toContain(">Thinking</span>");
    expect(bottom).toContain("Manage AI accounts");
    expect(html).not.toContain(">Quick</button>");
    expect(html).not.toContain("new chats too");
  });

  it("uses the compact shared menu and sends connection setup to AI settings", () => {
    expect(SIMPLE_POPOVER_WIDTH).toBe(324);
    fixture.instances = [claude(false)];
    const forBot = bot();
    const opened = open(forBot);
    const content = opened.nodes.find(node => node.props["data-model-picker-content"] !== undefined)!;
    expect(String(content.props.className)).toContain("menu-surface");
    expect(String(content.props.className)).not.toMatch(/\bborder\b|shadow-2xl|rounded-2xl/);
    expect(menu(opened.html)).toContain("width:324px");
    pane(opened)!.props.onSetUp(instance("claude"), false);
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "toggleAppSettings", open: true, section: "engines" });
    expect(render(forBot).nodes.some(node => node.type === EngineSetup)).toBe(false);
  });

  it("lists API and local model connections while excluding executable CLI applications", () => {
    fixture.instances = [codex, grok, cursor, openaiKey, claudeKey, local, claude()];
    const opened = open(bot());
    expect(list(opened).groups.map(entry => entry.instance.instanceId)).toEqual(["claude", "openai", "claudeApi", "pi"]);
    for (const id of ["codex", "grok", "cursor"]) expect(group(opened, id)).toBeUndefined();
    const html = menu(opened.html);
    expect(html).not.toContain("data-simple-set-up");
    expect(html).not.toContain("data-simple-key");
    expect(labels(opened, "openai")).toEqual(["GPT-5.6"]);
    expect(labels(opened, "pi")).toEqual(["Llama 4", "Gemma 4", "Qwen 3", "Mistral Small", "Phi 4", "DeepSeek R2", "Granite 4"]);
  });

  it("has no More row: the full picker opens only from a provider that needs setting up", () => {
    fixture.instances = [claude(), codex, grok, cursor, openaiKey, local];
    const opened = open(bot());
    const html = menu(opened.html);
    expect(html).not.toContain("data-simple-model-more");
    expect(html).not.toMatch(/>More( options)?</);
    expect(html).not.toContain("data-simple-set-up");
    expect(pane(opened)!.props).not.toHaveProperty("onMore");
  });

  it("names a model in short under its provider, and in full on the chip, in the tooltip and to a screen reader", () => {
    const named: Option[] = [{ id: "sonnet-5", label: "Claude Sonnet 5" }, { id: "opus-5-5", label: "Claude Opus 5.5" }];
    fixture.instances = [{ ...claude(true, named), models: { default: "sonnet-5", options: named } }];
    const forBot = bot(undefined, "claude", "sonnet-5");
    const opened = open(forBot);
    expect(labels(opened)).toEqual(["Sonnet 5", "Opus 5.5"]);
    const html = menu(opened.html);
    expect(html).toContain('aria-label="Claude Opus 5.5 · Claude · Supports images"');
    expect(html).toContain(">Opus 5.5</span>");
    expect(html).toContain(">Sonnet 5</span>");
    const chip = render(forBot).nodes.find((node) => node.props["data-tour"] === "model")!;
    expect(String(chip.props.title)).toContain("Claude · Claude Sonnet 5");
    expect(renderToStaticMarkup(chip)).toContain(">Claude Sonnet 5</span>");
  });

  it("names models without a second line or a ranking claim, in the row and its tooltip", () => {
    const html = menu(open(bot()).html);
    expect(html).not.toContain("Fast and smart. Good for most work.");
    expect(html).toMatch(/title="Sonnet 5\.5( · [^"]+)?"/);
  });

  it("shows every catalog model and searches long lists without another expansion layer", () => {
    fixture.instances = [claude(true, many(15))];
    const forBot = bot(undefined, "claude", "model-1");
    const opened = open(forBot);
    expect(labels(opened)).toEqual(many(15).map(option => option.label));
    expect(group(opened, "claude")!.body).toMatchObject({ toggle: null, total: 15 });
    expect(list(opened).search).toBe(true);
    const html = menu(opened.html);
    expect(html).not.toContain("data-simple-show-all");
    expect(html).not.toContain("Show suggested only");
    expect(html).toContain("overflow-y-auto");
    expect(html.indexOf("data-simple-model-search")).toBeLessThan(html.indexOf("data-current-model"));
    expect(html).toContain('aria-label="Search models"');
    pane(opened)!.props.onQuery("model 1");
    const searched = render(forBot);
    expect(list(searched).current).toBeNull();
    expect(labels(searched)).toEqual(["Model 1", "Model 10", "Model 11", "Model 12", "Model 13", "Model 14", "Model 15"]);
    expect(menu(searched.html)).toContain("7 results");
    pane(searched)!.props.onQuery("zzz");
    const none = render(forBot);
    expect(list(none).groups).toEqual([]);
    expect(menu(none.html)).toContain("Nothing matches “zzz”");
  });

  it("keeps short catalogs fully visible without a fold or search control", () => {
    fixture.instances = [claude(true, many(8))];
    const opened = open(bot(undefined, "claude", "model-1"));
    expect(labels(opened)).toHaveLength(8);
    expect(group(opened, "claude")!.body).toMatchObject({ toggle: null, total: 8 });
    expect(menu(opened.html)).not.toContain("data-simple-show-all");
    expect(list(opened).search).toBe(false);
    expect(menu(opened.html)).not.toContain("data-simple-model-search");
  });

  it("lists a local engine's models the same way, loaded ones first, and picks one", () => {
    fixture.instances = [claude(), local];
    const forBot = bot();
    const opened = open(forBot);
    expect(labels(opened, "pi")).toEqual(["Llama 4", "Gemma 4", "Qwen 3", "Mistral Small", "Phi 4", "DeepSeek R2", "Granite 4"]);
    expect(labels(render(forBot), "pi")).toEqual(["Llama 4", "Gemma 4", "Qwen 3", "Mistral Small", "Phi 4", "DeepSeek R2", "Granite 4"]);
    pane(render(forBot))!.props.onPick(local, "granite");
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({
      type: "setModel", selection: expect.objectContaining({ instanceId: "pi", model: "granite" }),
    }));
  });

  it("keeps a provider's local models after its own, under a quiet Local models label", () => {
    const own = many(6);
    const localModels: Option[] = [{ id: "ollama::qwen3", label: "qwen3 (Ollama)", custom: true }, { id: "ollama::llama4", label: "llama4 (Ollama)", custom: true, loaded: true }];
    fixture.instances = [claude(true, [...own, ...localModels])];
    const forBot = bot(undefined, "claude", "model-1");
    const all = open(forBot);
    expect(labels(all)).toEqual(["Model 1", "Model 2", "Model 3", "Model 4", "Model 5", "Model 6", "llama4 (Ollama)", "qwen3 (Ollama)"]);
    expect(group(all, "claude")!.body).toMatchObject({ localFrom: 6 });
    const html = region(menu(all.html), 'data-simple-provider="claude"', "data-simple-effort-band");
    expect(html.indexOf(">Local models</div>")).toBeGreaterThan(html.indexOf(">Model 6</span>"));
    expect(html.indexOf(">Local models</div>")).toBeLessThan(html.indexOf(">llama4 (Ollama)</span>"));
  });

  it("keeps a local model available while remote credentials require attention", () => {
    fixture.instances = [claude(false, [...claudeModels, { id: "ollama::qwen3", label: "qwen3 (Ollama)", custom: true }])];
    const opened = open(bot(undefined, "claude", "ollama::qwen3"));
    expect(list(opened).current).toBeNull();
    expect(group(opened, "claude")!.body).toMatchObject({ kind: "models", signInForOwn: false });
    expect(labels(opened)).toEqual(["qwen3 (Ollama)"]);
    const html = menu(opened.html);
    expect(html).not.toContain(">Opus 5.5<");
    expect(html).not.toContain("data-simple-sign-in");
    pane(opened)!.props.onManage!();
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "toggleAppSettings", open: true, section: "engines" });
    expect(render(bot()).nodes.some(node => node.type === EngineSetup)).toBe(false);
  });

  it("offers no sign-in row on a signed-in engine", () => {
    expect(menu(open(bot()).html)).not.toContain("data-simple-sign-in");
  });

  it("offers every level the engine reports in the provider's own names, presses the chosen one, and goes back to Default", () => {
    const opened = open(bot("xhigh"));
    expect(thinking(opened).levels).toEqual(["low", "medium", "high", "xhigh", "max"]);
    const bottom = region(menu(opened.html), "data-simple-effort-band");
    expect(bottom).toMatch(/aria-pressed="true"[^>]*>X-High<\/button>/);
    expect(bottom).toContain('role="group" aria-labelledby=');
    expect(bottom).toMatch(/data-simple-effort="true"[^>]*class="[^"]*rounded-full bg-ink\/\[0.05\] p-\[3px\]/);
    expect(bottom).toContain('title="High thinking. Higher is slower but more careful."');
    expect(bottom).toMatch(/data-effort-auto="true" aria-pressed="false"[^>]*title="The model decides how hard to think."[^>]*>Auto<\/button>/);
    thinking(opened).onReset();
    expect(fixture.dispatch).toHaveBeenLastCalledWith({
      type: "setModel", botId: "scout", threadId: "thread-scout", updateBotDefault: true,
      selection: { instanceId: "claude", model: "claude-opus-5-5" },
    });
    fixture.values = [];
    const atDefault = region(menu(open(bot()).html), "data-simple-effort-band");
    expect(atDefault.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(atDefault).toMatch(/data-effort-auto="true" aria-pressed="true"[^>]*>Auto<\/button>/);
    expect(atDefault).toContain('data-simple-effort-auto="true" class="px-2 pb-1 text-[12px] leading-4 text-ink-tertiary">Recommended. Effort is picked per message.</p>');
  });

  it("offers ultra and its tooltip hint only on models whose effortLevels include ultra", () => {
    const codexEngine: InstanceInfo = {
      ...fixture.instances[0]!,
      instanceId: "codex",
      driverKind: "pi-agent",
      displayName: "Codex",
      capabilities: { effortLevels: ["low", "medium", "high", "xhigh", "max", "ultra"] },
      models: {
        default: "gpt-5.4",
        options: [
          { id: "gpt-5.4", label: "GPT-5.4", effortLevels: ["low", "medium", "high", "xhigh", "max", "ultra"] },
          { id: "gpt-5.3", label: "GPT-5.3", effortLevels: ["low", "medium", "high", "xhigh", "max"] },
        ],
      },
    };
    fixture.instances = [codexEngine];
    const withUltra = open(bot("ultra", "codex", "gpt-5.4"));
    expect(thinking(withUltra).levels).toEqual(["low", "medium", "high", "xhigh", "max", "ultra"]);
    const ultraBand = region(menu(withUltra.html), "data-simple-effort-band");
    expect(ultraBand).toMatch(/aria-pressed="true"[^>]*>Ultra<\/button>/);
    expect(ultraBand).toContain(">Maximum thinking with automatic task delegation. Slowest, for the toughest jobs.</p>");
    fixture.values = [];
    const withoutUltra = open(bot("high", "codex", "gpt-5.3"));
    expect(thinking(withoutUltra).levels).toEqual(["low", "medium", "high", "xhigh", "max"]);
  });

  it("names the model on the Simple chip, quiet until hovered; thinking and route stay in its tooltip and the menu", () => {
    const chip = render(bot("high")).nodes.find((node) => node.props["data-tour"] === "model")!;
    const markup = renderToStaticMarkup(chip);
    expect(markup).not.toContain("data-model-effort");
    expect(markup.replace(/title="[^"]*"/, "")).not.toContain("High");
    expect(String(chip.props.title)).toContain("High thinking");
    expect(String(chip.props.title)).not.toContain("effort");
    expect(buttonClass(chip)).toContain("h-9");
    expect(buttonClass(chip)).toContain("rounded-full");
    expect(buttonClass(chip)).not.toMatch(/\bborder\b|bg-control/);
    expect(markup).not.toContain("@max-4xl/chathead");
    expect(markup).toContain('<span data-model-pill-words="" class="min-w-0 truncate max-w-[160px]">Opus 5.5</span>');
    expect(markup).toContain("data-model-pill");
    const contained = render(bot("high"), { contained: true }).nodes.find((node) => node.props["data-tour"] === "model")!;
    expect(String(contained.props.title)).toContain("High thinking");
  });

  it("puts the header chip on an opaque surface, so scrolled transcript text cannot read through it", () => {
    const classes = () => buttonClass(render(bot()).nodes.find((node) => node.props["data-tour"] === "model")!);
    expect(classes().split(" ")).toEqual(expect.arrayContaining(["bg-composer", "ring-[0.5px]", "shadow-(--shadow-float)"]));
    expect(classes()).not.toMatch(/hover:bg-ink|aria-expanded:bg-ink/);
    fixture.ownerOrAdmin = false;
    expect(classes().split(" ")).toEqual(expect.arrayContaining(["bg-composer", "shadow-(--shadow-float)"]));
    expect(classes()).not.toMatch(/hover:bg-ink|aria-expanded:bg-ink/);
  });

  it("leaves a contained picker on its settings row unchanged, with no floating surface", () => {
    const chip = render(bot(), { contained: true }).nodes.find((node) => node.props["data-tour"] === "model")!;
    expect(String(chip.props.className)).not.toContain("bg-composer");
    expect(String(chip.props.className)).not.toContain("shadow-(--shadow-float)");
  });

  it("lets the contained trigger shrink inside the bot panel's Model row, and the loose one keep its size", () => {
    const contained = render(bot(), { contained: true }).nodes.find((node) => node.props["data-tour"] === "model")!;
    expect(buttonClass(contained)).toContain("min-w-0 max-w-[72%]");
    expect(buttonClass(contained)).not.toMatch(/\bshrink-0\b/);
    const loose = render(bot()).nodes.find((node) => node.props["data-tour"] === "model")!;
    expect(buttonClass(loose)).toContain("shrink-0");
    expect(buttonClass(loose)).not.toContain("max-w-[72%]");
  });

  it("puts the provider before a model the catalog names in one bare word, on the chip and the current row", () => {
    fixture.instances = [claude(), { ...cursor, driverKind: "pi-agent", access: "api" }];
    const forBot = bot(undefined, "cursor", "auto");
    const chip = render(forBot).nodes.find((node) => node.props["data-tour"] === "model")!;
    expect(renderToStaticMarkup(chip)).toContain(">Cursor Auto</span>");
    expect(String(chip.props.title)).toContain("Cursor · Auto");
    const opened = open(forBot);
    expect(list(opened).current).toBeNull();
    expect(labels(opened, "cursor")).toEqual(["Auto"]);
    expect(menu(opened.html)).toContain('aria-label="Auto · Cursor · Supports images"');
  });

  it("marks the chip when its engine cannot run, and says why in its tooltip", () => {
    fixture.instances = [claude(false)];
    const chip = render(bot()).nodes.find((node) => node.props["data-tour"] === "model")!;
    expect(renderToStaticMarkup(chip)).toContain("data-model-attention");
    expect(String(chip.props.title).split("\n")).toContain("Sign-in required");
    fixture.instances = [claude()];
    expect(renderToStaticMarkup(render(bot()).nodes.find((node) => node.props["data-tour"] === "model")!)).not.toContain("data-model-attention");
  });

  it("makes every pick the bot's default too, so new threads start on it, with no checkbox", () => {
    const opened = open(bot());
    expect(opened.html).not.toContain('type="checkbox"');
    pane(opened)!.props.onPick(instance("claude"), "claude-sonnet-5-5");
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({
      type: "setModel", botId: "scout", threadId: "thread-scout", updateBotDefault: true,
      selection: expect.objectContaining({ instanceId: "claude", model: "claude-sonnet-5-5" }),
    }));
  });

  it.each([[true, false], [true, null], [false, false], [false, null]] as const)(
    "keeps a guest's model and effort changes thread-only (Cloud: %s, owner status: %s)", (cloudHome, ownerOrAdmin) => {
    fixture.cloudHome = cloudHome;
    fixture.ownerOrAdmin = ownerOrAdmin;
    const opened = open(bot());
    pane(opened)!.props.onPick(instance("claude"), "claude-sonnet-5-5");
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({
      type: "setModel", threadId: "thread-scout", updateBotDefault: false,
      selection: expect.objectContaining({ model: "claude-sonnet-5-5" }),
    }));
    thinking(opened).onPick("high");
    expect(fixture.dispatch).toHaveBeenLastCalledWith({
      type: "setModel", botId: "scout", threadId: "thread-scout",
      selection: { instanceId: "claude", model: "claude-opus-5-5", effort: "high" },
    });
  });

  it("still updates defaults for the Cloud owner", () => {
    fixture.cloudHome = true;
    const opened = open(bot());
    pane(opened)!.props.onPick(instance("claude"), "claude-sonnet-5-5");
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ updateBotDefault: true }));
    thinking(opened).onPick("high");
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ updateBotDefault: true }));
  });

  it("rechecks authority when an owner becomes a guest with the model list open", () => {
    fixture.cloudHome = true;
    const forBot = bot();
    open(forBot);
    fixture.ownerOrAdmin = false;
    pane(render(forBot))!.props.onPick(instance("claude"), "claude-sonnet-5-5");
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ updateBotDefault: false }));
  });

  it.each([false, null, true])("uses the Cloud owner's actual authority for named-variant defaults (%s)", (ownerOrAdmin) => {
    fixture.cloudHome = true;
    fixture.ownerOrAdmin = ownerOrAdmin;
    const variants = [{ id: "default", label: "Default" }, { id: "high", label: "High" }];
    fixture.instances = [{ ...claude(true, [{ id: "claude-opus-5-5", label: "Opus 5.5", variants }]), capabilities: { modelVariants: true } }];
    const row = (pane(open(bot()))!.props.thinking as { variants: ReactElement<ComponentProps<typeof ModelVariantRow>> }).variants;
    const select = nodes(ModelVariantRow(row.props)).find((node) => node.type === Select)!;
    (select.props.onChange as (event: unknown) => void)({ target: { value: "1" } });
    expect(fixture.dispatch).toHaveBeenLastCalledWith({
      type: "setModel", botId: "scout", threadId: "thread-scout",
      ...(ownerOrAdmin === true ? { updateBotDefault: true } : {}),
      selection: { instanceId: "claude", model: "claude-opus-5-5", variant: "high" },
    });
  });

  it("keeps thread-only selection when authority has not loaded", () => {
    fixture.ownerOrAdmin = null;
    const opened = open(bot());
    expect(pane(opened)).toBeDefined();
    expect(opened.html).not.toContain("Thread + bot default");
    pane(opened)!.props.onPick(instance("claude"), "claude-sonnet-5-5");
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ type: "setModel", updateBotDefault: false }));
  });

  it.each([false, null])("offers no bot-default scope to a guest or pending authority (%s)", (ownerOrAdmin) => {
    const forBot = bot();
    open(forBot);
    fixture.ownerOrAdmin = ownerOrAdmin;
    const asGuest = render(forBot);
    expect(asGuest.html).not.toContain("Thread + bot default");
    thinking(asGuest).onPick("high");
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.not.objectContaining({ updateBotDefault: true }));
    pane(asGuest)!.props.onPick(instance("claude"), "claude-sonnet-5-5");
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ type: "setModel", updateBotDefault: false }));
  });

  it("opens the same floating menu from bot settings' Default model, without a second Thinking control, and edits the bot's default", () => {
    const opened = open(bot(), { contained: true });
    const simple = pane(opened)!;
    expect(opened.html).toContain("Default model");
    expect(simple.props.thinking).toBeNull();
    expect(menu(opened.html)).not.toContain('data-simple-effort="true"');
    const content = opened.nodes.find((node) => node.props["data-model-picker-content"] !== undefined)!;
    expect(String(content.props.className)).toContain("menu-surface");
    expect(String(content.props.className)).not.toContain("relative");
    simple.props.onPick(instance("claude"), "claude-haiku-4-5-20251001");
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({
      type: "setModel", botId: "scout", threadId: "thread-scout", updateBotDefault: true,
      selection: expect.objectContaining({ model: "claude-haiku-4-5-20251001" }),
    }));
  });

  it("lets a contained Antigravity picker return a named variant to the session setting", () => {
    const variants = [{ id: "low", label: "Low" }, { id: "high", label: "High" }];
    fixture.instances = [{ ...engine("antigravity", "pi-agent", "Google Gemini", "api", [
      { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", variants },
    ]), capabilities: { modelVariants: true } }];
    const forBot = { ...bot(undefined, "antigravity", "gemini-3.8-flash"), modelSelection: {
      instanceId: "antigravity", model: "gemini-3.8-flash", variant: "high",
    } };
    const opened = open(forBot, { contained: true });
    const simple = pane(opened)!;
    expect(opened.html).toContain("Use session setting");
    expect((simple.props as { onResetVariant?: () => void }).onResetVariant).toBeTypeOf("function");
    (simple.props as { onResetVariant: () => void }).onResetVariant();
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({
      type: "setModel", selection: { instanceId: "antigravity", model: "gemini-3.8-flash" },
    }));
  });

  it.each([true, false] as const)("lets the bot panel's picker return its conversation's variant to the session setting, in that conversation only (owner: %s)", (ownerOrAdmin) => {
    fixture.ownerOrAdmin = ownerOrAdmin;
    const variants = [{ id: "low", label: "Low" }, { id: "high", label: "High" }];
    fixture.instances = [{ ...engine("antigravity", "pi-agent", "Google Gemini", "api", [
      { id: "gemini-4-neon", label: "Gemini 4 Neon", variants },
    ]), capabilities: { modelVariants: true } }];
    const neon = { instanceId: "antigravity", model: "gemini-4-neon" };
    const simple = pane(open({ ...bot(), modelSelection: { ...neon, variant: "low" } }, { contained: true, thread: true }))!;
    (simple.props as { onResetVariant: () => void }).onResetVariant();
    expect(fixture.dispatch).toHaveBeenLastCalledWith({
      type: "setModel", botId: "scout", threadId: "thread-scout", updateBotDefault: false, selection: neon,
    });
  });

  it("shows the configured named reasoning level on the closed picker", () => {
    const variants = [{ id: "low", label: "Low" }, { id: "medium", label: "Medium" }];
    fixture.instances = [{ ...engine("antigravity", "pi-agent", "Google Gemini", "api", [
      { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", variants },
    ]), capabilities: { modelVariants: true } }];
    const forBot = { ...bot(undefined, "antigravity", "gemini-3.8-flash"), modelSelection: {
      instanceId: "antigravity", model: "gemini-3.8-flash", variant: "medium",
    } };
    const visible = render(forBot, { contained: true }).html.replace(/<[^>]*>/g, "");
    expect(visible).toContain("Gemini 3.8 Flash");
    expect(visible).toContain("Medium");
  });

  it("dispatches a picked Antigravity thinking level from its menu row (#4160)", () => {
    const variants = [{ id: "low", label: "Low" }, { id: "medium", label: "Medium" }];
    fixture.instances = [{ ...engine("antigravity", "pi-agent", "Google Gemini", "api", [
      { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", variants },
    ]), capabilities: { modelVariants: true } }];
    pane(open(bot(undefined, "antigravity", "gemini-3.8-flash"), { contained: true }))!.props.onPick(instance("antigravity"), "gemini-3.8-flash", "medium");
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({
      type: "setModel", selection: expect.objectContaining({ instanceId: "antigravity", model: "gemini-3.8-flash", variant: "medium" }),
    }));
  });

  it.each([[true, true], [false, false], [null, false]] as const)(
    "lets the bot panel's picker, given the open thread, set the default only for the Cloud owner (owner: %s)",
    (ownerOrAdmin, updatesDefault) => {
      fixture.cloudHome = true;
      fixture.ownerOrAdmin = ownerOrAdmin;
      const simple = pane(open(bot(), { contained: true, thread: true }))!;
      expect(simple.props.thinking).toBeNull();
      simple.props.onPick(instance("claude"), "claude-haiku-4-5-20251001");
      expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({
        type: "setModel", botId: "scout", threadId: "thread-scout", updateBotDefault: updatesDefault,
      }));
    },
  );

  it("writes the picked effort level", () => {
    thinking(open(bot())).onPick("high");
    expect(fixture.dispatch).toHaveBeenLastCalledWith({
      type: "setModel", botId: "scout", threadId: "thread-scout", updateBotDefault: true,
      selection: { instanceId: "claude", model: "claude-opus-5-5", effort: "high" },
    });
  });

  it("sends a connection with missing credentials to AI settings", () => {
    fixture.instances = [claude(false)];
    const forBot = bot();
    const opened = open(forBot);
    expect(list(opened).current).toMatchObject({ label: "Opus 5.5", meta: "Sign-in required", warning: true });
    expect(group(opened, "claude")!.body).toEqual({ kind: "signIn" });
    const html = menu(opened.html);
    expect(html).toContain('title="Claude needs to be set up before you can use it."');
    expect(html).toContain(">Sign in</span>");
    expect(html).not.toContain(">Sonnet 5.5<");

    pane(opened)!.props.onSetUp(instance("claude"), false);
    const full = render(forBot);
    expect(pane(full)).toBeUndefined();
    expect(full.nodes.some(node => node.type === ModelEngineRail)).toBe(false);
    expect(full.nodes.some(node => node.props["data-model-back"] !== undefined)).toBe(false);
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "toggleAppSettings", open: true, section: "engines" });
  });

  it("keeps a retired CLI unavailable without an installer in the model list", () => {
    const missing: InstanceInfo = { ...cursor, snapshot: { state: "unavailable", reason: "`cursor-agent` isn't installed" } };
    fixture.instances = [claude(), missing];
    const forBot = bot(undefined, "cursor", "auto");
    const opened = open(forBot);
    expect(list(opened).current).toMatchObject({ meta: "Unavailable", warning: true });
    expect(list(opened).groups.map(entry => entry.instance.instanceId)).toEqual(["claude"]);
    const html = region(menu(opened.html), 'data-simple-provider="cursor"', 'data-simple-provider="claude"');
    expect(html).not.toContain("data-simple-set-up");
    pane(opened)!.props.onManage!();
    const full = render(forBot);
    expect(full.nodes.some(node => node.type === EngineSetup)).toBe(false);
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "toggleAppSettings", open: true, section: "engines" });
  });

  it("opens AI settings for an unavailable connection and closes a checked available model without a write", () => {
    const missing: InstanceInfo = { ...cursor, driverKind: "pi-agent", access: "api", snapshot: { state: "unavailable", reason: "Connection is unavailable" } };
    fixture.instances = [claude(), missing];
    const forBot = bot(undefined, "cursor", "auto");
    const currentRow = (rendered: Rendered) =>
      nodes(SimpleModelMenu(pane(rendered)!.props)).find((node) => node.props["data-current-model"] !== undefined)!;
    click(currentRow(open(forBot)));
    const full = render(forBot);
    expect(pane(full)).toBeUndefined();
    expect(full.nodes.some(node => node.type === EngineSetup)).toBe(false);
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "toggleAppSettings", open: true, section: "engines" });

    fixture.values = [];
    fixture.instances = [claude()];
    vi.mocked(fixture.dispatch).mockClear();
    pane(open(bot()))!.props.onPick(instance("claude"), "claude-opus-5-5");
    expect(fixture.dispatch).not.toHaveBeenCalled();
    expect(render(bot()).html).not.toContain("data-model-picker-content");
  });

  it.each([[true, true], [false, false], [null, false]] as const)(
    "keeps selection authority after returning from model settings (owner: %s)", (ownerOrAdmin, updatesDefault) => {
      fixture.ownerOrAdmin = ownerOrAdmin;
      const connected: InstanceInfo = { ...cursor, driverKind: "pi-agent", access: "api" };
      const missing: InstanceInfo = { ...connected, snapshot: { state: "unavailable", reason: "Connection is unavailable" } };
      fixture.instances = [claude(), missing];
      const forBot = bot();
      pane(open(forBot))!.props.onSetUp(missing, false);
      fixture.instances = [claude(), connected];
      const reopened = open(forBot);
      expect(menu(reopened.html)).not.toContain("Thread + bot default");
      pane(reopened)!.props.onPick(connected, "auto");
      expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({
        type: "setModel", threadId: "thread-scout", updateBotDefault: updatesDefault,
        selection: expect.objectContaining({ instanceId: "cursor", model: "auto" }),
      }));
    },
  );

  it("reopens the current list after visiting model settings", () => {
    fixture.instances = [claude(false)];
    const forBot = bot();
    pane(open(forBot))!.props.onSetUp(instance("claude"), false);
    expect(pane(open(forBot))).toBeDefined();
  });

  it("says so when there is no provider at all, and still names the bot's model", () => {
    fixture.instances = [];
    const opened = open(bot());
    expect(list(opened).current).toMatchObject({ label: "claude-opus-5-5", meta: "Unavailable", warning: true });
    expect(menu(opened.html)).toContain("No models to show here yet.");
    expect(menu(opened.html)).toContain("Manage AI accounts");
  });

  it("refreshes the selected connection's empty catalog", async () => {
    const connection = engine("empty-api", "pi-agent", "Empty API", "api", []);
    fixture.instances = [claude(), connection];
    const opened = open(bot(undefined, "empty-api", ""));
    const html = region(menu(opened.html), 'data-simple-provider="empty-api"', "data-simple-effort-band");
    expect(html).toContain("No models to show here yet.");
    expect(html).toContain(">Check again</span>");
    pane(opened)!.props.onCheckAgain(connection);
    await vi.waitFor(() => expect(fixture.refreshModels).toHaveBeenCalledWith("empty-api"));
    expect(fixture.refreshInstances).toHaveBeenCalled();
  });

  it("serializes catalog refreshes while the selected connection changes", async () => {
    let arrive!: () => void;
    fixture.refreshModels = vi.fn(() => new Promise<void>(resolve => { arrive = resolve; }));
    const connection = engine("empty-api", "pi-agent", "Empty API", "api", []);
    const work = { ...connection, instanceId: "work-api", displayName: "Work API" };
    fixture.instances = [connection, work];
    const forBot = bot(undefined, "empty-api", "");
    const opened = open(forBot);
    pane(opened)!.props.onCheckAgain(connection);
    await vi.waitFor(() => expect(fixture.refreshModels).toHaveBeenCalledWith("empty-api"));
    const reading = render(forBot);
    expect(list(reading).busy).toBe(true);
    expect(menu(reading.html)).toContain("Loading Empty API models…");
    expect(menu(reading.html)).toContain('role="status"');
    const switched = { ...forBot, modelSelection: { instanceId: "work-api", model: "" } };
    const waiting = render(switched);
    expect(menu(waiting.html)).toMatch(/data-simple-refresh="true"[^>]* disabled=""/);
    pane(waiting)!.props.onCheckAgain(work);
    expect(fixture.refreshModels).toHaveBeenCalledTimes(1);
    arrive();
    await vi.waitFor(() => expect(list(render(switched)).busy).toBe(false));
    expect(menu(render(switched).html)).not.toMatch(/data-simple-refresh="true"[^>]* disabled=""/);
  });

  it("lists each ready Claude account as its own provider, and a signed-out one as one to sign in", () => {
    const work: InstanceInfo = { ...claude(true, [{ id: "claude-sonnet-5-5", label: "Sonnet 5.5" }, { id: "claude-fable", label: "Fable 5" }]), instanceId: "claude-work", displayName: "Work" };
    const home: InstanceInfo = { ...claude(false), instanceId: "claude-home", displayName: "Home" };
    fixture.instances = [claude(), work, home];
    const forBot = bot();
    const opened = open(forBot);
    expect(list(opened).groups.map(entry => [entry.instance.instanceId, entry.body.kind]))
      .toEqual([["claude", "models"], ["claude-work", "models"], ["claude-home", "signIn"]]);
    expect(list(opened).current).toBeNull();
    expect(menu(opened.html)).toContain('data-simple-route="true"');
    pane(opened)!.props.onPick(work, "claude-sonnet-5-5");
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({
      type: "setModel", selection: expect.objectContaining({ instanceId: "claude-work", model: "claude-sonnet-5-5" }),
    }));
    fixture.values = [];
    pane(open(forBot))!.props.onSetUp(home, false);
    const full = render(forBot);
    expect(full.nodes.some(node => node.type === EngineSetup)).toBe(false);
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "toggleAppSettings", open: true, section: "engines" });
  });

  it("keeps Codex and plan CLI instances out of the chat model catalog", () => {
    const plan: InstanceInfo = {
      ...engine("chatgpt", "codex", "ChatGPT plan", "subscription", [{ id: "gpt-5.6-plan", label: "GPT-5.6 (plan)" }]),
      snapshot: { state: "available", version: "1.0.0", authenticated: true, chatgptPlan: true },
    };
    fixture.instances = [claude(), codex, plan];
    const opened = open(bot());
    expect(list(opened).groups.map(entry => entry.instance.instanceId)).toEqual(["claude"]);
    expect(labels(opened, "chatgpt")).toEqual([]);
    expect(group(opened, "codex")).toBeUndefined();
    expect(fixture.dispatch).not.toHaveBeenCalled();
  });

  it("says who manages a provider its organisation blocks, with nothing to pick or set up", () => {
    const blocked: InstanceInfo = { ...openaiKey, policy: { organizationName: "Acme", reason: "Acme allows only company models." } };
    fixture.instances = [claude(), blocked];
    const opened = open(bot());
    expect(group(opened, "openai")!.body).toEqual({ kind: "policy", organization: "Acme" });
    const html = region(menu(opened.html), 'data-simple-provider="openai"', "data-simple-effort-band");
    expect(html).toContain("Managed by Acme");
    expect(html).toContain("Bots cannot use this model provider while this computer is connected to Acme.");
    expect(html).not.toContain("data-simple-set-up");
    expect(html).not.toContain("GPT-5.6");
    pane(opened)!.props.onPick(blocked, "gpt-5.6");
    expect(fixture.dispatch).not.toHaveBeenCalled();
  });

  it("tells same-named models apart by their route", () => {
    fixture.instances = [engine("pi", "pi-agent", "pi", "custom", [
      { id: "anthropic/claude-sonnet-4-5", label: "Claude Sonnet 4.5", custom: true, provider: "anthropic" },
      { id: "openai/gpt-5.6", label: "GPT-5.6", custom: true, provider: "openai" },
      { id: "openai/gpt-5.6-mini", label: "GPT-5.6 mini", custom: true, provider: "openai" },
      { id: "google/gemini-3", label: "Gemini 3", custom: true, provider: "google" },
      { id: "amazon-bedrock/claude-sonnet-4-5", label: "Claude Sonnet 4.5", custom: true, provider: "amazon-bedrock" },
    ])];
    const opened = open(bot(undefined, "pi", "openai/gpt-5.6"));
    const html = menu(opened.html);
    expect(html).toContain('aria-label="Claude Sonnet 4.5 · pi · anthropic · Supports images"');
    expect(html).toMatch(/data-simple-route="true"[^>]*>pi · anthropic</);
    expect(html).toMatch(/data-simple-route="true"[^>]*>pi · amazon-bedrock</);
    expect(html).not.toMatch(/data-simple-route="true"[^>]*>openai</);
  });

  it("shows each model's image input status and still allows text-only models to be selected", () => {
    const connection = engine("images", "pi-agent", "Image connection", "api", [
      { id: "vision", label: "Vision model", imageInput: "supported" },
      { id: "text", label: "Text model", imageInput: "unsupported" },
      { id: "new-model", label: "New model", imageInput: "unknown" },
    ]);
    fixture.instances = [connection];
    const opened = open(bot(undefined, connection.instanceId, "vision"));
    const html = menu(opened.html);
    expect(html).toContain('aria-label="Vision model · Image connection · Supports images"');
    expect(html).toContain('aria-label="Text model · Image connection · Text only"');
    expect(html).toContain('aria-label="New model · Image connection · Supports images"');
    expect((html.match(/data-model-image-input="true"/g) ?? [])).toHaveLength(3);
    pane(opened)!.props.onPick(connection, "text");
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ type: "setModel", selection: { instanceId: connection.instanceId, model: "text" } }));
  });

  it("renders a model's route on its own line in a row that may grow", () => {
    fixture.instances = [engine("pi", "pi-agent", "pi", "custom", [
      { id: "amazon-bedrock/claude-sonnet-4-5", label: "Claude Sonnet 4.5", custom: true, provider: "amazon-bedrock" },
      { id: "anthropic/claude-sonnet-4-5", label: "Claude Sonnet 4.5", custom: true, provider: "anthropic" },
    ])];
    const html = menu(open(bot(undefined, "pi", "amazon-bedrock/claude-sonnet-4-5")).html);
    const row = html.split("<button").find((part) => part.includes("data-simple-route") && part.includes("anthropic"));
    expect(row).toBeDefined();
    const lines = row!.slice(row!.indexOf("data-simple-model-text"));
    expect(lines).toMatch(/data-simple-model-text="true" class="[^"]*\bflex-col\b/);
    expect(lines).toMatch(/<span class="truncate">Claude Sonnet 4\.5<\/span>/);
    expect(lines).toMatch(/data-simple-route="true" class="[^"]*\btruncate\b[^"]*">pi · anthropic</);
    expect(row).toContain("min-h-[30px]");
    expect(row).not.toMatch(/\sh-\[30px\]/);
    expect(row).not.toContain("max-w-[45%]");
  });

  it("leaves local discovery in AI settings without probing a CLI or folding model catalogs", () => {
    const codexMany = engine("codex", "codex", "Codex", "subscription", many(8));
    fixture.instances = [claude(true, many(8)), codexMany, grok, local];
    const forBot = bot(undefined, "claude", "model-1");
    const opened = open(forBot);
    expect(fixture.refreshModels).not.toHaveBeenCalled();
    expect(menu(opened.html)).not.toContain("data-simple-show-all");
    expect(group(opened, "codex")).toBeUndefined();
    pane(opened)!.props.onManage!();
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "toggleAppSettings", open: true, section: "engines" });
    expect(fixture.refreshModels).not.toHaveBeenCalled();
  });

  it("opens AI accounts from the footer", () => {
    const manage = open(bot()).nodes.find((node) => node.type === SimpleModelMenu)!;
    (manage.props.onManage as () => void)();
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "toggleAppSettings", open: true, section: "engines" });
  });

  it("puts a quiet named-variants select beside Thinking in place of the effort steps", () => {
    const variants = [{ id: "default", label: "Default" }, { id: "high", label: "High" }];
    fixture.instances = [{ ...claude(true, [{ id: "claude-opus-5-5", label: "Opus 5.5", variants }]), capabilities: { modelVariants: true } }];
    const opened = open(bot());
    const row = (pane(opened)!.props.thinking as { variants: ReactElement<ComponentProps<typeof ModelVariantRow>> }).variants;
    expect(row.type).toBe(ModelVariantRow);
    expect(row.props).toMatchObject({ compact: true, quiet: true });
    const bottom = region(menu(opened.html), "data-simple-effort-band");
    expect(bottom).toContain('aria-label="Reasoning variant"');
    expect(bottom.indexOf(">Thinking</span>")).toBeGreaterThan(-1);
    expect(bottom.indexOf(">Thinking</span>")).toBeLessThan(bottom.indexOf("<select"));
    expect(bottom).toContain("bg-ink/[0.05]");
    expect(bottom).not.toContain("data-simple-effort=");
  });

  it("offers an OpenCode Copilot model's efforts from its catalog, and nothing for a model without them", () => {
    // The catalog OpenCode 2.1.4 gave for a Copilot GPT model with an effort list, and for one without.
    const variants = ["Low", "Medium", "High", "Xhigh", "Default"].map((label) => ({ id: label.toLowerCase(), label }));
    fixture.instances = [{
      ...engine("opencodeGo", "opencodeGo", "OpenCode", "api", [
        { id: "github-copilot/gpt-5.3-codex", label: "Github Copilot · GPT-5.3 Codex", variants },
        { id: "github-copilot/gemini-3.8-flash", label: "Github Copilot · Gemini 3.8 Flash" },
      ]),
      capabilities: { modelVariants: true },
    }];
    const band = (model: string) => region(menu(open(bot(undefined, "opencodeGo", model)).html), "data-simple-effort-band");
    const offered = band("github-copilot/gpt-5.3-codex");
    expect([...offered.matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map((match) => match[1]))
      .toEqual(["Use session setting", "Low", "Medium", "High", "Xhigh", "OpenCode default"]);
    fixture.values = [];
    const plain = band("github-copilot/gemini-3.8-flash");
    expect(plain).toContain("data-simple-effort-band");
    expect(plain).not.toContain("<select");
    expect(plain).not.toContain("data-simple-thinking");
  });

  it("keeps one model list without a second engine rail or scope tree", () => {
    const opened = open(bot());
    expect(pane(opened)).toBeDefined();
    expect(opened.nodes.some(node => node.type === ModelEngineRail)).toBe(false);
    expect(opened.html).not.toContain("data-model-back");
  });
});

describe("a thread's picker and its bot's model", () => {
  const opus = { instanceId: "claude", model: "claude-opus-5-5" };
  const haiku = { instanceId: "claude", model: "claude-haiku-4-5-20251001" };
  function scout(threadModel: typeof opus | null, others: Array<{ threadId: string; model: typeof opus | null }> = []) {
    const profile: Bot = { ...bot(), tasks: [
      { threadId: "thread-scout", title: "This one", createdAt: 1, modelSelection: threadModel ?? opus, followsBotModel: threadModel === null },
      ...others.map(({ threadId, model }) => ({ threadId, title: threadId, createdAt: 1, modelSelection: model ?? opus, followsBotModel: model === null })),
    ] };
    fixture.bots = [profile];
    return { ...profile, modelSelection: threadModel ?? opus };
  }

  it("offers the bot's model to a thread on its own in one row, and picking it is a thread-only pick of the bot's model", () => {
    const opened = open(scout(haiku));
    expect(list(opened).follow).toBe(true);
    const html = menu(opened.html);
    expect(html).toContain("Use Scout&#x27;s model");
    expect(html).toContain('title="Claude · Opus 5.5"');
    expect(html).toContain('data-follow-bot-model="true" aria-pressed="false"');
    expect(region(html, "data-follow-bot-model", 'role="separator"')).toContain(">Opus 5.5</span>");
    expect(labels(opened)).toEqual(["Opus 5.5", "Sonnet 5.5", "Haiku 4.5"]);
    expect(html).not.toContain("data-bot-model");
    pane(opened)!.props.onFollowBot();
    expect(fixture.dispatch).toHaveBeenLastCalledWith({
      type: "setModel", botId: "scout", threadId: "thread-scout", updateBotDefault: false, selection: opus,
    });
  });

  it("says on the current model that a thread follows its bot, with no follow row to click", () => {
    const opened = open(scout(null));
    expect(list(opened).follow).toBe(false);
    expect(list(opened).current).toBeNull();
    expect(menu(opened.html)).not.toContain("data-follow-bot-model");
    expect(render(scout(null)).nodes.find((node) => node.props["data-tour"] === "model")!.props.title).toContain("Uses Scout's model");
  });

  it("treats following an already-followed bot model as a no-op", () => {
    const opened = open(scout(null));
    expect(list(opened).follow).toBe(false);
    pane(opened)!.props.onFollowBot();
    expect(fixture.dispatch).not.toHaveBeenCalled();
  });

  it("offers nothing a server too old to say whether a thread follows its bot could not do", () => {
    fixture.bots = [];
    const opened = open(bot());
    expect(list(opened).follow).toBe(false);
    expect(menu(opened.html)).not.toContain("data-follow-bot-model");
    expect(labels(opened)).toEqual(["Opus 5.5", "Sonnet 5.5", "Haiku 4.5"]);
    expect(list(opened).current).toBeNull();
  });

  it("closes from the checked row without a write, so it never changes the bot's model or says threads keep their own", () => {
    const forBot = scout(null, [{ threadId: "kept", model: haiku }]);
    const simple = pane(open(forBot))!;
    simple.props.onPick(instance("claude"), "claude-opus-5-5");
    expect(fixture.dispatch).not.toHaveBeenCalled();
    const closed = render(forBot).html;
    expect(closed).not.toContain("data-model-picker-content");
    expect(closed).not.toContain("data-thread-models-notice");
  });

  it("once the menu closes after a pick changes the bot's model, says how many threads keep their own, until it opens again", () => {
    const forBot = scout(null, [{ threadId: "kept", model: haiku }, { threadId: "follows", model: null }]);
    const opened = open(forBot);
    pane(opened)!.props.onPick(instance("claude"), "claude-sonnet-5-5");
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ type: "setModel", updateBotDefault: true }));
    // Sonnet 5.5 has effort levels, so the menu stays open for them; the chip closes it.
    expect(render(forBot).html).not.toContain("data-thread-models-notice");
    const closed = open(forBot);
    expect(closed.html).toContain("data-thread-models-notice");
    expect(closed.html).toContain("menu-surface");
    expect(closed.html).toContain("1 thread uses its own model.");
    expect(closed.html).toContain("Switch it too");
    open(forBot);
    expect(render(forBot).html).not.toContain("data-thread-models-notice");
  });

  it("says nothing after a bot model change when every thread follows the bot", () => {
    const forBot = scout(null, [{ threadId: "follows", model: null }]);
    pane(open(forBot))!.props.onPick(instance("claude"), "claude-sonnet-5-5");
    expect(render(forBot).html).not.toContain("data-thread-models-notice");
  });
});

describe("every capability of the picker stays reachable", () => {
  const withLocal = claude(true, [...claudeModels, { id: "ollama::qwen3", label: "qwen3 (Ollama)", custom: true }]);
  const updated: InstanceInfo = { ...withLocal, snapshot: { ...withLocal.snapshot, update: { title: "Update Claude", message: "A newer CLI is out.", command: "claude update" } } };
  const missing: InstanceInfo = { ...cursor, snapshot: { state: "unavailable", reason: "`cursor-agent` isn't installed" } };
  const managed: InstanceInfo = { ...openaiKey, policy: { organizationName: "Acme", reason: "Company models only." } };
  const signedOutWork: InstanceInfo = { ...claude(false), instanceId: "claude-work", displayName: "Work" };
  const plan: InstanceInfo = { ...engine("chatgpt", "codex", "ChatGPT plan", "subscription", []), snapshot: { state: "available", version: "1.0.0", authenticated: true, chatgptPlan: true } };
  const rich = () => [updated, signedOutWork, missing, managed, plan, local];
  function followed(): Bot {
    const profile: Bot = { ...bot("high"), tasks: [{ threadId: "thread-scout", title: "This one", createdAt: 1,
      modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" }, followsBotModel: false }] };
    fixture.bots = [profile];
    return { ...profile, modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5", effort: "high" } };
  }
  const missingFrom = (checks: Record<string, boolean>) => Object.entries(checks).filter(([, reached]) => !reached).map(([name]) => name);

  it("keeps current capabilities reachable from one model list and AI settings", () => {
    fixture.instances = rich();
    const forBot = followed();
    const chip = render(forBot).nodes.find(node => node.props["data-tour"] === "model")!;
    const opened = open(forBot), html = menu(opened.html), simple = list(opened);
    const current = group(opened, "claude")!.body;
    const checks = {
      "accessible trigger and scope": chip.props["aria-haspopup"] === "dialog" && String(chip.props.title).includes("High thinking") && String(chip.props.title).includes("This thread's own model"),
      "checked catalog row": current.kind === "models" && current.rows.some(row => row.current && row.option.id === "claude-sonnet-5-5"),
      "follow bot model": simple.follow && html.includes("Use Scout&#x27;s model"),
      "all API and local models": labels(opened, "claude").length === 4 && labels(opened, "pi").length === 7,
      "local models retain their grouping": html.includes(">Local models</div>") && labels(opened, "claude").includes("qwen3 (Ollama)"),
      "no fold layer": !html.includes("data-simple-show-all"),
      "credentials can be corrected": group(opened, "claude-work")?.body.kind === "signIn",
      "organization policy": group(opened, "openai")?.body.kind === "policy" && html.includes("Managed by Acme"),
      "reasoning choices": html.includes(">X-High</button>") && html.includes(">Auto</button>"),
      "one configuration entry": html.includes("data-simple-manage"),
      "CLI applications excluded": group(opened, "cursor") === undefined && group(opened, "chatgpt") === undefined,
    };
    expect(missingFrom(checks)).toEqual([]);
    pane(opened)!.props.onSetUp(signedOutWork, false);
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "toggleAppSettings", open: true, section: "engines" });
    const settings = render(forBot);
    expect(settings.nodes.some(node => node.type === EngineSetup || node.type === ModelEngineRail)).toBe(false);
    expect(settings.html).not.toContain("data-model-back");
    fixture.values = [];
    const retired = open({ ...forBot, modelSelection: { instanceId: "cursor", model: "auto" } });
    expect(group(retired, "cursor")).toBeUndefined();
    expect(list(retired).current).toMatchObject({ meta: "Unavailable", warning: true });
  });

  it.each([false, true])("keeps model settings on the remote host with owner authority=%s", ownerOrAdmin => {
    fixture.ownerOrAdmin = ownerOrAdmin;
    fixture.instances = rich();
    const forBot = followed();
    window.ogb = { remoteClient: { active: true } } as NonNullable<Window["ogb"]>;
    try {
      const html = menu(open(forBot).html);
      expect(html).toContain("Sonnet 5.5");
      for (const hostOnly of ["data-simple-manage", "Model providers and accounts", "data-model-add-api-keys"]) {
        expect(html, hostOnly).not.toContain(hostOnly);
      }
      const band = region(html, "data-simple-effort-band");
      expect(band).toContain(">X-High</button>");
      expect(band.lastIndexOf('role="separator"')).toBeLessThan(band.indexOf(">X-High</button>"));
    } finally {
      delete window.ogb;
    }
  });

  it("keeps catalog controls and scope while omitting retired engine editors", () => {
    fixture.instances = [updated, signedOutWork, codex, plan, managed, local];
    const forBot = followed();
    const chipHtml = renderToStaticMarkup(render(forBot).nodes.find(node => node.props["data-tour"] === "model")!);
    const opened = open(forBot), html = menu(opened.html);
    const checks = {
      "model and reasoning are named": chipHtml.includes("Sonnet 5.5") && chipHtml.includes("High thinking"),
      "follow bot model remains reachable": list(opened).follow && html.includes("data-follow-bot-model"),
      "policy remains visible": html.includes("Managed by Acme"),
      "catalogs remain complete": labels(opened).length === 4 && labels(opened, "pi").length === 7,
      "one settings editor": html.includes("data-simple-manage"),
      "no engine rail or inline installer": !opened.nodes.some(node => node.type === ModelEngineRail || node.type === EngineSetup),
      "no CLI updater or account editor": !html.includes("Update Claude") && !html.includes('aria-label="Account"'),
      "no legacy tabs or scope tree": !html.includes("data-rail-add-api-key") && !html.includes("Thread + bot default"),
      "no CLI plan in the model list": group(opened, "codex") === undefined && group(opened, "chatgpt") === undefined,
      "reasoning stays on the current list": html.includes("data-simple-thinking") && html.includes(">Auto</button>"),
    };
    expect(missingFrom(checks)).toEqual([]);
    pane(opened)!.props.onPick(instance("claude"), "claude-haiku-4-5-20251001");
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ type: "setModel", threadId: "thread-scout", updateBotDefault: true,
      selection: expect.objectContaining({ instanceId: "claude", model: "claude-haiku-4-5-20251001" }) }));
  });
});
