

import type { SettingsPageId } from "../settings-index";
import { IslandSettings } from "../../island/IslandSettings";
import { AboutPage, AppPage, AppearancePage } from "./AppPages";
import { DataPage, VaultPage } from "./DataPages";
import { AiPage, BotsPage, DesktopsPage } from "./PlacePages";
import { ShortcutsPage } from "./ShortcutsPage";
import { TokenUsagePage } from "./TokenUsagePage";
import { BetaPage } from "./BetaPage";

import { ImChannelsPage } from "./ImChannelsPage";

const PAGES: Record<SettingsPageId, () => React.ReactNode> = {
  app: AppPage, appearance: AppearancePage, island: IslandSettings, shortcuts: ShortcutsPage, ai: AiPage, usage: TokenUsagePage, im: ImChannelsPage, bots: BotsPage,
  desktops: DesktopsPage, data: DataPage, vault: VaultPage, beta: BetaPage, about: AboutPage,
};

export function SettingsPageBody({ page }: { page: SettingsPageId }) {
  const Page = PAGES[page];
  return <Page />;
}
