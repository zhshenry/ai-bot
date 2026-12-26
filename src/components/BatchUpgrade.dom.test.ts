// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, ApiError } from "@/state/api";
import { t } from "@/lib/i18n";
import { useBatchUpgrade, type UpgradeTarget } from "./BatchUpgrade";

vi.mock("@/state/api", async original => ({ ...await original<typeof import("@/state/api")>(), api: vi.fn() }));
const record = vi.fn(), refresh = vi.fn();
const old: UpgradeTarget = { name: "CodeAI", id: "codeai-desktop", product: "codeai", version: "1.2.0" };
const cli: UpgradeTarget = { name: "Codex", id: "codex", product: "codex", version: "1.2.0", current: "1.1.0" };
const desktop: UpgradeTarget = { ...cli, name: "Codex Desktop", id: "codex-desktop" };
const dynamic: UpgradeTarget = { ...cli, id: "enterprise:orders", product: "orders", name: "Orders", digest: "sample", reauthorize: true };
let host: HTMLElement, root: Root;
let busy: boolean, failed: boolean;
let requests: { id: string; action: string; token?: string; approveAdded?: boolean; expectedVersion?: string | null }[];
function Fixture({ targets }: { targets: UpgradeTarget[] }) {
  const batch = useBatchUpgrade(targets, record, refresh);
  return createElement("div", null, batch.button, batch.dialog);
}
const draw = async (...targets: UpgradeTarget[]) => act(async () => root.render(createElement(Fixture, { targets })));
const click = async (selector: string) => act(async () => document.querySelector<HTMLElement>(selector)!.click());
const trigger = "[data-batch-upgrade]";
const confirm = "[data-upgrade-confirm]";
const dismiss = "[data-upgrade-dialog] header button";
const installs = () => requests.filter(r => r.action === "install");

beforeEach(() => {
  vi.clearAllMocks();
  busy = failed = false;
  requests = [];
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  vi.mocked(api).mockImplementation(async (url, init) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    const id = body.key ?? url.split("/")[3];
    if (body.action) requests.push({ id, ...body });
    if (body.action === "prepare") return { version: old.version, bytes: 20, token: "plan-" + id, permissions: ["read"],
      addedPermissions: ["write"], changes: "", source: "fixture", dependencies: [] };
    if (body.action === "install") {
      if (id === old.id && failed) throw new ApiError("Unavailable", 409, { problem: "timeout" });
      return { installed: { version: old.version, enabled: true } };
    }
    return { configured: true, inUse: busy && id === old.id,
      installed: id === old.id ? undefined : { version: cli.current, enabled: true } };
  });
});
afterEach(async () => {
  vi.useRealTimers();
  if (document.querySelector(dismiss)) await click(dismiss);
  await act(async () => root.unmount());
  host.remove();
});

it("counts products, releases cancelled plans and honors an individual source and its permission choice", async () => {
  await draw(cli, desktop, old);
  expect(host.textContent).toContain(t("package.batch", { count: 2 }));
  await click(trigger);
  expect(requests.map(r => r.expectedVersion)).toEqual([cli.current, desktop.current, null]);
  expect(installs()).toEqual([]);
  await click(dismiss);
  expect(requests.filter(r => r.action === "cancel")).toHaveLength(3);
  await click(trigger);
  await click('[data-upgrade-id="codex-desktop"] input');
  await click('[data-upgrade-id="codex"] input:not(:checked)');
  await click(confirm);
  expect(installs()).toEqual([
    { id: cli.id, token: "plan-codex", action: "install", approveAdded: true },
    { id: old.id, token: "plan-codeai-desktop", action: "install" },
  ]);
  expect(record).toHaveBeenCalledTimes(2);
});

it("does not grant new access by default and prepares only failed rows again before retry", async () => {
  failed = true;
  await draw(old, cli, dynamic);
  await click(trigger);
  expect(document.querySelector<HTMLInputElement>('[data-upgrade-id="enterprise:orders"] input')?.checked).toBe(false);
  await click(confirm);
  expect(installs().map(r => r.id)).toEqual([old.id, cli.id]);
  expect(installs().some(r => r.approveAdded)).toBe(false);
  expect(document.body.textContent).toContain(t("package.problem.timeout"));
  failed = false;
  await click("[data-upgrade-retry]");
  expect(installs()).toHaveLength(2);
  expect(document.querySelectorAll("[data-upgrade-id]")).toHaveLength(1);
  await click(confirm);
  expect(installs().map(r => r.id)).toEqual([old.id, cli.id, old.id]);
});

it("leaves a disconnected legacy source untouched and requires opt-in for a new dynamic grant", async () => {
  await draw(old, dynamic);
  await click(trigger);
  await click('[data-upgrade-id="enterprise:orders"] input');
  await draw(dynamic);
  await click(confirm);
  expect(installs()).toMatchObject([{ id: dynamic.id, token: "plan-enterprise:orders", digest: "sample", reauthorize: true }]);
  expect(document.body.textContent).toContain(t("package.batchChanged"));
});

it("uses verified changes rather than estimated reauthorization for managed batch upgrades", async () => {
  const skill = { ...dynamic, id: "enterprise:guide", name: "Guide", reauthorize: false };
  await draw(dynamic, skill);
  vi.mocked(api)
    .mockResolvedValueOnce({ token: "safe", version: dynamic.version, bytes: 10, changes: "", reauthorize: false, addedCapabilities: [] })
    .mockResolvedValueOnce({ token: "changed", version: skill.version, bytes: 20, changes: "", reauthorize: true, addedCapabilities: ["Read invoices"] });
  await click(trigger);
  expect(document.querySelector<HTMLInputElement>('[data-upgrade-id="enterprise:orders"] input')?.checked).toBe(true);
  expect(document.querySelector<HTMLInputElement>('[data-upgrade-id="enterprise:guide"] input')?.checked).toBe(false);
  expect(document.body.textContent).toContain("Read invoices");
  await click(confirm);
  expect(installs()).toMatchObject([{ id: dynamic.id, token: "safe", reauthorize: false }]);
});

it("continues other sources and survives closing the panel while a task is using the first connector", async () => {
  vi.useFakeTimers();
  busy = true;
  await draw(old, cli);
  await click(trigger);
  await click(confirm);
  expect(installs().map(r => r.id)).toEqual([cli.id]);
  expect(document.body.textContent).toContain(t("package.batchWaiting"));
  await click(dismiss);
  await act(async () => root.render(null));
  busy = false;
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  await draw(old, cli);
  expect(installs().map(r => r.id)).toEqual([cli.id, old.id]);
  expect(host.textContent).toContain(t("package.batchDone", { count: 2 }));
  await click(trigger);
});
