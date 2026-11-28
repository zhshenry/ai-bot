

import type { SettingsPageId } from "../settings-index";
import { AppPage, AppearancePage } from "./AppPages";
import { DataPage, VaultPage } from "./DataPages";
import { AiPage, BotsPage, DesktopsPage } from "./PlacePages";

const PAGES: Record<SettingsPageId, () => React.ReactNode> = {
  app: AppPage, appearance: AppearancePage, ai: AiPage, bots: BotsPage,
  desktops: DesktopsPage, data: DataPage, vault: VaultPage,
};

export function SettingsPageBody({ page }: { page: SettingsPageId }) {
  const Page = PAGES[page];
  return <Page />;
}
