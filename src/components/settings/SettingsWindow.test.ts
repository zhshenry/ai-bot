import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { AppSettingsSection } from "@/state/store";
import type { Switch } from "../SettingsPrimitives";

const fixture = vi.hoisted(() => ({
  section: "overview" as AppSettingsSection,
  admin: true as boolean | null,
  config: {} as Record<string, unknown>,
  dispatch: vi.fn(),
  switches: [] as Array<{ "aria-labelledby"?: string; checked: boolean; onClick?: (event: never) => void }>,
}));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: vi.fn(() => new Promise(() => {})),
  useStore: () => ({ state: { appSettingsSection: fixture.section, appSettingsPhonePairing: 0, appSettingsCloudLink: 0, instances: [], bots: [], config: { rooms: { turnTimeoutMinutes: 5 }, ...fixture.config }, activeView: "chat" }, dispatch: fixture.dispatch }),
}));

vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => fixture.admin }));
vi.mock("../DesktopCapabilities", () => ({ useDesktopCapabilities: () => ({ capabilities: { host: { platform: "win32" } } }), windowFramed: () => false }));
vi.mock("../SettingsPrimitives", async (importOriginal) => {
  const original = await importOriginal<typeof import("../SettingsPrimitives")>();
  return { ...original, Switch: (props: ComponentProps<typeof Switch>) => { fixture.switches.push(props as never); return createElement(original.Switch, props); } };
});

import { SettingsModal } from "../SettingsModal";

const COMPANION = { state: () => new Promise(() => {}) };
const desktopHere = (extra: Record<string, unknown> = {}) => ({ ogb: { platform: "win32", companion: COMPANION, environments: { state: () => new Promise(() => {}) }, ...extra } });

beforeEach(() => {
  vi.clearAllMocks();
  fixture.section = "overview";
  fixture.admin = true;
  fixture.config = {};
  fixture.switches = [];
  vi.stubGlobal("window", desktopHere());
  vi.stubGlobal("document", { documentElement: { dataset: {} } });
  vi.stubGlobal("location", { host: "studio.example.com" });
  setLocale("en");
});
afterEach(() => { vi.unstubAllGlobals(); setLocale("en"); });

const render = (section: AppSettingsSection = fixture.section) => { fixture.section = section; return renderToStaticMarkup(createElement(SettingsModal)); };
const navPages = (html: string) => [...html.matchAll(/data-settings-page="([a-z]+)"/g)].map((match) => match[1]);

describe("consolidated Settings window", () => {
  it("renders eleven uniform navigation rows", () => {
    expect(navPages(render("app"))).toEqual(["app", "appearance", "island", "shortcuts", "ai", "im", "bots", "desktops", "data", "vault", "about"]);
  });
  it("moves the island controls out of Appearance into their own page", () => {
    vi.stubGlobal("window", desktopHere({ island: {} }));
    expect(render("appearance")).not.toContain('data-settings-block="island"');
    for (const section of ["island", "islandSettings"] as const) {
      const html = render(section);
      expect(html).toContain('data-settings-page-body="island"');
      expect(html).toContain('data-settings-block="island"');
      expect(html).not.toContain('data-settings-block="look"');
    }
  });
  it("omits the frame switch and empty layout disclosure while keeping appearance controls", () => {
    const html = render("appearance");
    expect(html).not.toContain('data-window-frame-switch');
    expect(html).not.toContain('data-settings-block="appearance"');
    expect(html).not.toContain("More layout settings");
    expect(html).toContain('data-settings-block="look"');
    expect(html).toContain('data-settings-block="chat"');
  });
  it("redirects old device links to runtime status with no pairing controls", () => {
    const html = render("devices");
    expect(html).toContain('data-settings-page-open="desktops"');
    expect(html).toContain('data-glance="cli"');
    expect(html).not.toContain('data-add-device');
    expect(html).not.toContain('data-device-row');
  });
  it("keeps personal and device settings in General", () => {
    const html = render("app");
    expect(html).toContain('data-settings-block="you"');
    expect(html).toContain('data-settings-block="preferences"');
    expect(html).toContain('data-settings-block="typing"');
    expect(html).not.toContain('data-settings-block="help"');
    expect(html).not.toContain('data-settings-block="updates"');
  });
  it("moves help and application updates into About", () => {
    const html = render("about");
    expect(html).toContain('data-settings-page-open="about"');
    expect(html).toContain('data-settings-block="help"');
    expect(html).toContain('data-settings-block="updates"');
    expect(html).toContain('Preview diagnostics, send feedback and check its progress.');
    expect(html.slice(html.indexOf('data-settings-page-body="about"'))).not.toContain('Keyboard shortcuts');
    expect(html).toContain('data-about-app=');
    expect(html).toMatch(/<h3[^>]*>AI Bot<\/h3>/);
    expect(html).toContain('data-about-links="true"');
    expect(html).not.toContain('Replay welcome tour');
    expect(html).not.toContain('Replay app tour');
    expect(html).not.toContain('discord.gg');
  });
  it("shows keyboard shortcuts as a Settings page with no second dialog", () => {
    const html = render("shortcuts");
    expect(html).toContain('data-settings-page-body="shortcuts"');
    expect(html).toContain('aria-label="Search shortcuts"');
    expect(html).toContain('data-shortcut-id="send-message"');
    expect(html).not.toContain('<dialog');
  });
  it("separates routine backup from collapsed one-time migration", () => {
    const html = render("data");
    expect(html).toContain('data-settings-block="backups"');
    expect(html).toContain('data-settings-block="bring-in"');
    expect(html).not.toContain('company-backups');
  });
  it("removes obsolete global Bot defaults while preserving runtime limits", () => {
    const html = render("bots");
    expect(html).not.toContain('data-settings-block="new-bots"');
    expect(html).not.toContain('data-settings-block="keep-warm"');
    expect(html).not.toContain('data-profile-settings-link');
    expect(html).toContain('data-settings-block="limits"');
  });
  it("falls back safely for billing links and respects team permissions", () => {
    expect(render("plan")).toContain('data-settings-page-open="app"');
    fixture.config = { team: { name: "Team" } }; fixture.admin = false;
    expect(navPages(render("ai"))).not.toContain("ai");
  });
});
