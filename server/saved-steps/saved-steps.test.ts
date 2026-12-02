import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProviderInstance, RuntimeEvent, SendTurnInput, TurnStartResult } from "../contracts.ts";
import type { Message } from "../store.ts";
import { textEditJournal } from "../testing/saved-steps-fixtures.ts";
import { requestKey } from "./key.ts";
import type { Recipe } from "./rules.ts";
import { createSavedSteps, savedStepsEnabled, type RequestOwner, type SavedStepsDeps } from "./saved-steps.ts";

const REQUEST = "Open TextEdit and type hello world";
const RECIPE: Recipe = {
  id: "r1", key: requestKey(REQUEST), request: REQUEST, createdAt: 1, lastUsedAt: 1,
  steps: [{ tool: "click", args: {}, app: { bundleId: "com.apple.TextEdit", name: "TextEdit" },
    window: { title: "Untitled" }, element: { role: "AXTextArea", label: "Document", path: ["AXScrollArea:"] } }],
};
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function fixture(change: Partial<SavedStepsDeps> = {}) {
  const folder = mkdtempSync(join(tmpdir(), "aibot-saved-steps-unavailable-"));
  dirs.push(folder);
  const publish = vi.fn(), patchMessage = vi.fn(), set = vi.fn();
  const steps = createSavedSteps({
    enabled: () => true, bot: () => ({}), publish,
    engines: { get: () => undefined, set }, stopped: () => false,
    generation: () => "g1", patchMessage, withholdHandoff: () => () => {}, contextChanged: () => {},
    folder: botId => join(folder, botId), platform: "win32", ...change,
  });
  return { folder, steps, publish, patchMessage, set };
}

describe("savedStepsEnabled preference", () => {
  it("retains the preference independently of platform readiness", () => {
    expect(savedStepsEnabled({})).toBe(true);
    expect(savedStepsEnabled({ features: {} })).toBe(true);
    expect(savedStepsEnabled({ features: { savedSteps: true } })).toBe(true);
    expect(savedStepsEnabled({ features: { savedSteps: false } })).toBe(false);
  });
});

describe.each(["win32", "linux"] as const)("unqualified %s saved-step facade", platform => {
  it.each([true, false])("does not advertise readiness or record requests with the preference set to %s", enabled => {
    const { steps } = fixture({ platform, enabled: () => enabled });
    expect(steps.here()).toBe(false);
    const owners: Array<RequestOwner | undefined> = [undefined, {}, { personLine: true, origin: { kind: "user" } },
      { personLine: true, origin: { kind: "user" }, automation: { kind: "schedule" } },
      { origin: { kind: "user" } }, { personLine: false, origin: { kind: "user" } },
      { origin: { kind: "bot" } }, { origin: { kind: "outside" } }];
    for (const owner of owners) expect(steps.journals(owner)).toBe(false);
  });

  it("sends the unchanged request through Pi and preserves an existing recipe without replaying it", async () => {
    const { steps, folder, publish, patchMessage, set } = fixture({ platform });
    steps.recipes.save("b1", RECIPE);
    const recipeFile = join(folder, "b1", "saved-steps.json");
    const before = readFileSync(recipeFile, "utf8");
    const start = vi.fn(async (_input: SendTurnInput): Promise<TurnStartResult> => ({ turnId: "turn-1" }));
    const input: SendTurnInput = { botId: "b1", threadId: "t1", text: REQUEST, approvalMode: "full",
      integrations: { localComputer: { command: "must-not-start", args: [], env: {}, scope: "local-computer" } } };
    const engine = { instanceId: "pi", driverKind: "pi-agent", adapter: { provider: "pi-agent" } } as unknown as ProviderInstance;
    const message: Message = { id: "m1", role: "user", kind: "text", text: REQUEST, at: 1 };
    expect(await steps.dispatch.sendTurn(engine, { botId: "b1", message, turnText: REQUEST, placePicked: true }, input, start))
      .toEqual({ turnId: "turn-1" });
    expect(start).toHaveBeenCalledExactlyOnceWith(input);
    expect(publish).not.toHaveBeenCalled();
    expect(patchMessage).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
    expect(readFileSync(recipeFile, "utf8")).toBe(before);
  });

  it.each(["allow", "deny", "automated", "queued"] as const)("discards a settled %s journal without saving or marking a recipe", kind => {
    const { steps, folder, patchMessage } = fixture({ platform });
    const scope = { botId: "b1", threadId: "t1", generation: "g1" };
    steps.journal.gateChecked(scope);
    for (const { generation: _generation, ...entry } of textEditJournal().calls) steps.journal.record(scope, entry);
    if (kind === "allow" || kind === "deny") steps.observe({ type: "request.resolved", threadId: "t1", requestId: "ask-1", behavior: kind } as RuntimeEvent);
    const request: Message = { id: "m1", role: "user", kind: "text", text: REQUEST, at: 1 };
    const reply: Message = { id: "reply-1", role: "bot", kind: "text", text: "Completed.", at: 2, turnId: "turn-1" };
    steps.requestSettled({ botId: "b1", threadId: "t1", request, reply,
      after: kind === "queued" ? [reply, { ...request, id: "m2", text: "Another request" }] : [reply],
      generations: new Set(["g1"]), automated: kind === "automated" });
    expect(steps.journal.take("t1", new Set(["g1"]))).toBeNull();
    expect(steps.recipes.find("b1", RECIPE.key)).toBeUndefined();
    expect(existsSync(join(folder, "b1", "saved-steps.json"))).toBe(false);
    expect(patchMessage).not.toHaveBeenCalled();
  });

  it("discards a journal when the request ends without settling", () => {
    const { steps } = fixture({ platform });
    const scope = { botId: "b1", threadId: "t1", generation: "g1" };
    steps.journal.gateChecked(scope);
    const { generation: _generation, ...entry } = textEditJournal().calls[0]!;
    steps.journal.record(scope, entry);
    steps.requestEnded("t1", new Set(["g1"]));
    expect(steps.journal.take("t1", new Set(["g1"]))).toBeNull();
  });
});
