import { useState } from "react";
import { t } from "@/lib/i18n";
import { api } from "@/state/store";
import { Card, SettingsGroup } from "../../SettingsPrimitives";
import { DisplayNameSetting } from "../../DisplayNameSetting";
import { ProfileFields } from "../../ProfileSettings";
import { OrganizationSettings } from "../../OrganizationSettings";
import { SignOutConfirm } from "../SignOutConfirm";
import { useYou } from "../account-summary";
import { useSettingsShell } from "../settings-shell";

export function AccountPage() {
  const { ctx, place } = useSettingsShell();
  const { session } = useYou();
  const [signingOut, setSigningOut] = useState(false);
  return <>
    <SettingsGroup block="you" label={t("settings.account.nameRow")}>
      <Card><ProfileFields includeRules={false} /><DisplayNameSetting /></Card>
    </SettingsGroup>
    {ctx.organization && <SettingsGroup label={t("settings.section.organization")} block="organization"><OrganizationSettings simple={!true} /></SettingsGroup>}
    {!ctx.desktop && session?.kind === "session" && <SettingsGroup>
      <button type="button" data-danger="" className="settings-quiet cursor-pointer" onClick={() => setSigningOut(true)}>{t("settings.account.signOutShort")}</button>
      {signingOut && <SignOutConfirm browser here={place.name} onConfirm={() => api("/api/auth/logout", { method: "POST" }).finally(() => location.reload())} onClose={() => setSigningOut(false)} />}
    </SettingsGroup>}
  </>;
}
