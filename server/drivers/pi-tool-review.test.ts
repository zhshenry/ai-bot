import { expect, it } from "vitest";
import { parsePiToolReview, toolReviewIdentity } from "./pi-tool-review.ts";

it("accepts only an explicit structured reviewer result", () => {
  expect(parsePiToolReview('{"decision":"allow","reason":"Authorized bounded operation"}')).toEqual({ decision: "allow", reason: "Authorized bounded operation" });
  for (const invalid of ["yes", "", '{"decision":"allow"}', '{"decision":"ALLOW","reason":"ok"}', '{"decision":"allow","reason":""}', '{"decision":"allow","reason":"ok","execute":"bad"}', '```json\n{"decision":"allow","reason":"ok"}\n```']) {
    expect(parsePiToolReview(invalid).decision).toBe("ask");
  }
});

it("binds a retained review to the exact tool and arguments", () => {
  expect(toolReviewIdentity("tool", { path: "a" })).toBe(toolReviewIdentity("tool", { path: "a" }));
  expect(toolReviewIdentity("tool", { path: "a" })).not.toBe(toolReviewIdentity("tool", { path: "b" }));
  expect(toolReviewIdentity("tool", { path: "a" })).not.toBe(toolReviewIdentity("other", { path: "a" }));
});
