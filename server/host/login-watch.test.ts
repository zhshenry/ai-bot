import { afterEach, expect, it, vi } from "vitest";
import { watchLogin } from "./login-watch.ts";
import type { SignInRequestCardData } from "../../shared/wire.ts";

afterEach(() => { vi.useRealTimers(); });
function fixture() {
  vi.useFakeTimers();
  const card: SignInRequestCardData = { url: "https://example.test/login", site: "example.test", place: "browser", instruction: "Sign in", need: "sign_in" };
  const view = { origin: "https://example.test", tab: "one", state: "form" as "form" | "account" | "unknown", inputAt: 0, held: false, extendedAt: 0 };
  const resume = vi.fn(), countdown = vi.fn();
  watchLogin(card, { current: () => card, observe: async () => ({ ...view }), countdown, resume });
  return { view, card, resume, countdown };
}

it("resumes once after a stable transition and restarts the countdown on input", async () => {
  const { view, resume, countdown } = fixture();
  view.state = "account";
  await vi.advanceTimersByTimeAsync(6000);
  expect(countdown).toHaveBeenCalledOnce();
  view.inputAt = Date.now();
  await vi.advanceTimersByTimeAsync(7000);
  expect(resume).not.toHaveBeenCalled();
  expect(countdown).toHaveBeenCalledWith();
  await vi.advanceTimersByTimeAsync(30000);
  expect(resume).toHaveBeenCalledOnce();
});

it("waits for hand-back before resuming after account detection", async () => {
  const { view, resume, countdown } = fixture();
  view.state = "account";
  await vi.advanceTimersByTimeAsync(4000);
  view.held = true;
  await vi.advanceTimersByTimeAsync(30000);
  expect(countdown).toHaveBeenLastCalledWith();
  expect(resume).not.toHaveBeenCalled();
  view.held = false;
  await vi.advanceTimersByTimeAsync(14000);
  expect(resume).toHaveBeenCalledOnce();
});

it("leaves completion to the person after they explicitly keep control", async () => {
  const { view, resume, countdown } = fixture();
  view.state = "account";
  await vi.advanceTimersByTimeAsync(4000);
  view.extendedAt = Date.now();
  await vi.advanceTimersByTimeAsync(30000);
  expect(countdown).toHaveBeenLastCalledWith();
  expect(resume).not.toHaveBeenCalled();
});

it.each(["origin", "tab", "stopped", "cancelled", "unknown"])("does not resume on %s", async change => {
  const { view, card, resume } = fixture();
  view.state = "account";
  await vi.advanceTimersByTimeAsync(4000);
  if (change === "origin" || change === "tab") view[change] = "other";
  else if (change === "unknown") view.state = "unknown";
  else card[change === "stopped" ? "stopped" : "cancelled"] = true;
  await vi.advanceTimersByTimeAsync(30000);
  expect(resume).not.toHaveBeenCalled();
});
