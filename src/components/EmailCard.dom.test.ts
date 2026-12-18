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
  api.mockResolvedValue({ state: "connected", accounts: [{ address, imapHost: "imap.example.test", connectedAt: "2026-12-01T00:00:00Z" }] });
  try {
    await act(async () => root.render(createElement(EmailCard, { page: true })));
    expect(host.textContent).toContain(address);
    expect(host.querySelector("[data-app-bot-access]")).toBeNull();
    expect(api).toHaveBeenCalledExactlyOnceWith("/api/email");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
