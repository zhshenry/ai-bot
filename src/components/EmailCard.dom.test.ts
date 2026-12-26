// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { EmailCard } from "./EmailCard";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/state/store", async (original) => ({ ...await original<typeof import("@/state/store")>(), api }));

it("shows the connected mailbox without a Bot list or permission writes", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const address = "demo@example.test";
  const first = { address, imapHost: "imap.example.test", connectedAt: "2026-12-01T00:00:00Z" };
  const second = { ...first, address: "other@example.test", sendingProblem: "SMTP unavailable" };
  api.mockResolvedValueOnce({ state: "connected", accounts: [first, second] }).mockResolvedValueOnce({ state: "connected", accounts: [second] });
  try {
    await act(async () => root.render(createElement(EmailCard, { page: true })));
    expect(host.textContent).toContain(address);
    expect(host.querySelector("[data-app-bot-access]")).toBeNull();
    expect(api).toHaveBeenCalledExactlyOnceWith("/api/email");
    const rows = host.querySelectorAll<HTMLDetailsElement>("[data-connection-row] > details");
    expect(rows).toHaveLength(2);
    expect(rows[0].open).toBe(false);
    expect(host.querySelector<HTMLDetailsElement>("[data-connection-block]")?.open).toBe(true);
    expect(host.querySelector('[data-email-mailbox="other@example.test"]')?.closest("details")?.open).toBe(true);
    rows[0].open = true;
    const remove = rows[0].querySelector<HTMLButtonElement>("[data-email-disconnect]")!;
    await act(async () => remove.click());
    expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(address);
    await act(async () => document.querySelector<HTMLButtonElement>('[role="alertdialog"] button')!.click());
    expect(api).toHaveBeenCalledTimes(1);
    await act(async () => remove.click());
    await act(async () => document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')[1]!.click());
    expect(api).toHaveBeenLastCalledWith("/api/email/accounts/demo%40example.test", { method: "DELETE" });
    expect(host.textContent).not.toContain(address);
    expect(host.textContent).toContain(second.address);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
