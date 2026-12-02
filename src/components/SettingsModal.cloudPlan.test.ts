import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppSettingsSection } from "@/state/store";
import { SettingsModal } from "./SettingsModal";

const fixture = vi.hoisted(() => ({ section: "cloudAccount" as AppSettingsSection, config: undefined as { cloudHome?: boolean } | undefined }));

vi.mock("./DesktopCapabilities", () => ({ useDesktopCapabilities: () => ({ capabilities: {} }) }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: vi.fn(),
  useStore: () => ({ state: { appSettingsSection: fixture.section, config: fixture.config, instances: [], bots: [], appSettingsCloudLink: 0 }, dispatch: vi.fn() }),
}));
vi.mock("./settings/pages/SettingsPageBody", () => ({ SettingsPageBody: ({ page }: { page: string }) => `SETTINGS_BODY_${page}` }));

const plan = { state: vi.fn(), manage: vi.fn() };
beforeEach(() => {
  vi.clearAllMocks();
  fixture.section = "cloudAccount"; fixture.config = undefined;
  vi.stubGlobal("document", { documentElement: { dataset: {} } });
});
afterEach(() => { vi.unstubAllGlobals(); });
const render = () => renderToStaticMarkup(createElement(SettingsModal));

describe("retired cloud account links", () => {
  const reachable = 'data-settings-page="plan"';
  it("opens General and keeps the billing page unavailable on a server", () => {
    vi.stubGlobal("window", { ogb: { cloudPlan: plan } });
    const html = render();
    expect(html).toContain('data-settings-page-open="app"');
    expect(html).toContain("SETTINGS_BODY_app"); expect(html).not.toContain(reachable);
  });
  it("opens General on a personal Cloud without restoring its old plan", () => {
    vi.stubGlobal("window", { ogb: { cloudPlan: plan } });
    fixture.config = { cloudHome: true };
    const html = render();
    expect(html).toContain("SETTINGS_BODY_app"); expect(html).not.toContain(reachable);
    expect(html).toContain('data-settings-page-open="app"');
    expect(plan.state).not.toHaveBeenCalled();
  });
  it("ignores an old desktop billing bridge and opens General", () => {
    vi.stubGlobal("window", { ogb: { cloudAccount: {}, cloudPlan: plan } });
    const html = render();
    expect(html).toContain("SETTINGS_BODY_app");
    expect(html).not.toContain(reachable);
    expect(plan.state).not.toHaveBeenCalled();
    expect(plan.manage).not.toHaveBeenCalled();
  });
});
