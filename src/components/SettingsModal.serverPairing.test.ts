import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppSettingsSection } from "@/state/store";
import { SettingsModal } from "./SettingsModal";

const fixture = vi.hoisted(() => ({ section: "companion" as AppSettingsSection, config: undefined as { cloudHome?: boolean } | undefined, phonePairing: 0 }));

vi.mock("./DesktopCapabilities", () => ({ useDesktopCapabilities: () => ({ capabilities: {} }) }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));

vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: vi.fn(),
  useStore: () => ({ state: { appSettingsSection: fixture.section, config: fixture.config, appSettingsPhonePairing: fixture.phonePairing, instances: [], bots: [] }, dispatch: vi.fn() }),
}));
vi.mock("./settings/pages/SettingsPageBody", () => ({ SettingsPageBody: ({ page }: { page: string }) => `SETTINGS_BODY_${page}` }));

beforeEach(() => {
  vi.clearAllMocks();
  fixture.section = "companion";
  fixture.config = undefined;
  fixture.phonePairing = 0;
  vi.stubGlobal("document", { documentElement: { dataset: {} } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const render = () => renderToStaticMarkup(createElement(SettingsModal));

describe("retired phone and device settings links", () => {
  it("opens Runtime environments from a browser without a pairing page", () => {
    vi.stubGlobal("window", {});
    const html = render();
    expect(html).toContain('data-settings-page-open="desktops"');
    expect(html).toContain("SETTINGS_BODY_desktops");
    expect(html).not.toContain('data-settings-page="devices"');
  });

  it("opens Runtime environments in the desktop app regardless of an old pairing counter", () => {
    fixture.phonePairing = 3;
    vi.stubGlobal("window", { ogb: { companion: {} } });
    expect(render()).toContain("SETTINGS_BODY_desktops");
    vi.stubGlobal("window", { ogb: {} });
    expect(render()).toContain("SETTINGS_BODY_desktops");
  });

  it("keeps an old remote-client flag from restoring a separate device page", () => {
    vi.stubGlobal("window", { ogb: { remoteClient: { active: true } } });
    const html = render();
    expect(html).toContain('data-settings-page-open="app"');
    expect(html).not.toContain("SETTINGS_BODY_desktops");
    expect(html).not.toContain('data-settings-page="devices"');
  });

  it("on an AI Bot Cloud home, which is personal, offers no People section to invite anyone", () => {
    vi.stubGlobal("window", {});
    expect(render()).not.toContain(">People<");
    fixture.config = { cloudHome: true };
    const html = render();
    expect(html).toContain("SETTINGS_BODY_desktops");
    expect(html).not.toContain(">People<");
  });

  it("uses the Runtime environments navigation label in the app and browser", () => {
    vi.stubGlobal("window", { ogb: { companion: {} } });
    expect(render()).toContain(">Runtime environments<");
    vi.stubGlobal("window", {});
    const html = render();
    expect(html).toContain(">Runtime environments<");
    expect(html).not.toContain("Phone &amp; devices");
    expect(html).not.toContain("This server");
  });
});
