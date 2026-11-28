

import { t } from "@/lib/i18n";
import { useState } from "react";
import { CredentialRecoverySettings } from "../../CredentialRecoverySettings";
import { ActivitySection } from "../../ActivitySection";
import { AdminOnly } from "../../AdminOnly";
import { AttachmentStorageSettings } from "../../AttachmentStorageSettings";
import { AccessOverview } from "../../bot-access/AccessOverview";
import { ImportSettings } from "../../ImportSettings";
import { PeopleSection } from "../../PeopleSection";
import { SettingsGroup, SettingsRows } from "../../SettingsPrimitives";
import { ThreadCleanupSettings } from "../../ThreadCleanupSettings";
import { VaultSettings } from "../../VaultSettings";
import { WorkspaceBackupSettings } from "../../WorkspaceBackupSettings";
import { WorkspacesSection } from "../../WorkspacesSection";
import { StoragePage } from "./StoragePage";
import { AdvancedSection, AdvancedPagePart } from "../AdvancedSection";
import { useSettingsShell } from "../settings-shell";

export function VaultPage() {
  const [revision, setRevision] = useState(0);
  return <div data-settings-block="saved" className="flex min-w-0 flex-col gap-[var(--settings-section-gap,24px)]"><VaultSettings key={revision} /><CredentialRecoverySettings onRestored={() => setRevision(value => value + 1)} /></div>;
}

export function ImportExportPage() {
  return <AdminOnly>
    <WorkspaceBackupSettings layout={({ importRow, exportRow }) => <>
      <SettingsGroup label={t("settings.data.daily")} block="backups"><SettingsRows>{exportRow}{importRow}</SettingsRows></SettingsGroup>
      <AdvancedSection anchor="bring-in" also={["grok-move"]} label={t("settings.data.migration")}>
        <SettingsGroup label={t("settings.data.migration")} block="bring-in" footnote={t("settings.data.migrationLine")}><ImportSettings /></SettingsGroup>
      </AdvancedSection>
    </>} />
  </AdminOnly>;
}

export function DataPage() {
  const { ctx } = useSettingsShell();
  return <>
    <AdvancedPagePart anchor="storage"><SettingsGroup label={t("settings.data.storage")} block="storage">
      <SettingsRows><AttachmentStorageSettings /></SettingsRows>
    </SettingsGroup></AdvancedPagePart>
    <ThreadCleanupSettings />
    {ctx.storage && <StoragePage />}
    <ImportExportPage />
    {!ctx.desktop && ctx.admin && <AdvancedPagePart anchor="activity"><ActivitySection /></AdvancedPagePart>}
  </>;
}

export function PeoplePage() {
  const { ctx } = useSettingsShell();
  return <>
    {!ctx.desktop && !ctx.cloud && <SettingsGroup label={t("settings.people.members")} block="members"><PeopleSection /></SettingsGroup>}
    {ctx.team && <SettingsGroup label={t("settings.section.botAccess")} block="bot-access"
      footnote={!ctx.desktop ? t("settings.people.activityIn") : undefined}><AccessOverview /></SettingsGroup>}
  </>;
}

export function InstallationsPage() {
  return <WorkspacesSection />;
}
