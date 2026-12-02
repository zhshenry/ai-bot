
import { ExternalLink } from "lucide-react";

import { APP_REPOSITORY, DOCS_URL, LICENSE_URL, RELEASES_URL, appVersion, openExternalLink, platformLabel } from "@/lib/app-links";
import { productName } from "@/lib/brand";
import { t } from "@/lib/i18n";
import { useOtherServerName } from "@/lib/other-server";
import { SettingsGroup, SettingsRows } from "./SettingsPrimitives";

/** The app's own version first; `server` (useOtherServerName: set only when the app's window shows another server) adds a
 * line naming it with the version its page runs. A browser, or an app too old to say, keeps the page's version on one line. */
export function aboutVersionLines({ app, bundle, platform, server }: {
  app?: { version: string } | null;
  bundle: string;
  platform: string | null;
  server: string | null;
}): string[] {
  const line = (version: string) => `${t("about.version", { version })}${platform ? ` · ${platform}` : ""}`;
  if (!app?.version) return [line(bundle)];
  return server ? [line(app.version), t("about.connectedTo", { name: server, version: bundle })] : [line(app.version)];
}

export function AboutAppInfo() {
  const server = useOtherServerName();
  const [version, connected] = aboutVersionLines({ app: window.ogb?.app, bundle: appVersion(), platform: platformLabel(window.ogb?.platform), server });

  return (
    <SettingsGroup block="about">
      <SettingsRows>
        <div data-about-app className="p-4">
          <div className="flex min-w-0 items-start gap-4">
            <img src="/app-icon.svg" alt="" width={48} height={48} className="size-12 shrink-0" />
            <div className="flex min-w-0 flex-col gap-1">
              <h3 className="text-[17px] font-semibold leading-6 text-ink">{productName()}</h3>
              <p className="text-[13px] leading-[18px] text-ink-secondary">{version}</p>
              {connected && <p className="text-[13px] leading-[18px] text-ink-secondary">{connected}</p>}
              <p className="text-[13px] leading-[18px] text-ink-secondary">{t("about.tagline", { app: productName() })}</p>
            </div>
          </div>
          <div data-about-links className="mt-4 flex flex-wrap gap-2">
            <AboutLink href={APP_REPOSITORY} label="GitHub" />
            <AboutLink href={DOCS_URL} label={t("about.docs")} />
            <AboutLink href={RELEASES_URL} label={t("about.releases")} />
            <AboutLink href={LICENSE_URL} label={t("about.license")} />
          </div>
        </div>
      </SettingsRows>
    </SettingsGroup>
  );
}

function AboutLink({ href, label }: { href: string; label: string }) {
  return (
    <button
      type="button"
      onClick={() => void openExternalLink(href)}
      className="ui-button gap-1"
    >
      {label}<ExternalLink size={12} aria-hidden="true" />
    </button>
  );
}
