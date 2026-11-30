// @vitest-environment happy-dom
import { expect, it } from "vitest";

it("reads a key written on localStorage back through window.localStorage", () => {
  localStorage.setItem("aibot", "kept");
  expect(window.localStorage.getItem("aibot")).toBe("kept");
  localStorage.removeItem("aibot");
  expect(window.localStorage.getItem("aibot")).toBeNull();
});
