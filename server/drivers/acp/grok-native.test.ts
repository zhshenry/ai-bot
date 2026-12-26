import { expect, it, vi } from "vitest";
import { grokAuthMethod, grokElicit, grokEffortCatalog, grokNotification, grokPlan } from "./grok-native.ts";

it("uses only advertised native methods and model-specific effort options", () => {
  const offered = [{ id: "cached_token" }, { id: "xai.api_key" }];
  expect(grokAuthMethod(offered, {})).toBe("cached_token");
  expect(grokAuthMethod(offered, { XAI_API_KEY: "dummy" })).toBe("xai.api_key");
  expect(grokAuthMethod(offered.slice(0, 1), { XAI_API_KEY: "dummy" })).toBe("cached_token");
  const result = grokEffortCatalog({ default: "base", options: [{ id: "base", label: "Base" }] },
    { _meta: { modelState: { models: [{ modelId: "base", reasoningEfforts: ["low", "high", "low", "<bad>"] }] } } });
  expect(result.options[0].variants?.map(item => item.id)).toEqual(["low", "high"]);
});

it("requests real answers and keeps plan exit paused", () => {
  expect(grokElicit.parse({ mode: "url", url: "file:///forbidden" })).toBeNull();
  const form = grokElicit.parse({ message: "Which?", requestedSchema: { type: "object", properties: { color: { type: "string" } }, required: ["color"] } });
  expect(form?.questions.length).toBe(1);
  expect(grokElicit.cancelled).toEqual({ outcome: "cancel" });
  const plan = grokPlan.parse({ planContent: "Read the changelog" });
  expect(plan?.questions[0].question).toBe("Read the changelog");
  expect(grokPlan.cancelled).toEqual({ outcome: "abandoned" });
});

it("isolates background events by session and does not expose raw failure payloads", () => {
  const emit = vi.fn();
  const context = { session: { sessionId: "s1" }, current: { turnId: "t", state: {} }, base: () => ({}), emit } as unknown as Parameters<typeof grokNotification>[1];
  for (const sessionId of ["s2", "s1"]) {
    for (const action of ["started", "progress", "completed"]) {
      grokNotification({ method: "_x.ai/task/" + action, params: { sessionId, taskId: "worker" } }, context);
    }
    grokNotification({ method: "_x.ai/retry_state", params: { sessionId, type: "failed", payload: "private" } }, context);
  }
  expect(emit.mock.calls.map(([event]) => event.type)).toEqual(["item.started", "item.updated", "item.completed", "runtime.notice"]);
  expect(JSON.stringify(emit.mock.calls)).not.toContain("private");
});
