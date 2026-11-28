// The trap is module scope: the page list is built once at import time, so it holds keys, and a label resolved there
// would keep the boot language.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { setLocale } from "@/lib/i18n";
import { en, locales, loadLocalePack } from "@/locales";
import { StoreProvider } from "@/state/store";

// No DOM here: the screen only asks whether the desktop bridge is there, so an empty window answers as a browser tab
// does.
beforeAll(() => {
  (globalThis as { window?: unknown }).window ??= {};
  // The skin picker reads the attribute main.tsx stamps before first paint.
  (globalThis as { document?: unknown }).document ??= { documentElement: { dataset: {} } };
});

// Analytics (mocked below) boots PostHog on import, which wants a real browser.

async function renderSettings(): Promise<string> {
  const { SettingsModal } = await import("./SettingsModal");
  return renderToStaticMarkup(createElement(StoreProvider, null, createElement(SettingsModal)));
}

afterEach(() => {
  setLocale("en");
});

describe("Settings in another language", () => {
  const NAV = ["settings.page.general", "settings.section.appearance", "settings.group.ai", "settings.page.botRules",
    "settings.page.runtime", "settings.page.dataBackup", "settings.section.vault"] as const;

  it("renders in the language the picker selected, and re-renders in the next one", async () => {
    for (const locale of ["en", "zh"] as const) {
      await loadLocalePack(locale);
      setLocale(locale);
      const html = await renderSettings();
      for (const key of NAV) {
        expect(locales[locale][key], `${locale} ${key}`).toBeTruthy();
        expect(html, `${locale} ${key}`).toContain(locales[locale][key]!.replaceAll("&", "&amp;"));
      }
    }
  });

  it("stays English when no language is picked", async () => {
    setLocale("en");
    const html = await renderSettings();
    for (const key of NAV) expect(html, key).toContain(en[key].replaceAll("&", "&amp;"));
  });

  it("has no page picker of its own: the nav is the list, and the dialog keeps its name", async () => {
    const html = await renderSettings();
    expect(html.match(/<nav[\s\S]*?<\/nav>/)?.[0]).not.toContain("<select");
    expect(html).toMatch(/<nav[^>]*aria-label="Settings"/);
    expect(html).toContain('id="app-settings-title" class="sr-only"');
  });
});
