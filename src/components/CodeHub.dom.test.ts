// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { setLocale, t } from "@/lib/i18n";
import { CodeHubCard } from "./CodeHub";
import { codeHubQuery } from "../../shared/codehub";

const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@/state/api", () => ({ api: call, ApiError: Error }));
vi.mock("@/state/store-select", () => ({ useStoreSelector: () => [{ id: "owner", name: "Review", color: "silver" }] }));

test.each(["zh", "en"] as const)("CodeHub shows connection and explicit model grants in %s", async locale => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale(locale);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host), onConnection = vi.fn();
  const choice = { bot: "owner", model: "test-model", origin: "https://model.example", key: "selection" };
  const site = "codehub-g.huawei.com";
  const base = { sites: [], discovered: [{ site, source: "cli" }], supported: true, connected: false, revision: "", configured: false, choices: [] };
  const entry = { site, connected: false, projects: [], grants: [] };
  const saved = { ...base, revision: "saved", sites: [entry] };
  const bound = { ...entry, connected: true, account: "test-user" };
  const connected = { ...base, sites: [bound], connected: true, configured: true, revision: "connected", choices: [choice] };
  call.mockReset().mockResolvedValueOnce(base).mockResolvedValueOnce(saved).mockResolvedValueOnce(connected)
    .mockResolvedValueOnce({ ...connected, sites: [{ ...bound, grants: [choice] }] }).mockResolvedValueOnce(base);
  try {
    await act(async () => root.render(createElement(CodeHubCard, { refreshKey: 0, onConnection })));
    expect(call).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain(t("codehub.login"));
    const click = (selector: string) => act(async () => { host.querySelector<HTMLButtonElement>(selector)!.click(); });
    const press = (label: string) => act(async () => { [...host.querySelectorAll("button")].find(b => b.textContent?.trim() === label)!.click(); });
    const header = host.querySelector("[data-app-action]"), notice = host.querySelector('[data-app-detail-section="status"] > div > [role="status"]');
    await click("[data-app-action]");
    expect(host.querySelector(`select[aria-label="${t("codehub.site")}"]`)?.parentElement?.hasAttribute("data-select-menu")).toBe(true);
    expect(host.querySelector("[data-app-action]")).toBe(header);
    expect(host.querySelector('[role="status"]')).toBe(notice);
    await click("[data-codehub-back]");
    await press(t("codehub.saveSite"));
    expect(JSON.parse(call.mock.calls[1]![1].body)).toEqual({ action: "save", site, revision: "" });
    await press(t("codehub.manage"));
    expect(host.querySelector("[data-app-action]")).toBe(header);
    expect(host.querySelector('[role="status"]')).toBe(notice);
    expect(host.querySelector("button[role=switch]")?.hasAttribute("disabled")).toBe(true);
    await press(t("connectors.action.connect"));
    expect(JSON.parse(call.mock.calls[2]![1].body)).toMatchObject({ action: "connect", site, revision: "saved" });
    expect(host.textContent).toContain("test-model · https://model.example");
    expect(host.querySelector("[role=switch]")?.getAttribute("aria-checked")).toBe("false");
    await click("[role=switch]");
    expect(JSON.parse(call.mock.calls[3]![1].body)).toEqual({ action: "grant", site, bot: "owner", key: "selection", revision: "connected" });
    expect(host.querySelector("[role=switch]")?.getAttribute("aria-checked")).toBe("true");
    await press(t("codehub.removeSite"));
    expect(call).toHaveBeenCalledTimes(4);
    await press(t("codehub.confirmRemove"));
    expect(JSON.parse(call.mock.calls[4]![1].body)).toMatchObject({ action: "disconnect", site });
    expect(onConnection).toHaveBeenLastCalledWith(false);
    expect(host.textContent).not.toContain("test-user");
  } finally { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); }
});

test("route only explicit CodeHub requests or recognized site links", () => {
  expect(codeHubQuery("看一下 https://codehub-g.huawei.com/team/project/merge_requests/7")).toBe(true);
  expect(codeHubQuery("https://codehub-region.huawei.com/team/demo/issues/2")).toBe(true);
  expect(codeHubQuery("CodeHub 待我检视的 MR")).toBe(true);
  expect(codeHubQuery("https://github.com/org/project")).toBe(false);
  expect(codeHubQuery("Explain CodeHub and GitHub")).toBe(false);
});

test("CodeHub only checks and installs after separate explicit actions", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.body.appendChild(document.createElement("div")), root = createRoot(host);
  const base = { sites: [], supported: true, revision: "", cliInstall: { phase: "idle" } };
  const executable = "C:/managed/codehub-cli.exe";
  const ready = { ...base, executable, managed: true };
  call.mockReset().mockResolvedValueOnce(base).mockResolvedValueOnce(ready).mockResolvedValueOnce({
    ...ready, cliInstall: { phase: "checked", path: executable, current: "1.0.0", latest: "1.1.0", update: true }
  }).mockResolvedValueOnce({ ...ready, cliInstall: { phase: "error", path: executable, message: "rollback" } });
  try {
    await act(async () => root.render(createElement(CodeHubCard, { refreshKey: 0, onConnection: vi.fn() })));
    const click = (label: string) => act(async () => { [...host.querySelectorAll<HTMLButtonElement>("[data-company-cli] button")].find(b => b.textContent === label)!.click(); });
    await click(t("welinkCli.install"));
    await click(t("companyCli.check"));
    expect(host.textContent).toContain("1.1.0");
    expect(host.textContent).not.toContain(t("companyCli.copy"));
    await click(t("companyCli.upgrade", { version: "1.1.0" }));
    expect(call.mock.calls.slice(1).map(([, init]) => JSON.parse(init.body).action)).toEqual(["install", "updates", "upgrade"]);
    expect(JSON.parse(call.mock.calls[3]![1].body).expected).toBe("1.1.0");
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("rollback");
  } finally { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); }
});

test.each(["zh", "en"] as const)("MFA prompts for the bound username without exposing CLI output in %s", async locale => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale(locale);
  const host = document.body.appendChild(document.createElement("div")), root = createRoot(host);
  const site = "codehub-dg-g.huawei.com";
  const entry = { site, account: "reader", connected: false, projects: [], grants: [], problem: "mfa_required" };
  const status = { supported: true, configured: true, revision: "bound", version: "1.4.1", sites: [entry], choices: [] };
  const failure = Object.assign(new Error("SENSITIVE"), { body: { error: "mfa_required", stderr: "SENSITIVE" } });
  call.mockReset().mockResolvedValueOnce(status).mockRejectedValueOnce(failure).mockResolvedValueOnce(status)
    .mockResolvedValueOnce({ ...status, connected: true, sites: [{ ...entry, problem: undefined, connected: true }] });
  try {
    await act(async () => root.render(createElement(CodeHubCard, { refreshKey: 0, onConnection: vi.fn() })));
    const click = (selector: string) => act(async () => { host.querySelector<HTMLButtonElement>(selector)!.click(); });
    await act(async () => { [...host.querySelectorAll("button")].find(b => b.textContent === t("codehub.verifyMfa"))!.click(); });
    expect(host.querySelector<HTMLInputElement>("[data-codehub-login] input")!.value).toBe("reader");
    expect(host.querySelectorAll("input")).toHaveLength(1);
    await click("[data-codehub-login] button");
    expect(JSON.parse(call.mock.calls[1]![1].body)).toMatchObject({ site, username: "reader", revision: "bound", action: "login" });
    expect(host.textContent).toContain(t("codehub.error.mfa_required"));
    expect(host.textContent).not.toContain(t("codehub.error.unavailable"));
    expect(host.textContent).not.toContain("SENSITIVE");
    expect(host.querySelector("details")?.textContent).toContain("1.4.1");
    await click("[data-codehub-login] button");
    expect(host.querySelector("[data-codehub-login]")).toBeNull();
    expect(host.textContent).not.toContain(t("codehub.error.mfa_required"));
  } finally { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); }
});
