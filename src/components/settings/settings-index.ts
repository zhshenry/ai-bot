
import { Archive, Bot, ChartNoAxesColumn, FlaskConical, Info, Keyboard, LockKeyhole, Monitor, Palette, PanelTop, Sliders, Sparkles, type LucideIcon } from "lucide-react";
import type { LocaleKey } from "@/locales";
import type { AppSettingsSection, SettingsPageId } from "@/state/store";

export type { SettingsPageId };
export type SettingsOwner = "place" | "account" | "app";

/** What this page can show, read once per render from the bridge, the server's config and the session. */
export interface SettingsContext {
  /** the desktop app's own window (any place in it), not a browser tab */
  desktop: boolean;
  /** this computer's own page */
  here: boolean;
  /** main says this page is the app's home (home:page): This computer's page, or My Cloud's own page once it is home.
   * The one source for whether This app's rows (Open at login, Logs and diagnostics) and the account live here. */
  home: boolean;
  /** a MausBot Cloud's page, personal or a team's */
  cloud: boolean;
  team: boolean;
  /** this app drives another computer (paired-client mode) */
  client: boolean;
  admin: boolean;
  /** the window has a rail, or the app knows two places or more */
  places: boolean;
  /** Plan & billing can be read here: the desktop's plan bridge, or a personal Cloud's owner in a browser */
  plan: boolean;
  organization: boolean;
  environments: boolean;
  installations: boolean;
  skills: boolean;
  intelligentUi?: boolean;
  /** this place's server answers with a storage report (a Cloud home), read only by an owner or admin */
  storage?: boolean;

  savedSteps?: boolean;
}

export interface SettingsPage {
  id: SettingsPageId;
  owner: SettingsOwner;
  /** the nav label; an identity page's label is its owner's (the place's name, Your account, This app) */
  labelKey: LocaleKey;
  icon?: LucideIcon;
  synonyms: string[];
  when: (ctx: SettingsContext) => boolean;
}

const notClient = (ctx: SettingsContext) => !ctx.client;
const browserAdmin = (ctx: SettingsContext) => !ctx.desktop && ctx.admin;
/** What only an admin can use: a team's member isn't offered it at all (the installation's AI, desktops, data). */
const adminPage = (ctx: SettingsContext) => !ctx.client && !(ctx.team && !ctx.admin);
export const canConfigureIntelligentUi = (ctx: SettingsContext) => !ctx.client && !ctx.team && !ctx.cloud && ctx.intelligentUi !== undefined;

export const SETTINGS_PAGES: readonly SettingsPage[] = [
  { id: "app", owner: "app", labelKey: "settings.page.general", icon: Sliders, when: () => true,
    synonyms: ["general", "profile", "language", "notifications", "typing", "startup", "通用", "个人资料", "语言", "通知"] },
  { id: "appearance", owner: "app", labelKey: "settings.section.appearance", icon: Palette, when: () => true,
    synonyms: ["appearance", "theme", "skin", "dark mode", "light mode", "font", "chat width", "layout", "外观", "主题", "字体"] },
  { id: "island", owner: "app", labelKey: "island.title", icon: PanelTop, when: (ctx) => ctx.desktop && !ctx.client,
    synonyms: ["desktop island", "shelf", "dock", "灵动岛", "置物架"] },
  { id: "shortcuts", owner: "app", labelKey: "sidebar.menu.shortcuts", icon: Keyboard, when: () => true,
    synonyms: ["keyboard shortcuts", "hotkeys", "cheat sheet", "键盘快捷键", "快捷键"] },
  { id: "ai", owner: "place", labelKey: "settings.group.ai", icon: Sparkles, when: adminPage,
    synonyms: ["ai", "models", "providers", "api keys", "ollama", "lm studio", "image", "speech", "realtime", "模型", "图像", "语音"] },
  { id: "usage", owner: "place", labelKey: "tokenUsage.title", icon: ChartNoAxesColumn, when: (ctx) => ctx.admin && !ctx.client,
    synonyms: ["token", "tokens", "usage", "consumption", "today", "month", "total", "model usage", "bot usage", "用量", "消耗", "总量", "累计", "今日", "本月", "模型用量", "Bot 用量"] },
  { id: "bots", owner: "place", labelKey: "settings.page.botRules", icon: Bot, when: notClient,
    synonyms: ["bots", "defaults", "limits", "rules", "skills", "workflows", "机器人", "默认", "规则", "技能"] },
  { id: "desktops", owner: "place", labelKey: "settings.page.runtime", icon: Monitor, when: adminPage,
    synonyms: ["runtime", "computer", "desktop", "browser", "proxy", "socks5", "docker", "podman", "container", "vps", "cloud desktops", "运行环境", "本机", "浏览器", "私有桌面", "云桌面"] },
  { id: "data", owner: "place", labelKey: "settings.page.dataBackup", icon: Archive, when: adminPage,
    synonyms: ["data", "storage", "attachments", "audit", "import", "export", "backup", "restore", "grok", "数据", "备份", "迁移", "恢复"] },
  { id: "vault", owner: "place", labelKey: "settings.section.vault", icon: LockKeyhole, when: notClient,
    synonyms: ["vault", "password", "logins", "secrets", "2fa", "保险库", "密码", "密钥"] },
  { id: "beta", owner: "place", labelKey: "settings.page.beta", icon: FlaskConical, when: notClient,
    synonyms: ["beta", "experimental", "early access", "preview", "抢先", "测试功能"] },
  { id: "about", owner: "app", labelKey: "settings.page.about", icon: Info, when: () => true,
    synonyms: ["about", "help", "feedback", "diagnostics", "logs", "updates", "version", "关于", "帮助", "反馈", "诊断", "日志", "更新", "版本"] },
];

export const OWNERS: readonly SettingsOwner[] = ["place", "account", "app"];

export const pageById = (id: SettingsPageId): SettingsPage => SETTINGS_PAGES.find((page) => page.id === id)!;

export function visiblePages(ctx: SettingsContext): SettingsPage[] {
  return SETTINGS_PAGES.filter((page) => page.when(ctx));
}

export interface SettingsTarget {
  page: SettingsPageId;
  anchor?: string;
}

/** Every older page name, as notices, links and the native menu still send them, and where it now lives. */
export const LEGACY_SETTINGS: Record<Exclude<AppSettingsSection, SettingsPageId>, (ctx: SettingsContext) => SettingsTarget> = {
  overview: () => ({ page: "desktops", anchor: "runtime-status" }),
  devices: () => ({ page: "desktops", anchor: "runtime-status" }),
  plan: () => ({ page: "app" }),
  general: () => ({ page: "app" }),
  islandSettings: () => ({ page: "island", anchor: "island" }),
  personalization: () => ({ page: "app", anchor: "preferences" }),
  account: () => ({ page: "app", anchor: "you" }),
  organization: () => ({ page: "app", anchor: "organization" }),
  cloudAccount: () => ({ page: "app", anchor: "you" }),
  people: () => ({ page: "app", anchor: "members" }),
  botAccess: () => ({ page: "app", anchor: "bot-access" }),
  installations: () => ({ page: "app", anchor: "installations" }),
  workspaces: () => ({ page: "app", anchor: "installations" }),
  features: () => ({ page: "bots", anchor: "features" }),
  experimental: () => ({ page: "beta", anchor: "early" }),
  connections: () => ({ page: "ai", anchor: "providers" }),
  engines: () => ({ page: "ai", anchor: "providers" }),
  speechServices: () => ({ page: "ai", anchor: "speech-service" }),
  realtimeServices: () => ({ page: "ai", anchor: "realtime-service" }),
  decisionModel: () => ({ page: "ai", anchor: "routing" }),
  imageGeneration: () => ({ page: "ai", anchor: "images" }),
  desktopWorkspaces: () => ({ page: "desktops" }),
  phone: () => ({ page: "desktops" }),
  companion: () => ({ page: "desktops" }),
  remote: () => ({ page: "desktops" }),
  computer: () => ({ page: "desktops" }),
  logins: () => ({ page: "vault" }),
  storage: () => ({ page: "data", anchor: "storage" }),
  activity: (ctx) => ({ page: "data", ...(browserAdmin(ctx) ? { anchor: "activity" } : {}) }),
  transfer: () => ({ page: "data", anchor: "backups" }),
  backups: () => ({ page: "data", anchor: "backups" }),
  import: () => ({ page: "data", anchor: "bring-in" }),
  skills: (ctx) => ({ page: "bots", ...(ctx.skills ? { anchor: "skills" } : {}) }),
  updates: () => ({ page: "about", anchor: "updates" }),
};

export const isSettingsPage = (id: string | null | undefined): id is SettingsPageId => SETTINGS_PAGES.some((page) => page.id === id);

export function resolveSettingsTarget(requested: AppSettingsSection, ctx: SettingsContext): SettingsTarget & { missing?: SettingsPageId } {
  const target = isSettingsPage(requested) ? { page: requested } : LEGACY_SETTINGS[requested]?.(ctx) ?? { page: "app" as const };
  if (pageById(target.page).when(ctx)) return target;
  return { page: "app", missing: target.page };
}

/** A context with every page showing (Advanced mode), for tests and previews to narrow down. */
export const fullContext = (over: Partial<SettingsContext> = {}): SettingsContext => ({
  desktop: true, here: true, home: true, cloud: false, team: false, client: false, admin: true, places: false, plan: true,
  organization: false, environments: true, installations: false, skills: false, savedSteps: true, intelligentUi: false, ...over,
});

/** One row, section or page search can open. `label` beats `labelKey` where the name is not a string of the app's. */
export interface SettingsIndexEntry {
  id: string;
  page: SettingsPageId;
  anchor?: string;
  labelKey: LocaleKey;

  /** the section the row sits in, for its location line */
  sectionKey?: LocaleKey;
  synonyms?: string[];
  /** words for which this entry ranks first */
  topFor?: string[];
  when?: (ctx: SettingsContext) => boolean;
  /** opens something outside Settings instead of a row */
  jump?: "messaging" | "local-ai" | "apps" | "automations" | "bot";
  /** where Simple mode shows this row, when that is another page than Advanced's */
}

const desk = (ctx: SettingsContext) => ctx.desktop && !ctx.client;
const hereOnly = (ctx: SettingsContext) => ctx.here;

export const SETTINGS_INDEX: readonly SettingsIndexEntry[] = [
  { id: "account-memory", page: "bots", anchor: "account-memory", labelKey: "teamMemory.title", synonyms: ["account", "shared", "memory", "账号", "共享", "记忆"], when: ctx => !ctx.team || ctx.admin },
  { id: "messaging", page: "app", jump: "messaging", labelKey: "imChannels.title", when: ctx => ctx.admin && !ctx.client && !ctx.team,
    synonyms: ["weixin", "wechat", "微信", "qq", "飞书", "feishu", "lark", "消息渠道", "messaging channels", "私聊", "配对", "pairing", "扫码", "qr"] },
  { id: "wake-automations", page: "desktops", labelKey: "settings.search.wakeAutomations", jump: "automations", when: hereOnly, topFor: ["sleep", "overnight", "scheduled"], synonyms: ["awake"] },
  { id: "always-on", page: "app", anchor: "startup", labelKey: "settings.general.background", when: hereOnly,
    topFor: ["always on", "always-on", "home server", "spare computer", ], synonyms: ["mini", "server at home", "run all day", "24/7", "open at login", "awake"] },
  { id: "domain", page: "desktops", anchor: "address", labelKey: "settings.overview.address", when: (ctx) => !ctx.here && !ctx.client, synonyms: ["domain", "dns", "https", "custom domain"] },
  { id: "providers", page: "ai", anchor: "providers", labelKey: "piAgent.connections", topFor: ["model providers", "openai compatible", "openai-compatible", "openai compat", "兼容 openai"], synonyms: ["models", "api", "url", "key", "pi", "anthropic", "responses", "router", "openrouter", "groq", "base url", "api key", "模型连接", "密钥", "openai compatible", "openai-compatible", "openai compat", "兼容 openai"] },
  { id: "local-models", page: "ai", anchor: "ai-capabilities", labelKey: "keys.section.servers", topFor: ["ollama", "lm studio", "local model", "本地模型"], synonyms: ["ollama", "lm studio", "lmstudio", "bionic", "local model", "本地模型"] },
  { id: "voice-services", page: "ai", anchor: "speech-service", labelKey: "aiServices.speech", sectionKey: "aiServices.voiceCalls", topFor: ["语音", "语音回复"], synonyms: ["voice", "speech", "tts", "语音", "朗读", "chatterbox"] },
  { id: "call-mode", page: "ai", anchor: "voice-calls", labelKey: "call.mode.default", sectionKey: "aiServices.voiceCalls", when: adminPage, synonyms: ["call mode", "take turns", "live", "voice calls", "通话模式", "默认通话", "轮流说话", "语音与通话"] },
  { id: "device-call-mode", page: "app", anchor: "call", labelKey: "call.mode.default", sectionKey: "settings.general.voice", when: (ctx) => !adminPage(ctx), synonyms: ["call mode", "take turns", "live", "voice calls", "通话模式", "默认通话", "轮流说话"] },
  { id: "realtime-services", page: "ai", anchor: "realtime-service", labelKey: "aiServices.realtime", sectionKey: "aiServices.voiceCalls", topFor: ["实时通话"], synonyms: ["realtime", "live calls", "实时通话", "azure"] },
  { id: "keys", page: "ai", anchor: "providers", labelKey: "piAgent.connections", topFor: ["api keys", "api key"], synonyms: ["keys", "key", "openai", "anthropic", "api url"] },
  { id: "routing", page: "ai", anchor: "routing", labelKey: "aiServices.decisionsConfig", synonyms: ["decision", "routing", "who answers", "jev", "typesafe", "rlcd", "决策模型"] },
  { id: "cloud-desktop", page: "desktops", anchor: "cloud-desktop", labelKey: "settings.desktops.cloud", synonyms: ["boat", "box", "cloud desktop", "云桌面", "云端桌面"] },
  { id: "server-desktop", page: "desktops", anchor: "server-desktop", labelKey: "settings.desktops.servers", synonyms: ["vps", "ssh", "own server", "服务器连接"] },
  { id: "images", page: "ai", anchor: "images", labelKey: "settings.ai.images", synonyms: ["image generation", "images", "generate", "picture"] },
  { id: "about-you", page: "app", anchor: "you", labelKey: "settings.account.nameRow", topFor: ["name", "my name", "photo", "avatar", "picture", "profile", "profile picture", "about me"] },
  { id: "shared-rules", page: "bots", anchor: "rules", labelKey: "settings.bots.sharedRules", when: adminPage, synonyms: ["rules", "rules for every bot", "instructions"] },
  { id: "away-emails", page: "app", anchor: "preferences", labelKey: "settings.profile.awayEmails", when: (ctx) => ctx.team && !ctx.client, synonyms: ["away", "emails", "email me"] },
  { id: "limits", page: "bots", anchor: "limits", labelKey: "settings.simple.more.limits", synonyms: ["group turns", "timeout", "tool time limit", "parallel threads", "concurrency"] },
  { id: "parallel", page: "bots", anchor: "parallel", labelKey: "settings.threads.title", sectionKey: "settings.simple.more.limits", synonyms: ["parallel", "threads", "concurrency"] },
  { id: "group-turns", page: "bots", anchor: "group-turns", labelKey: "settings.roomTurns.title", sectionKey: "settings.simple.more.limits", synonyms: ["group", "turns"] },
  { id: "skills", page: "bots", anchor: "skills", labelKey: "settings.section.skills", when: (ctx) => ctx.skills, synonyms: ["skills", "library"] },
  { id: "early", page: "beta", anchor: "early", labelKey: "settings.bots.early", synonyms: ["experimental", "early", "preview", "抢先"] },
  { id: "skill-authoring", page: "beta", anchor: "early", labelKey: "settings.experimental.skillAuthoring", synonyms: ["write their own skills", "write skills", "skill authoring", "编写技能"] },
  { id: "skill-review", page: "beta", anchor: "early", labelKey: "settings.experimental.skillReview", synonyms: ["learn skills", "skill review", "自动学习技能"] },
  { id: "share-learned-skills", page: "beta", anchor: "early", labelKey: "settings.experimental.shareSkills", when: (ctx) => ctx.skills, synonyms: ["share learned skills", "共享技能", "共享学到的技能"] },
  { id: "browser", page: "desktops", anchor: "browser", labelKey: "settings.experimental.browser", synonyms: ["browser", "profiles", "browser profiles", "open sites", "new browser"] },
  { id: "browser-proxy", page: "desktops", anchor: "browser-proxy", labelKey: "settings.browser.proxy", synonyms: ["socks5", "proxy", "代理", "SOCKS5 代理"] },
  { id: "intelligent-ui", page: "beta", anchor: "intelligent-ui", labelKey: "settings.experimental.intelligentUi", sectionKey: "settings.experimental.chatSection", when: canConfigureIntelligentUi, synonyms: ["intelligent ui", "interactive cards", "interactive replies", "智能 ui", "智能ui", "智能交互", "交互卡片"] },
  { id: "browser-engine", page: "beta", anchor: "new-browser", labelKey: "settings.experimental.newBrowser", when: adminPage, synonyms: ["chrome driver", "browser engine", "agent-browser", "浏览器控制引擎"] },
  { id: "enhanced-web", page: "beta", anchor: "new-browser", labelKey: "settings.experimental.enhancedWeb", when: adminPage, synonyms: ["web connector", "网页版", "开放式 Web"] },
  { id: "desktop-kinds", page: "desktops", anchor: "desktops", labelKey: "settings.desktops.title", topFor: ["private desktop", "sandbox", "docker", "podman", "container", "vps", "own server"], synonyms: ["cloud desktops", "desktop", "vm"] },
  { id: "saved-steps", page: "desktops", anchor: "automation", labelKey: "settings.savedSteps.title", when: (ctx) => ctx.savedSteps === true, synonyms: ["repeat", "saved steps", "without ai"] },
  { id: "vault", page: "vault", labelKey: "settings.section.vault", topFor: ["password", "passwords", "login", "logins"], synonyms: ["secrets", "2fa", "totp"] },
  { id: "grok-move", page: "data", anchor: "grok-move", labelKey: "settings.import.grokTitle", sectionKey: "settings.data.bringIn", topFor: ["grok", "grok bot", "move from"], synonyms: ["import", "bring", "another app"] },
  { id: "ai-apps", page: "data", anchor: "bring-in", labelKey: "settings.import.appsTitle", sectionKey: "settings.data.bringIn", synonyms: ["import", "bring", "skills", "mcp", "claude code", "codex", "cursor", "gemini", "hermes", "openclaw"] },
  { id: "backup-import", page: "data", anchor: "backups", labelKey: "backup.import", sectionKey: "settings.data.bringIn", topFor: ["restore"], synonyms: ["import", "bring", "backup", "backups", "bring back"] },
  { id: "bring-in", page: "data", anchor: "bring-in", labelKey: "settings.data.bringIn", synonyms: ["import", "move from", "bring"] },
  { id: "backup-export", page: "data", anchor: "backups", labelKey: "backup.export", sectionKey: "settings.data.takeOut", topFor: ["backup", "backups", "export"], synonyms: ["full backup", "download"] },
  { id: "take-out", page: "data", anchor: "backups", labelKey: "settings.data.takeOut", synonyms: ["export", "backup"] },
  { id: "storage", page: "data", anchor: "storage", labelKey: "settings.data.storage", synonyms: ["attachments", "clear attachments", "event log", "cleanup", "retention"] },
  { id: "activity", page: "data", anchor: "activity", labelKey: "settings.section.activity", when: browserAdmin, topFor: ["activity", "audit", "audit log"], synonyms: ["history", "who did what"] },
  { id: "members", page: "app", anchor: "members", labelKey: "settings.people.members", synonyms: ["invite", "roles", "admins"] },
  { id: "bot-access", page: "app", anchor: "bot-access", labelKey: "settings.section.botAccess", synonyms: ["who can", "share", "permissions"] },
  { id: "account", page: "app", labelKey: "settings.page.account", topFor: ["sign in", "log in", "log out", "sign out", "email"], synonyms: ["account", "ai bot cloud"] },
  { id: "organization", page: "app", anchor: "organization", labelKey: "settings.section.organization", when: (ctx) => ctx.organization, synonyms: ["company", "organisation", "managed"] },
  { id: "updates", page: "about", anchor: "updates", labelKey: "settings.updates.title", when: desk, synonyms: ["update", "version", "check for updates", "automatic updates", "release", "prerelease", "预发布", "自动更新", "更新", "版本"] },
  { id: "troubleshooting", page: "about", anchor: "troubleshooting", labelKey: "settings.diagnostics.troubleshooting", when: desk,
    topFor: ["logs", "log folder", "open logs folder", "troubleshooting", "日志", "日志文件夹", "故障排查"], synonyms: ["troubleshoot"] },
  { id: "help", page: "about", anchor: "help", labelKey: "sidebar.menu.helpShort", synonyms: ["help center", "feedback", "diagnostics", "反馈", "诊断"] },
  { id: "language", page: "app", anchor: "preferences", labelKey: "settings.language.title", synonyms: ["language", "translate", "翻译"] },
  { id: "send-key", page: "app", anchor: "typing", labelKey: "settings.sendKey.title", synonyms: ["enter", "return", "shift+enter", "new line", "keyboard"] },
  { id: "talk", page: "app", anchor: "typing", labelKey: "settings.search.talk", when: desk, topFor: ["voice", "microphone", "mic", "dictation", "talk"] },
  { id: "notifications", page: "app", anchor: "preferences", labelKey: "notifications.title", topFor: ["notifications", "notify", "alerts", "sounds"], synonyms: ["mute", "silent", "chime", "通知音效", "提示音"] },
  { id: "startup", page: "app", anchor: "startup", labelKey: "settings.general.startup", when: desk, synonyms: ["open at login", "startup", "launch"] },
  { id: "theme", page: "appearance", anchor: "look", labelKey: "settings.theme.title", synonyms: ["skin", "looks", "themes"] },
  { id: "bubbles", page: "appearance", anchor: "look", labelKey: "settings.userBubbles.simpleTitle", synonyms: ["message color", "my messages", "bubbles"] },
  { id: "desktop-island", page: "island", anchor: "island", labelKey: "island.settings", synonyms: ["shelf", "dock", "置物架", "桌面灵动岛"], when: (ctx) => ctx.desktop && !ctx.client },
  { id: "tool-calls", page: "appearance", anchor: "chat", labelKey: "settings.appearance.chat", synonyms: ["tool calls", "this run", "chat width", "font", "typeface"] },
  { id: "native-cli", page: "desktops", labelKey: "nativeCli.title", jump: "local-ai", when: (ctx) => !ctx.client, topFor: ["cli", "local cli", "native cli", "本机 cli"], synonyms: ["local ai", "本机 ai"] },
  { id: "apps", page: "app", labelKey: "settings.search.apps", jump: "apps", synonyms: ["apps", "gmail", "slack", "calendar", "notion", "connect app", "integrations"] },
  { id: "bot-settings", page: "app", labelKey: "settings.search.bot", jump: "bot", synonyms: ["approvals", "safety", "routines", "memory", "bot's notifications"] },
  { id: "shortcuts", page: "shortcuts", labelKey: "sidebar.menu.shortcuts", synonyms: ["keyboard shortcuts", "hotkeys", "cheat sheet", "键盘快捷键", "快捷键"] },
];

export interface SearchHit {
  entry: SettingsIndexEntry;
  /** the row exists only on another place on the rail */
  elsewhere: boolean;
  score: number;
  /** only Advanced mode lists it: choosing it shows it in Simple, marked */
  advanced?: boolean;
}

const norm = (text: string) => text.toLocaleLowerCase().replace(/\s+/g, " ").trim();

function score(query: string, label: string, words: readonly string[], topFor: readonly string[]): number {
  if (topFor.includes(query)) return 100;
  const title = norm(label);
  if (title === query) return 90;
  if (title.startsWith(query)) return 80;
  if (title.split(/[\s,·&/]+/).some((word) => word.startsWith(query))) return 70;
  if (query.split(" ").every((part) => title.includes(part))) return 60;
  if (words.some((word) => word === query)) return 50;
  if (words.some((word) => word.startsWith(query) || (query.length > 3 && word.includes(query)))) return 40;
  return 0;
}

/** Search over pages and rows. Rows that can't exist on this place but can on another place on the rail come back
 * marked `elsewhere`; with one place there are none. */
export function searchSettings(rawQuery: string, ctx: SettingsContext, label: (entry: SettingsIndexEntry) => string,
  pageLabel: (page: SettingsPage) => string): SearchHit[] {
  const query = norm(rawQuery);
  if (!query) return [];
  const hits: SearchHit[] = [];
  for (const page of visiblePages(ctx)) {
    const value = score(query, pageLabel(page), page.synonyms, []) - 1;
    if (value > 0) hits.push({ entry: { id: "page:" + page.id, page: page.id, labelKey: page.labelKey }, elsewhere: false, score: value });
  }
  for (const entry of SETTINGS_INDEX) {
    const value = score(query, label(entry), entry.synonyms ?? [], entry.topFor ?? []);
    if (!value) continue;
    const here = pageById(entry.page).when(ctx) && (entry.when?.(ctx) ?? true);
    if (here) hits.push({ entry, elsewhere: false, score: value });
    else if (ctx.places && ctx.desktop && entry.when === hereOnly && !ctx.here) hits.push({ entry, elsewhere: true, score: value });
  }
  const seen = new Set<string>();
  return hits
    .sort((a, b) => Number(a.elsewhere) - Number(b.elsewhere) || b.score - a.score)
    .filter((hit) => {
      const key = `${hit.elsewhere}:${hit.entry.page}:${hit.entry.anchor ?? ""}:${hit.entry.labelKey}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}
