// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "@/state/api";
import { t } from "@/lib/i18n";
import { CheckinRecovery } from "./CheckinRecovery";

vi.mock("@/state/api", async original => ({ ...await original<typeof import("@/state/api")>(), api: vi.fn() }));
let host: HTMLElement, root: Root;
const draw = (connected = true) => act(async () => root.render(createElement(CheckinRecovery, { id: "workbuddy-desktop", connected, busy: false })));
const click = async (text: string) => act(async () => Array.from(host.querySelectorAll("button")).find(button => button.textContent === text)!.click());
const row = { id: "1", bot: "Fixture Bot", name: "Check In", schedule: { type: "daily", time: "10:30", weekdays: [0, 1, 2, 3, 4, 5, 6] }, account: "Alice", currentAccount: "Alice", reason: "review", review: "first" };
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(api).mockReset();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

test("review does not reconnect or run, separates the changed account and keeps later read-only", async () => {
  const tasks = [row, { ...row, id: "2", review: "second" }, { ...row, id: "3", currentAccount: "Bob", reason: "account", review: "third" }];
  vi.mocked(api).mockResolvedValueOnce({ tasks }).mockResolvedValueOnce({ restored: 2 }).mockResolvedValueOnce({ restored: 1 });
  await draw();
  const title = t("checkinReview.title", { count: 3 });
  await click(title);
  expect(host.textContent).toContain("Alice → Bob");
  await click(t("checkinReview.later"));
  expect(api).toHaveBeenCalledTimes(1);
  await click(title);
  await click(t("checkinReview.confirm", { count: 2 }));
  expect(api).toHaveBeenLastCalledWith("/api/routines/checkin-review/workbuddy-desktop", { method: "POST", body: JSON.stringify({ reviews: ["first", "second"] }) });
  await click(t("checkinReview.confirmOne"));
  expect(api).toHaveBeenLastCalledWith("/api/routines/checkin-review/workbuddy-desktop", { method: "POST", body: JSON.stringify({ reviews: ["third"] }) });
  expect(host.textContent).toBe(t("checkinReview.done", { count: 1 }));
});

test("disconnected, stale and healthy states do not expose a reusable confirmation", async () => {
  vi.mocked(api).mockResolvedValueOnce({ tasks: [{ ...row, reason: "reconnect" }] }).mockResolvedValueOnce({ tasks: [row] })
    .mockRejectedValueOnce({ status: 409 }).mockResolvedValueOnce({ tasks: [] });
  await draw(false);
  await click(t("checkinReview.title", { count: 1 }));
  expect(host.textContent).toContain(t("checkinReview.reconnect"));
  expect(host.textContent).not.toContain(t("checkinReview.confirm", { count: 1 }));
  await draw();
  await click(t("checkinReview.confirm", { count: 1 }));
  expect(host.querySelector("[role=alert]")).toBeTruthy();
  await click(t("checkinReview.refresh"));
  expect(host.textContent).toBe("");
});
