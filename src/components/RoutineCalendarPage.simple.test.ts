import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppState, Bot } from "@/state/store";
import type { Routine, RoutineRun } from "@/lib/routines";

// Hook-by-call-order harness: the page's own state survives between captures, so a click then a fresh capture shows
// what renders next. Effects never run.
const fixture = vi.hoisted(() => {
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
  return {
    values: [] as unknown[],
    index: 0,
    state: undefined as AppState | undefined,
    dispatch: vi.fn(),
    api: vi.fn(() => new Promise(() => {})),
  };
});
vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useState: (initial: unknown) => {
    const index = fixture.index++;
    if (!(index in fixture.values)) fixture.values[index] = typeof initial === "function" ? initial() : initial;
    return [fixture.values[index], (next: unknown) => {
      fixture.values[index] = typeof next === "function" ? next(fixture.values[index]) : next;
    }];
  },
}));

vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, api: fixture.api, useStore: () => ({ state: fixture.state ?? original.initialState, dispatch: fixture.dispatch }) };
});
vi.mock("./DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("./DesktopCapabilities")>(),
  useDesktopCapabilities: () => ({ capabilities: { host: {}, dictation: { available: false } }, ready: true }),
}));

const { initialState } = await import("@/state/store");
const { EventDetails, EventEditor, RoutineEditor } = await import("./RoutineCalendarPage");
const { TriggersPage: RoutinesPage } = await import("./TriggersPage");
const { scheduleLabel } = await import("@/lib/schedule-label");

afterAll(() => vi.unstubAllGlobals());

const bot: Bot = {
  id: "runner", threadId: "runner-main", name: "Runner", title: "", description: "", color: "green",
  notifications: true, unread: false, busy: false, messages: [],
  modelSelection: { instanceId: "test", model: "test" },
  tasks: [{ threadId: "brief-thread", title: "Morning briefs", createdAt: 1 }],
};
const routine: Routine = {
  id: "brief", name: "Morning brief", prompt: "Summarise my inbox and calendar.", target: "bot", botId: bot.id,
  runOn: "maus", enabled: true, schedule: { type: "daily", time: "06:30", weekdays: [0, 1, 2, 3, 4, 5, 6] },
  durationMinutes: 30, nextRunAt: Date.now() + 3_600_000, createdAt: 0, updatedAt: 0, resultsThreadId: "brief-thread",
};
const cronRoutine: Routine = {
  ...routine, id: "cron", name: "Office hours check", schedule: { type: "cron", expression: "*/20 9-17 * * 1-5", timeZone: "UTC" },
};
const runAt = (day: number, status: RoutineRun["status"]): RoutineRun => ({
  id: `run-${day}`, routineId: routine.id, routineName: routine.name, target: "bot", botId: bot.id, runOn: "maus",
  scheduledFor: day * 86_400_000, createdAt: day * 86_400_000, startedAt: day * 86_400_000,
  finishedAt: day * 86_400_000 + 95_000, status, manual: false,
});
const runs = [runAt(1, "completed"), { ...runAt(2, "failed"), seenAt: 1 }, runAt(3, "completed"), runAt(4, "completed")];

type Node = ReactElement<Record<string, unknown> & { children?: ReactNode }>;
function nodes(value: ReactNode): Node[] {
  return Children.toArray(value).flatMap((child) => {
    if (!isValidElement(child)) return [];
    const node = child as Node;
    return [node, ...nodes(node.props.children)];
  });
}
function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  return Children.toArray(node).map((child) => isValidElement<{ children?: ReactNode }>(child) ? textOf(child.props.children) : textOf(child)).join("");
}
const named = (name: string) => (node: Node) => typeof node.type === "function" && node.type.name === name;

function capture(render: () => ReactNode): Node[] {
  let tree: Node[] = [];
  function Capture() { fixture.index = 0; tree = nodes(render()); return null; }
  renderToStaticMarkup(createElement(Capture));
  return tree;
}
const page = () => capture(() => RoutinesPage({ onBack: vi.fn(), onOpenRoom: vi.fn() }));
function buttons(tree: Node[]): Map<string, Node["props"]> {
  const map = new Map<string, Node["props"]>();
  for (const node of tree) {
    if (node.type !== "button") continue;
    const props = node.props as { "aria-label"?: string; title?: string; children?: ReactNode };
    map.set(props["aria-label"] ?? props.title ?? textOf(props.children), node.props);
  }
  return map;
}
function markup(element: ReactElement): string {
  fixture.values = [];
  fixture.index = 0;
  return renderToStaticMarkup(element);
}
const click = (props: Node["props"] | undefined) => (props!.onClick as () => void)();

function details(item: Parameters<typeof EventDetails>[0]["item"]) {
  const props = { item, bots: [bot], onClose: vi.fn(), onEdit: vi.fn(), onCallChanged: vi.fn(), onOpenRoom: vi.fn(), onOpenRun: vi.fn() };
  return { props, tree: capture(() => EventDetails(props)), html: markup(createElement(EventDetails, props)) };
}
const routineItem = (definition: Routine, run: RoutineRun | null = null) =>
  ({ kind: "routine" as const, id: `next-${definition.id}`, at: definition.nextRunAt ?? 0, durationMinutes: 30, routine: definition, run });

beforeEach(() => {
  fixture.values = [];
  fixture.index = 0;
  fixture.dispatch.mockClear();
  fixture.api.mockClear();
  fixture.state = { ...initialState, bots: [bot], routines: [routine], routineRuns: runs };
});

describe("Automations page", () => {
  const failing: RoutineRun = { ...runAt(5, "failed"), id: "fail-1", routineId: "inbox", routineName: "Inbox check", error: "Claude is signed out" };
  const inbox: Routine = { ...routine, id: "inbox", name: "Inbox check", prompt: "Check the inbox for urgent mail.", nextRunAt: Date.now() + 7_200_000 };

  it("shows the title, List · Calendar, and New, and nothing else above the list", () => {
    const tree = page();
    const header = buttons(tree);
    expect(tree.some((node) => node.type === "h1" && textOf(node.props.children) === "Automations")).toBe(true);
    for (const label of ["List", "Calendar", "New"]) expect(header.has(label), label).toBe(true);
    for (const gone of ["Day", "Week", "History", "Run logs", "All", "Schedules", "Webhooks"]) expect(header.has(gone), gone).toBe(false);
    expect(header.get("List")!["aria-pressed"]).toBe(true);
  });

  it("opens just the upgrade list, with a way back to all automations", () => {
    fixture.state = { ...fixture.state!, hydrated: true, routinesLoadState: "ready", routinesFocus: { section: "upgrade", view: "list", nonce: 1 } };
    const tree = page();
    expect(tree.some(named("RoutineUpgradeList"))).toBe(true);
    expect(tree.some(named("AutomationPanel"))).toBe(false);
    expect(tree.some(node => node.props["data-automation"] === routine.id)).toBe(false);
    click(buttons(tree).get("View all tasks"));
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "showRoutines", view: "list" });
  });

  it("lists each automation as one sentence with a plain status line and a switch", () => {
    const html = markup(createElement(RoutinesPage, { onBack: vi.fn(), onOpenRoom: vi.fn() }));
    expect(html).toContain("Every day at 6:30 AM, Runner summarises my inbox and calendar".replace("my inbox", "your inbox"));
    expect(html).toMatch(/On · last ran [^<]+ · next: [^<]+/);
    expect(html).not.toMatch(/Latest: |Not run yet|runs OK this week|Run logs/);
  });

  it("puts Needs you first, with its plain reason and the one button that fixes it", () => {
    fixture.state = { ...fixture.state!, routines: [routine, inbox], routineRuns: [...runs, failing] };
    const html = markup(createElement(RoutinesPage, { onBack: vi.fn(), onOpenRoom: vi.fn() }));
    expect(html.indexOf('data-automation-status="needs-you"')).toBeGreaterThan(-1);
    expect(html.indexOf('data-automation-status="needs-you"')).toBeLessThan(html.indexOf('data-automation-status="working"'));
    expect(html).toContain("Needs you: It&#x27;s signed out. Sign in again so it can run.");
    expect(html).toContain("Sign in</button>");
  });

  it("opens one simple panel from its name", () => {
    const name = page().find(node => node.type === "button" && textOf(node.props.children) === "Morning brief");
    expect(name?.props.title).toContain("Runner summarises your inbox and calendar");
    click(name?.props);
    expect(page().find(named("AutomationPanel"))!.props.automation).toMatchObject({ id: routine.id, kind: "schedule" });
  });

  it("switches to the calendar, where an event opens the same panel", () => {
    click(buttons(page()).get("Calendar"));
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "showRoutines", view: "calendar", botId: undefined });
    fixture.state = { ...fixture.state!, routinesFocus: { view: "calendar", nonce: 1 } };
    let tree = page();
    const calendar = tree.find(named("AutomationsCalendar"))!;
    expect(calendar).toBeDefined();
    (calendar.props.onOpenAutomation as (id: string) => void)(routine.id);
    tree = page();
    expect(tree.find(named("AutomationPanel"))!.props.automation).toMatchObject({ id: routine.id });
  });

  it("opens the New box and filters the list to the selected bot", () => {
    click(buttons(page()).get("New"));
    expect(page().find(named("NewAutomation"))!.props.initialText).toBe("");
    expect(page().find(named("AutomationBotFilter"))?.props.bots).toEqual([bot]);
    const many = Array.from({ length: 9 }, (_, index) => ({ ...routine, id: `r${index}`, botId: index % 2 ? bot.id : "other" }));
    fixture.state = { ...fixture.state!, routines: many, bots: [bot, { ...bot, id: "other", name: "Other" }] };
    const filter = page().find(named("AutomationBotFilter"))!;
    expect(filter.props.bots).toEqual(fixture.state.bots);
    (filter.props.onChange as (id: string) => void)(bot.id);
    expect(page().filter(node => node.props["data-automation"]).map(node => node.props["data-automation"]).sort())
      .toEqual(["r1", "r3", "r5", "r7"]);
  });

  it("starts Set it up yourself with the bot the New box would have asked, else the only bot, so Save is not dead", () => {
    click(buttons(page()).get("New"));
    (page().find(named("NewAutomation"))!.props.onSetUpYourself as (kind: string, botId: string) => void)("schedule", bot.id);
    const editor = page().find(named("RoutineEditor"))!;
    expect(editor.props.initialBotId).toBe(bot.id);
    const chosen = (props: Record<string, unknown>) => (RoutineEditor(props as never) as ReactElement<{ seed: { botIds: string[] } }>).props.seed.botIds;
    const other = { ...bot, id: "other", name: "Other" };
    expect(chosen(editor.props)).toEqual([bot.id]);
    expect(chosen({ ...editor.props, initialBotId: "other", bots: [bot, other] })).toEqual(["other"]);
    expect(chosen({ ...editor.props, initialBotId: undefined })).toEqual([bot.id]);
    expect(chosen({ ...editor.props, initialBotId: undefined, bots: [bot, other] })).toEqual([]);
  });

  it("starts the webhook editor with the bot the New box would have asked too", async () => {
    const { WebhookEditor } = await import("./WebhookTrigger");
    click(buttons(page()).get("New"));
    (page().find(named("NewAutomation"))!.props.onSetUpYourself as (kind: string, botId: string) => void)("webhook", bot.id);
    expect(page().find(named("WebhookEditor"))!.props.initialBotId).toBe(bot.id);
    const other = { ...bot, id: "other", name: "Other" };
    fixture.values = [];
    const tree = capture(() => WebhookEditor({ bots: [bot, other], initialBotId: "other", onClose: vi.fn(), onCredential: vi.fn() }));
    const picked = tree.filter((node) => node.type === "button" && String(node.props.className).includes("border-accent/70")).map((node) => textOf(node.props.children));
    expect(picked).toContain("Other");
    expect(picked).not.toContain(bot.name);
  });

  it("dims the page behind the webhook editor without blurring it", async () => {
    const { WebhookEditor } = await import("./WebhookTrigger");
    fixture.values = [];
    const tree = capture(() => WebhookEditor({ bots: [bot], onClose: vi.fn(), onCredential: vi.fn() }));
    const overlay = tree.find((node) => String(node.props.className ?? "").includes("fixed inset-0"))!;
    expect(overlay.props.className).toContain("bg-black/60");
    expect(overlay.props.className).not.toMatch(/backdrop-blur|backdrop-filter/);
  });

  it("greets an empty list, and its example fills the New box", () => {
    fixture.state = { ...fixture.state!, hydrated: true, routines: [], webhooks: [], routineRuns: [], routinesLoadState: "ready" };
    const html = markup(createElement(RoutinesPage, { onBack: vi.fn(), onOpenRoom: vi.fn() }));
    expect(html).toContain("Your bots can do things on their own.");
    expect(html).toContain("Try: every morning, summarize my inbox");
    click(buttons(page()).get("Try: every morning, summarize my inbox"));
    expect(page().find(named("NewAutomation"))!.props.initialText).toBe("every morning, summarize my inbox");
  });
});

describe("routine drawer", () => {
  it("shows bot, plain schedule, instructions, where it runs, results and the last three runs", () => {
    const { html } = details(routineItem(routine));
    for (const text of ["Bot", "Runner", "Schedule", scheduleLabel(routine.schedule), "What to do", routine.prompt,
      "Runs on", "This computer", "Post results to", "Morning briefs", "Run logs", "Active"]) {
      expect(html, text).toContain(text);
    }
    expect(html.match(/aria-label="Open Morning brief run:/g)).toHaveLength(3);
    expect(html).toContain("2 min");
  });

  it("opens a recent run in place", () => {
    const { props, tree } = details(routineItem(routine));
    const rows = tree.filter(named("RecentRunRow"));
    expect(rows.map((row) => (row.props.run as RoutineRun).id)).toEqual(["run-4", "run-3", "run-2"]);
    (rows[0]!.props.onOpen as () => void)();
    expect(props.onOpenRun).toHaveBeenCalledWith(runs[3]);
  });

  it("describes the Boat runner in plain words", () => {
    expect(details(routineItem({ ...routine, runOn: "cloud" })).html).toContain("Cloud desktop");
  });

  it("omits Run now and keeps Pause", () => { const { tree } = details(routineItem(routine)); const controls = buttons(tree); expect(controls.has("Run now")).toBe(false); click(controls.get("Pause routine")); expect(fixture.api).toHaveBeenCalledWith(`/api/routines/${routine.id}`, { method: "PATCH", body: JSON.stringify({ enabled: false }) }); });

  it("offers Resume and a Paused pill for a paused routine", () => {
    const pausedRoutine = { ...routine, enabled: false };
    fixture.state = { ...fixture.state!, routines: [pausedRoutine] };
    const { tree, html } = details(routineItem(pausedRoutine));
    expect(html).toContain("Paused");
    click(buttons(tree).get("Resume routine"));
    expect(fixture.api).toHaveBeenCalledWith(`/api/routines/${routine.id}`, { method: "PATCH", body: JSON.stringify({ enabled: true }) });
  });

  it("shows a cron routine's schedule sentence", () => {
    expect(details(routineItem(cronRoutine)).html).toContain(scheduleLabel(cronRoutine.schedule));
  });

  it("keeps Edit and the results thread", () => {
    const { props, tree } = details(routineItem(routine));
    const controls = buttons(tree);
    expect(controls.has("Open results thread")).toBe(true);
    click(controls.get("Edit"));
    expect(props.onEdit).toHaveBeenCalledOnce();
  });
});

describe("routine editor", () => {
  const editor = (routineToEdit?: Routine) => markup(createElement(EventEditor, {
    seed: { kind: "routine", at: Date.now() + 3_600_000, durationMinutes: 30, botIds: [bot.id], routine: routineToEdit },
    bots: [bot], onClose: vi.fn(), onSavedCall: vi.fn(),
  }));
  const hidden = ['<select aria-label="Repeat"', "Routine safety limit", "Runs the whole job on the bot&#x27;s cloud desktop", "Add attachment", "Post results to", "Routine type"];

  it("keeps the basics visible with everything else behind More options", () => {
    const html = editor();
    for (const text of ["New routine", 'placeholder="What should happen?"', "Who does it", "When", "Once", "Every day", "Weekdays", "Every week", "More options"]) {
      expect(html, text).toContain(text);
    }
    expect(html).toContain('aria-expanded="false"');
    for (const text of hidden) expect(html, text).not.toContain(text);
    expect(html).toMatch(/>Save<\/button>/);
    expect(html).not.toMatch(/routine<\/button>/i);
  });

  it("marks the routine's repeat choice", () => {
    expect(editor(routine)).toMatch(/aria-pressed="true"[^>]*>Every day</);
  });

  it("opens More options for a schedule the basics cannot show", () => {
    const html = editor(cronRoutine);
    expect(html).toContain('aria-expanded="true"');
    for (const text of hidden.filter((text) => !["Routine type", "Routine safety limit", "Add attachment"].includes(text))) expect(html, text).toContain(text);
    expect(html).not.toMatch(/aria-pressed="true"/);
  });

  it("keeps saved startup and safety settings out of the task editor", () => { const html=editor({ ...routine, runOnStartup:true, timeoutMinutes:360, overlap:"queue" }); expect(html).not.toContain("Also run when"); expect(html).not.toContain("Routine safety limit"); expect(html).not.toContain("While a run"); });

  it("does not offer carried results or a pre-attached file on a routine", () => { const html=editor({ ...routine, continuity:true }); expect(html).not.toContain("Remember the last run"); expect(html).not.toContain("Add attachment"); expect(html).toContain("Execution timing"); expect(html).toContain("Run silently"); });

  it("schedules a goal in the bot's own chat when no group is chosen", () => {
    const ownGoal: Routine = { ...routine, id: "own-goal", name: "Ship the fix", target: "room-goal", groupId: undefined, resultsThreadId: undefined };
    const html = editor(ownGoal);
    expect(html).toContain("Where it runs");
    expect(html).toMatch(/<option value="" selected="">Just the bot, in its own chat<\/option>/);
    expect(html).toContain("The bot works on the goal in its own chat until it is done.");
    expect(html).toContain("Runner");
    expect(html).not.toContain("Create a group from the sidebar first");

    fixture.values = [];
    const props = { seed: { kind: "routine" as const, at: Date.now() + 3_600_000, durationMinutes: 30, botIds: [bot.id], routine: ownGoal }, bots: [bot], onClose: vi.fn(), onSavedCall: vi.fn() };
    click(buttons(capture(() => EventEditor(props))).get("Save"));
    const [, init] = fixture.api.mock.calls.at(-1) as unknown as [string, { body: string }];
    expect(JSON.parse(init.body)).toMatchObject({ target: "room-goal", botId: bot.id, groupId: null });
  });

  it("hides Remember the last run for a one-time routine", () => {
    expect(editor()).not.toContain("Remember the last run");
  });

  it("preserves legacy execution fields by omitting them from an edit", () => {
    const saved={...routine, continuity:true, timeoutMinutes:360, overlap:"queue" as const, runOnStartup:true};
    const props={seed:{kind:"routine" as const,at:Date.now()+3_600_000,durationMinutes:30,botIds:[bot.id],routine:saved},bots:[bot],onClose:vi.fn(),onSavedCall:vi.fn()};
    click(buttons(capture(()=>EventEditor(props))).get("Save"));
    const [,init]=fixture.api.mock.calls.at(-1) as unknown as [string,{body:string}]; const body=JSON.parse(init.body);
    expect(body.botId).toBe(routine.botId); for(const key of ["continuity","timeoutMinutes","overlap","runOnStartup","attachments"]) expect(body).not.toHaveProperty(key);
    expect(body).toMatchObject({timing:{type:"exact"},resultMode:"chat",schedule:{timeZone:expect.any(String)}});
  });

  it("saves a one-sided flexible window and silent results together", () => {
    const props = { seed: { kind: "routine" as const, at: Date.now() + 3_600_000, durationMinutes: 30, botIds: [bot.id], routine }, bots: [bot], onClose: vi.fn(), onSavedCall: vi.fn() };
    let tree = capture(() => EventEditor(props));
    const change = (label: string, value: string) => {
      const field = tree.find(element => element.props["aria-label"] === label)!;
      (field.props.onChange as (event: unknown) => void)({ target: { value } });
      tree = capture(() => EventEditor(props));
    };
    change("Execution timing", "flexible");
    change("Up to this many minutes early", "0");
    change("Up to this many minutes late", "7");
    change("Results", "silent");
    click(buttons(tree).get("Save"));
    const [, init] = fixture.api.mock.calls.at(-1) as unknown as [string, { body: string }];
    expect(JSON.parse(init.body)).toMatchObject({ timing: { type: "flexible", earlyMinutes: 0, lateMinutes: 7 }, resultMode: "silent" });
  });

  it("turns a one-time routine that already happened back on when it is saved with a new time, and leaves any other's switch alone", async () => {
    const save = async (saved: Routine) => {
      fixture.values = [];
      const props = { seed: { kind: "routine" as const, at: Date.now() + 3_600_000, durationMinutes: 30, botIds: [bot.id], routine: saved }, bots: [bot], onClose: vi.fn(), onSavedCall: vi.fn() };
      click(buttons(capture(() => EventEditor(props))).get("Save"));
      await vi.waitFor(() => expect(fixture.api).toHaveBeenCalled());
      const [, init] = fixture.api.mock.calls.at(-1) as unknown as [string, { body: string }];
      fixture.api.mockClear();
      return JSON.parse(init.body);
    };
    const once = { ...routine, schedule: { type: "once" as const, at: Date.now() - 3_600_000 }, nextRunAt: null };
    expect(await save({ ...once, enabled: false })).toMatchObject({ enabled: true });
    expect(await save({ ...once, enabled: false, schedule: { type: "once", at: Date.now() + 7_200_000 } })).not.toHaveProperty("enabled");
    expect(await save({ ...routine, enabled: false })).not.toHaveProperty("enabled");
  });

  it("shows result delivery choices for existing routines", () => {
    const { resultsThreadId: _chosen, ...unchosen } = routine;
    for (const legacy of [unchosen, routine]) {
      const html = editor({ ...legacy, runOnStartup: true });
      expect(html).toContain("aria-label=\"Results\"");
      expect(html).toContain('value="chat"');
      expect(html).toContain('value="silent"');
    }
  });

  it("reveals scheduling options in the editor", () => {
    const props = { seed: { kind: "routine" as const, at: Date.now() + 3_600_000, durationMinutes: 30, botIds: [bot.id] }, bots: [bot], onClose: vi.fn(), onSavedCall: vi.fn() };
    click(buttons(capture(() => EventEditor(props))).get("More options"));
    fixture.index = 0;
    const html = renderToStaticMarkup(createElement(EventEditor, props));
    for (const text of ['aria-expanded="true"', 'placeholder="What should happen?"', '<select aria-label="Repeat"', "Post results to", "Execution timing", "Results"]) {
      expect(html, text).toContain(text);
    }
  });
});

describe("a new routine's audience on a team's Cloud", () => {
  const quotes = { ...bot, id: "quotes", name: "Quotes", threadId: "mine", mainThreadId: "main", tasks: [
    { threadId: "main", title: "Shared chat", createdAt: 1, sharedChat: true }, { threadId: "mine", title: "Salary talk", createdAt: 2, private: true },
  ] } as Bot;
  const other = { ...bot, id: "other", name: "Other", threadId: "other-main", mainThreadId: "other-main", tasks: [{ threadId: "other-main", title: "Shared chat", createdAt: 1, sharedChat: true }] } as Bot;
  /** The form as opened with this bot's chat on screen; what it shows, and what Save sends. */
  function opened(onScreen: Bot, state: Partial<AppState> = {}) {
    fixture.state = { ...initialState, bots: [onScreen, other], selectedId: onScreen.id, activeView: "chat", config: { box: { configured: false }, team: { id: "t1", name: "Acme" } } as AppState["config"], ...state };
    fixture.values = [];
    fixture.api.mockClear();
    const props = { seed: { kind: "routine" as const, at: Date.now() + 3_600_000, durationMinutes: 30, botIds: [onScreen.id], name: "Salary check", description: "Check the bands" },
      bots: [onScreen, other], onClose: vi.fn(), onSavedCall: vi.fn() };
    const tree = () => capture(() => EventEditor(props));
    const line = () => tree().find(named("RoutineAudience"))!.props as { value: unknown; bot?: Bot; team?: { name: string } };
    const saved = () => {
      click(buttons(tree()).get("Save"));
      return JSON.parse((fixture.api.mock.calls.at(-1) as unknown as [string, { body: string }])[1].body) as { resultsThreadId?: unknown };
    };
    return { props, tree, line, saved, html: () => renderToStaticMarkup(createElement(EventEditor, props)) };
  }

  it("opened from a private chat, it is private: the line says so without opening More options, and Save sends Just me", () => {
    const form = opened(quotes);
    expect(form.line()).toMatchObject({ value: "just-me", team: { name: "Acme" } });
    const html = form.html();
    expect(html).toContain('data-routine-audience="me"');
    expect(html).toContain("Private · only you");
    expect(html, "More options stays closed").not.toContain("Post results to");
    opened(quotes);
    expect(opened(quotes).saved().resultsThreadId).toBe("just-me");
  });

  it("opened from the shared chat, it is shared and says who will see it", () => {
    const form = opened({ ...quotes, threadId: "main" });
    expect(form.line().value).toBe("main");
    expect(form.html()).toContain("Shared · everyone in Acme can see");
    expect(opened({ ...quotes, threadId: "main" }).saved().resultsThreadId).toBe("main");
  });

  it("keeps the owner fixed and preserves the private destination off the chat", () => { expect(opened({ ...quotes, threadId:"main" },{activeView:"routines"}).saved().resultsThreadId).toBe("just-me"); const form=opened({ ...quotes, threadId:"main" }); expect(form.tree().find(named("BotPicker"))).toBeUndefined(); expect((form.saved() as { botId?: string }).botId).toBe(quotes.id); });

  it("off a team the form is as it was: no line, and the bot's own results chat", () => {
    const form = opened(quotes, { config: initialState.config });
    expect(form.line().team).toBeUndefined();
    expect(form.html()).not.toContain("data-routine-audience");
    expect(form.saved().resultsThreadId).toBeNull();
  });
});
