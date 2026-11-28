import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { WINDOW_PREFS } from "../../shared/app-settings.ts";

const root = new URL("../../", import.meta.url);
const read = (file: string) => readFileSync(new URL(file, root), "utf8");

describe("retired upstream usage analytics", () => {
  it("ships no PostHog dependency or project key in the runtime entry points", () => {
    expect(JSON.parse(read("package.json")).dependencies).not.toHaveProperty("posthog-js");
    expect(read("pnpm-lock.yaml")).not.toMatch(/posthog-js|@posthog\//);
    for (const file of ["src/App.tsx", "src/components/settings/pages/AppPages.tsx", "electron/main.mjs", "electron/preload.cjs", "electron/desktop-prefs.mjs"]) {
      expect(read(file), file).not.toMatch(/posthog|phc_|launchAnalytics|desktop-analytics|initAnalytics|analyticsEnabled|AnalyticsRow|useUsageSnapshot|useAppLoadSignal/);
    }
  });

  it("has no event collectors or analytics setting for old links or app_settings to reactivate", () => {
    for (const file of ["src/lib/analytics.ts", "src/lib/product-events.ts", "src/lib/analytics-allowlist.ts", "src/lib/usage-snapshot.ts", "src/lib/connect-ai-events.ts", "electron/launch-analytics.mjs", "src/components/AnalyticsRow.tsx"]) {
      expect(existsSync(new URL(file, root)), file).toBe(false);
    }
    expect(WINDOW_PREFS).not.toHaveProperty("general.analytics");
    expect(read("src/components/settings/settings-index.ts")).not.toContain('id: "analytics"');
    expect(read("shared/settings-places.ts")).not.toContain('"id":"analytics"');
  });

  it("keeps the app and documentation site's analytics policy consistent", () => {
    const docs = read("docs/analytics.md").replace(/\r\n/g, "\n");
    const site = read("apps/docs/content/docs/security/analytics.mdx").replace(/\r\n/g, "\n");
    expect(site.slice(site.indexOf("\n---\n", 3) + 5)).toBe(docs.slice(docs.indexOf("\n") + 1));
  });
});
