import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

const fixture = vi.hoisted(() => ({ config: undefined as import("@/state/store").ConfigStatus | undefined }));
vi.mock("./DesktopCapabilities", () => ({ useDesktopCapabilities: () => ({ capabilities: {} }) }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: vi.fn(),
  useStore: () => ({ state: { appSettingsSection: "connections", instances: [], config: fixture.config }, dispatch: vi.fn() }),
}));

beforeEach(() => {
  fixture.config = undefined;
  vi.stubGlobal("window", {});
  vi.stubGlobal("document", { documentElement: { dataset: {} } });
  setLocale("en");
});

afterEach(() => {
  vi.unstubAllGlobals();
  setLocale("en");
});

describe("Settings → AI → Model connections", () => {
  it.each(["router", "OpenRouter", "base URL", "API key", "OpenAI", "Anthropic", "Groq"])("is found by searching for %s", async (typed) => {
    const { fullContext, searchSettings } = await import("./settings/settings-index");
    const { t } = await import("@/lib/i18n");
    const hits = searchSettings(typed, fullContext(), (entry) => t(entry.labelKey), (page) => t(page.labelKey));
    expect(hits.some((hit) => hit.entry.page === "ai" && hit.entry.anchor === "providers")).toBe(true);
  });

  it("shows the current model connection editor without the retired OpenCode sign-in instructions", async () => {
    const { SettingsModal } = await import("./SettingsModal");
    const html = renderToStaticMarkup(createElement(SettingsModal));
    expect(html).toContain("Model connections");
    expect(html).toContain("Add connection");
    expect(html).not.toContain("opencode auth login");
  });

  it("does not mount a second provider-key editor alongside the model connections", async () => {
    const { SettingsModal } = await import("./SettingsModal");
    const html = renderToStaticMarkup(createElement(SettingsModal));
    expect(html).toContain('data-settings-block="pi-model-connections"');
    expect(html).not.toContain('data-api-key-row="opencodeGo"');
    expect(html).not.toContain("data-opencode-provider-keys");
  });

  it("keeps Cloud configuration on model connections without reviving a CLI login or key editor", async () => {
    const { configStatusFromFrame } = await import("@/state/store");
    fixture.config = configStatusFromFrame({
      connectedApps: { configured: false },
      box: { configured: false },
      vps: { configured: false, sshAlias: "" },
      rooms: { turnTimeoutMinutes: 10 },
      mcp: { callTimeoutMinutes: 10 },
      localVm: { mode: "shared", maxInstances: 1 },
      cloudHome: true,
    });
    const { SettingsModal } = await import("./SettingsModal");
    const html = renderToStaticMarkup(createElement(SettingsModal));
    expect(html).toContain("Model connections");
    expect(html).not.toContain("opencode auth login");
    expect(html).not.toContain("More providers for OpenCode bots");
    expect(html).not.toContain("Keys for other OpenCode providers");
  });
});
