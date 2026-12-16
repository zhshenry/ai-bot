import type { LocaleKey } from "@/locales";
import type { BotSettingsSection } from "@/state/store";

export const PANEL_TABS = ["activity", "library", "computer", "settings"] as const;
export type PanelTab = (typeof PANEL_TABS)[number];

export const TAB_LABEL: Record<PanelTab, LocaleKey> = {
  activity: "botPanel.tab.details",
  settings: "botPanel.section.settings",
  library: "botPanel.tab.library",
  computer: "botPanel.tab.computer",
};

export type PageId =
  | "settings" | "where"
  | "setup" | "model" | "instructions" | "approvals" | "always" | "routines" | "apps"
  | "memory" | "skills" | "execution"
  | "browser" | "folder" | "android"
  | "voice" | "blurb" | "team" | "chiefteams" | "mcp" | "tools" | "webhooks" | "visibility" | "slack"
  | "overview" | "prompt" | "history" | "reply" | "more";

/** The pages Simple mode draws; a link to any other page lands where its section does. */
export const PANEL_PAGES = ["settings", "model", "approvals", "reply", "more", "routines", "visibility", "memory", "skills", "folder", "execution", "browser", "where"] as const satisfies readonly PageId[];
export type PanelPageId = (typeof PANEL_PAGES)[number];

export function isPanelPage(page: PageId): page is PanelPageId {
  return (PANEL_PAGES as readonly PageId[]).includes(page);
}

export interface PageMeta {
  title: LocaleKey;
  home: PanelTab;
  intro?: LocaleKey;
}

export const PAGES: Record<PageId, PageMeta> = {
  settings: { title: "botPanel.page.settings", home: "settings" },
  where: { title: "computer.simple.whereWorks", home: "computer" },
  setup: { title: "botSetup.ideas", home: "settings" },
  model: { title: "model.simple.model", home: "settings" },
  instructions: { title: "botSettings.simple.instructions", home: "settings" },
  approvals: { title: "botSettings.simple.permissions", home: "settings" },
  reply: { title: "botSettings.replyStyle.title", home: "settings" },
  more: { title: "botPanel.moreSettings", home: "settings" },
  routines: { title: "botSettings.simple.routines", home: "activity" },
  apps: { title: "botPanel.appsRow", home: "settings", intro: "botPanel.apps.intro" },
  memory: { title: "botPanel.memoryRow", home: "settings" },
  execution: { title: "execution.title", home: "settings" },
  skills: { title: "botSettings.simple.skills", home: "settings", intro: "botSettings.simple.skillsHint" },
  browser: { title: "settings.sites.title", home: "computer" },
  folder: { title: "computer.files.folder", home: "settings" },
  android: { title: "botPanel.page.android", home: "computer" },
  voice: { title: "botPanel.page.voice", home: "settings" },
  blurb: { title: "botPanel.page.blurb", home: "settings" },
  team: { title: "botPanel.page.team", home: "settings" },
  chiefteams: { title: "botPanel.page.chiefTeams", home: "settings" },
  mcp: { title: "connectors.tab.mcp", home: "settings" },
  tools: { title: "botAccess.tools.title", home: "settings" },
  webhooks: { title: "botPanel.page.webhooks", home: "settings" },
  always: { title: "botPanel.page.always", home: "settings" },
  visibility: { title: "botSettings.visibility.title", home: "settings" },
  slack: { title: "botPanel.page.slack", home: "settings" },
  overview: { title: "botPanel.tab.details", home: "activity" },
  prompt: { title: "botPanel.page.prompt", home: "settings" },
  history: { title: "botPanel.page.history", home: "settings" },
};

export const PAGE_IDS = Object.keys(PAGES) as PageId[];

export interface PanelTarget {
  tab: PanelTab;
  page?: PanelPageId;
  anchor?: string;
  /** Opens the Instructions editor in place on the Bot settings page. */
  editInstructions?: boolean;
}

const SECTION_TARGET: Record<BotSettingsSection, PanelTarget> = {
  overview: { tab: "activity" },
  identity: { tab: "settings" },
  slack: { tab: "settings", page: "more" },
  soul: { tab: "settings", anchor: "instructions", editInstructions: true },
  skills: { tab: "settings", page: "skills" },
  memory: { tab: "settings", page: "memory" },
  library: { tab: "library" },
  routines: { tab: "activity", anchor: "routines" },
  access: { tab: "computer" },
  model: { tab: "settings", page: "model" },
  permissions: { tab: "settings", page: "approvals" },
  voice: { tab: "settings", page: "more" },
  visibility: { tab: "settings", page: "visibility" },
  history: { tab: "settings", page: "more" },
  usage: { tab: "settings" },
};

export function sectionTarget(section: BotSettingsSection): PanelTarget {
  return SECTION_TARGET[section];
}
