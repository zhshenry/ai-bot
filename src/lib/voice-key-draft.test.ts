import { expect, it } from "vitest";
import { voiceKeyDraftValue } from "./voice-key-draft";

it("keeps a speech credential draft bound to its provider", () => {
  expect(voiceKeyDraftValue({ provider: "gemini", value: "draft" }, "gemini")).toBe("draft");
  expect(voiceKeyDraftValue({ provider: null, value: "discarded" }, "gemini")).toBe("");
});