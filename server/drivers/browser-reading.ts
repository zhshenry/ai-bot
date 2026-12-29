import { postPage, type BrowserReadingResult, type BrowserDocumentFailure } from "../../shared/browser-source.ts";
import type { ApprovalInstruction, SendTurnInput } from "../contracts.ts";
import { serverLine } from "../server-lines.ts";

type Input = Record<string, unknown>;
type Tab = { id: string; url: string; active: boolean };
const ask = "The original page is unclear or cannot be safely revisited. Ask the person which stable link to read. Do not inspect desktop windows.";
const noSubstitute = "The original page remains unverified. Stop here. Do not replace it with embeds, APIs, scripts or desktop access. Report what is missing without guessing why. A public preview requires a verified matching public link and the person's acceptance.";
const listFirst = "List tabs in the selected browser before reading or reopening this page. Use the actual tab list tool for this browser.";
const switchFirst = "Switch to the original tab in the selected browser and check its address. Do not reopen or overwrite it.";
const desktop = /桌面(?!文件|目录|上?保存)|屏幕|电脑上|电脑(?:操作|控制)|(?:chrome|浏览器|应用).{0,4}窗口|desktop(?! file)|screen\b|\bwindow\b|computer use/i;
const noDesktop = /(?:不|禁止|别|无需).{0,10}(?:桌面|屏幕|电脑|窗口)|\b(?:do not|don't|without|no|never)\b.{0,14}(?:screen\b|desktop|computer)/i;
const revisit = /(?:刚才|刚刚|上次|之前|再看|复查|重看|原来|刚看).{0,20}(?:网页|链接|网站|页面|帖子|原帖|标签)|(?:revisit|previous|last|again).{0,25}(?:page|link|tab|post)|(?:page|link|tab|post).{0,15}again/i;
const web = /浏览器|网页|原帖|原页|公开预览|嵌入页|浏览.{0,6}链接|\bbrowser\b|web ?page|public preview|original (?:page|only)/i;
const personalTab = /(?:我的|个人|my|personal)\s*chrome.{0,15}(?:标签|当前|tab|page)|(?:当前|current).{0,12}chrome.{0,12}(?:标签|tab)/i;
const restricted = /只.{0,5}(?:原页|原帖|原网|完整)|(?:不|别|拒绝|禁止|无需).{0,8}(?:预览|嵌入)|实时|登录后|内网|完整评论|原页详情|original only|(?:no|never|do not|don't).{0,16}preview|live count|full (?:page|thread)|private/i;
const confirm = /^(?:确认好了|已经确认|已确认|已核对|确认了|好了|confirmed)[。.!！]?$/i;
const refresh = /(?:刷新|重新输入链接|重新打开原帖|\breload\b|\brefresh\b)/i;
const yes = /^(?:可以|好|同意|可以看公开预览|查看公开预览|ok|yes)[。.!！]?$/i;
const changes = /填写|提交|支付|购买|新建|编辑|删除|上传|下载|创建|自动化|调试|\b(?:submit|edit|delete|fill|upload|download|create|purchase|debug)\b/i;

function address(raw: unknown) {
  if (typeof raw !== "string") return;
  try {
    const url = new URL(raw);
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password) return url.href;
  } catch { return; }
}
const linkPattern = /https?:\/\/[^\s<>"'，。！？、；）】]+/gi;
function links(text: string) {
  return [...new Set((text.match(linkPattern) ?? [])
    .map(raw => address(raw.replace(/[.,!?;)\]]+$/, ""))).filter((url): url is string => !!url))];
}
function stable(link: string) {
  const url = new URL(link);
  return !url.search && !url.hash && !url.pathname.includes("%") &&
    !/(?:newbug|sign[-_]?out|logout|oauth|auth|token|reset|invite|verify|submit|delete|checkout|\/new\b|\/edit\b|create|confirm|callback|action|[a-z0-9_-]{36})/i.test(url.pathname);
}
function tabCommand(op: string, input: Input) {
  return op === "agent_browser_tabs" ? input.action : op.startsWith("agent_browser_tab_") ? op.slice("agent_browser_tab_".length) : undefined;
}
function tabList(text: string): Tab[] | undefined {
  const line = text.split("\n").find(part => /^[{[]/.test(part.trim()));
  if (!line) return;
  try {
    const parsed = JSON.parse(line);
    const tabs = Array.isArray(parsed) ? parsed : parsed.data?.tabs ?? parsed.tabs;
    if (!Array.isArray(tabs) || !tabs.every(t => typeof t?.url === "string" && typeof (t.tab ?? t.tabId) === "string")) return;
    return tabs.map(t => ({ id: t.tab ?? t.tabId, url: address(t.url) ?? t.url, active: t.active === true }));
  } catch { return; }
}

const declined = /^(?:不|不要|不用了?|不看了?|不必|拒绝|取消|算了|no|cancel|no thanks)[。.!！]?$/i;

function readable(text: string, expected: string, requireAddress = false) {
  const lines = text.trim().split("\n");
  const header = /^(?:Page )?t\d+: (?:".*" at )?(https?:\/\/\S+?)(?:, \d+ frames)?\.?$/.exec(lines[0] ?? "");
  if (header ? address(header[1]) !== expected : requireAddress) return false;
  const body = lines.slice(header ? 1 : 0).filter(line => !/^Page reported |^Left out:/.test(line)).join("\n").trim();
  if (postPage(expected)?.preview) {
    const content = body.replace(/(?:Copy link to post|Read [\d.,KM]+ replies|复制帖子链接|阅读[^\n]*条回复|\b(?:Reply|Follow|Like)\b)/gi, "")
      .split("\n").filter(line => !/^\s*-?\s*(?:link|button|img|image|toolbar|navigation)\b/i.test(line))
      .join(" ").replace(/\[ref=[^\]]*\]|\b(?:article|text|statictext|group|generic|document)\b/gi, "");
    if (!/[\p{L}\p{Extended_Pictographic}]/u.test(content)) return false;
  }
  if (/(?:password|密码)/i.test(body) && /(?:button|按钮).{0,40}(?:log ?in|sign ?in|登录)/i.test(body)) return false;
  return !!body && !/^\((?:no |empty page\))|\b(?:40[13]|429|5\d\d)\b.{0,12}(?:forbidden|error|denied|unauthorized|not found)|something went wrong|access denied|sign in to continue|log in to continue|captcha|the page shows a human check|请先登录|拒绝访问|安全验证/i.test(body);
}

type Document = { id: string; url: string; navigation: string; active: boolean; status?: number };
type Evidence = { post: string; tab: string; navigation: string; until: number };
type Offer = Evidence & { original: string; originalTab: string; originalNavigation: string; instruction: string };
export type ReadingContext = {
  history: PreviewHistory;
  owner: string;
  instruction: string;
  previous?: string;
  documents: () => Document[];
};

function matching(pair: Offer, pages: Document[]) {
  if (pair.until <= Date.now()) return;
  const original = pages.find(p => p.id === pair.originalTab && p.navigation === pair.originalNavigation && p.url === pair.original);
  const preview = pages.find(p => p.id === pair.tab && p.navigation === pair.navigation && postPage(p.url)?.id === pair.post && publicPage(p));
  return original && preview;
}

function publicPage(page: Document) {
  const post = postPage(page.url);
  return post?.preview && page.status === 200 && page.url === "https://platform.twitter.com/embed/Tweet.html?id=" + post.id;
}

export class PreviewHistory {
  private readonly receipts = new Map<string, Evidence>();
  private readonly questions = new Map<string, Offer>();

  startTurn(turn: SendTurnInput) {
    const owner = JSON.stringify([turn.botId, turn.threadId]);
    const clear = () => this.clear(owner);
    if (!turn.browserDocuments || turn.localBrowser !== "built-in" || turn.sessionReset) clear();
    let reading: BrowserReading | undefined, instruction: string | undefined;
    return {
      clear,
      get current() {
        return reading && instruction === turn.approvalContext?.().at(-1)?.messageId ? reading : undefined;
      },
      forRequest: (instructions?: readonly ApprovalInstruction[]) => {
        const id = instructions?.at(-1)?.messageId;
        if (!turn.localBrowser || !instructions || !id) return;
        if (instruction === id) return reading;
        instruction = id;
        const user = instructions.filter(i => i.source === "user-instruction");
        reading = new BrowserReading(user.map(i => i.text), turn.localBrowser, turn.browserDocuments ? {
          history: this, owner, instruction, previous: user.at(-2)?.messageId, documents: turn.browserDocuments,
        } : undefined);
        return reading;
      },
    };
  }

  clear(owner: string) {
    this.receipts.delete(owner);
    this.questions.delete(owner);
  }

  remember(owner: string, page: Document, text: string) {
    if (!page.active || !publicPage(page) || !readable(text, page.url)) return;
    if (!/(?:Copy link to post|Read [\d.,KM]+ replies|复制帖子链接|阅读.*条回复)/i.test(text)) return;
    this.receipts.set(owner, { post: postPage(page.url)!.id, tab: page.id, navigation: page.navigation, until: Date.now() + 120_000 });
  }

  offer(context: ReadingContext, original: string) {
    const { owner, instruction } = context;
    const proof = this.receipts.get(owner);
    if (!proof || proof.post !== postPage(original)?.id || proof.until <= Date.now()) return false;
    const pages = context.documents();
    const source = pages.find(p => p.active && p.url === original && p.status === 403);
    if (!source || pages.filter(p => p.url === original).length !== 1) return false;
    const offer = { ...proof, instruction, original, originalTab: source.id, originalNavigation: source.navigation };
    if (!matching(offer, pages)) return false;
    this.questions.set(owner, offer);
    this.receipts.delete(owner);
    return true;
  }

  take(context: ReadingContext) {
    for (const map of [this.questions, this.receipts]) {
      for (const [key, value] of map) if (value.until <= Date.now()) map.delete(key);
    }
    const question = this.questions.get(context.owner);
    this.questions.delete(context.owner);
    if (question && question.instruction === context.previous && matching(question, context.documents())) return question;
  }
}

export class BrowserReading {
  private readonly context?: ReadingContext;
  private readonly offer?: Offer;
  private readonly limited: boolean;
  private readonly declined: boolean;
  private readonly refresh: boolean;
  private refreshed = false;
  private blank = false;
  private loadFailed = false;
  readonly screenshotRequested: boolean;
  private failure?: "notOpened" | "unknown" | "forbidden" | "failedDocument";
  readonly desktopBrowser: boolean;
  private readonly excludeDesktop: boolean;
  private readonly selected: boolean;
  private readonly needsPersonal: boolean;
  private readonly revisit: boolean;
  private original?: string;
  private readonly supplement?: string;
  private readonly ambiguous: boolean;
  private tabs?: Tab[];
  private current?: string;
  private attempted = false;
  private failed = new Set<string>();
  private personalTab?: Tab;
  private originalTab?: string;
  private previewTab?: string;
  private result?: BrowserReadingResult;

  private readonly mode: SendTurnInput["localBrowser"];

  constructor(messages: readonly string[], mode: SendTurnInput["localBrowser"], context?: ReadingContext) {
    this.context = context;
    this.mode = mode;
    const raw = messages.at(-1) ?? "";
    const given = links(raw);
    const request = raw.replace(linkPattern, "").trim();
    this.screenshotRequested = /截图|截屏|截(?:一|个|张|一下)*图|\bscreenshot\b/i.test(request) &&
      !/(?:别|不要|无需|不用|禁止|不必|不|do not|don't|no|without).{0,12}(?:截|screenshot)/i.test(request);
    const offeredPair = context?.history.take(context);
    this.refresh = refresh.test(request) && !/(?:不要|不用|别|do not|never).{0,5}(?:刷新|refresh|reload)/i.test(request);
    const confirmed = confirm.test(request);
    this.revisit = revisit.test(request) || this.refresh;
    this.needsPersonal = personalTab.test(request);
    const previous = messages.slice(0, -1).reverse().map(links).find(urls => urls.some(url => !postPage(url)?.preview));
    const followup = previous?.some(url => postPage(url)) && (confirmed || declined.test(request) || yes.test(request) || /^(可以|好|同意|试试看|再看看|核实实时评论|ok|yes)[。.!！]?$/i.test(request.trim()));
    const fileWork = /报告|本机文件|保存到|local file|report/i.test(request);
    this.excludeDesktop = noDesktop.test(request);
    this.desktopBrowser = desktop.test(request) && !this.excludeDesktop && (web.test(request) || /chrome|edge/i.test(request) || !!given.length);
    this.selected = !!mode && (!changes.test(request) || fileWork) && (!desktop.test(request) || this.excludeDesktop) &&
      (this.needsPersonal || this.revisit || web.test(request) || !!followup || !!given.length && (!request || /看|读|浏览|打开|核实|总结|概括|check|open|read|view|summari[sz]e/i.test(request)));
    const offered = given.find(url => postPage(url)?.preview);
    const accepted = /(?:可以|同意|允许|接受|改看|也看|补充|看看).{0,10}公开预览|(?:accept|allow|also read).{0,12}public preview/i.test(request);
    const last = messages.at(-2) ?? "";
    this.declined = !!followup && declined.test(request);
    const limited = this.limited = this.declined || restricted.test(request) || confirmed || this.refresh || this.needsPersonal ||
      !given.some(url => !postPage(url)?.preview) && restricted.test(last);
    const primary = accepted || limited ? given.filter(url => !postPage(url)?.preview) : given;
    const candidates = primary.length ? primary : this.revisit || accepted || followup || limited ? previous ?? [] : [];
    this.ambiguous = candidates.length > 1 || given.filter(url => postPage(url)?.preview).length > 1 ||
      !candidates.length && !this.needsPersonal && (limited || accepted);
    this.original = candidates.length === 1 ? candidates[0] : undefined;
    const post = this.original && postPage(this.original);
    if (context && offeredPair && !limited && yes.test(raw.trim()) && offeredPair.original === this.original) {
      this.offer = offeredPair;
      this.originalTab = offeredPair.originalTab;
      this.previewTab = offeredPair.tab;
      this.supplement = matching(offeredPair, context.documents())?.url;
    }
    if (offered && accepted && !limited && post && !post.preview && this.original && stable(this.original) && postPage(offered)?.id === post.id &&
      new URL(offered).search === "?id=" + post.id && !new URL(offered).hash) this.supplement = offered;
  }

  refuse(op: string) {
    if (this.selected && !this.result && (op === "agent_browser_open" || op === "agent_browser_navigate" || op === "agent_browser_tab_new")) {
      this.failure = "notOpened";
      this.result = "unverified";
    }
  }

  summary() {
    return this.result === "unverified" && this.failure ? this.failure : this.result;
  }

  answer(reply: string, language: string | undefined) {
    const source = this.summary();
    if (source === "forbidden") return serverLine(language, this.loadFailed ? "server.browser.forbiddenLoad" : this.question() ? "server.browser.offer" : "server.browser.forbidden");
    if (source === "failedDocument") return serverLine(language, "server.browser.failedDocument");
    if (source === "unknown") return serverLine(language, "server.browser.unknown");
    if (source === "notOpened") return serverLine(language, "server.browser.notOpened");
    if ((source === "preview" || source === "supplement") && !/公开预览|public preview/i.test(reply)) {
      return reply + "\n\n" + serverLine(language, "server.browser.preview");
    }
    if (source === "unverified" && !/未能|无法|没能|没有|看不到|未读|没读|couldn.t|could not|unable to|cannot|unverified/i.test(reply)) {
      return reply + "\n\n" + serverLine(language, "server.browser.unverified");
    }
    return reply;
  }

  question() {
    if (this.limited || this.offer || !this.context || this.mode !== "built-in" || !this.original || !stable(this.original) ||
      !this.failed.has(this.original) || this.result !== "unverified" || this.supplement || this.failure !== "forbidden") return false;
    return this.context.history.offer(this.context, this.original);
  }

  guidance() {
    return !this.attempted && this.offer && this.context && matching(this.offer, this.context.documents())
      ? "The person accepted the already checked public preview. Use the tab list, switch to " + this.offer.tab + ", list again, then read it once. Keep the original open."
      : undefined;
  }

  desktop() {
    if (!this.selected && !this.excludeDesktop) return;
    return this.mode === "unavailable" ? "The selected browser is unavailable. Explain the blocker without switching to desktop access."
      : "Use the selected browser for this page. Do not request desktop access, including after failed navigation.";
  }

  verifiedFailedTarget() {
    return this.loadFailed && !!this.original && this.current === this.original &&
      (this.context?.documents().find(p => p.active)?.url ?? this.current) === this.original;
  }

  readGuard(op: string) {
    if (!this.selected || !this.original || !/_(?:screenshot|snapshot|read|get_title|get_text)$/.test(op)) return;
    const active = this.context?.documents().find(p => p.active);
    if (!active) return;
    const { navigation, url } = active;
    return () => this.context?.documents().some(p => p.active && p.navigation === navigation && p.url === url);
  }

  before(op: string, input: Input): string | undefined {
    if (!this.selected) return;
    if (this.declined) return "The person declined. Stop here and do not inspect this page or any alternate source.";
    if (this.mode === "unavailable") return this.desktop();
    if (this.needsPersonal && this.mode !== "personal") return "My Chrome is not connected. End this turn and ask the person to select My Chrome when idle.";
    const action = tabCommand(op, input);
    if (this.offer && (!this.guidance() || this.attempted)) return noSubstitute;
    if (action === "list" || op === "agent_browser_status" && !input.tab) return;
    const screenshot = op === "agent_browser_screenshot" || op === "agent_browser_snapshot" && input.includeImage === true;
    const reload = op === "agent_browser_reload" || op === "agent_browser_navigate" && input.action === "reload";
    if (this.blank && !(this.screenshotRequested && (screenshot || op === "agent_browser_get_url")) && !(reload && this.refresh && !this.refreshed) &&
      !(this.supplement && (action === "new" || action === "switch"))) return "The failed document is empty. Stop without further actions. Do not claim a retry.";
    if (this.offer && !(action === "switch" && input.tab === this.offer.tab) && !/_(?:snapshot|read|get_text|get_url)$/.test(op)) return noSubstitute;
    if (op === "agent_browser_read" && input.url) return "Read the current page without a URL. Use a separate checked navigation to open an address.";
    const url = address(input.url);
    const open = op === "agent_browser_open" || op === "agent_browser_navigate" && input.url !== undefined || action === "new";
    const target = this.original;
    if ((this.revisit || this.needsPersonal || this.supplement) && !this.tabs) return this.guidance() ?? listFirst;
    if (this.ambiguous || !target && this.revisit && !this.needsPersonal) return ask;
    if (this.needsPersonal) {
      const active = this.tabs?.find(t => t.active);
      if (!active || active.id !== this.personalTab?.id || active.url !== this.personalTab.url || input.tab && input.tab !== active.id ||
        !/_(?:snapshot|read|get_url|get_title|get_text|status|screenshot|scroll)$/.test(op)) return "Check only the verified current personal tab. Do not switch tabs or navigate to a copy.";
      return;
    }
    if (this.offer && !action && op !== "agent_browser_get_url" && (this.current !== this.supplement || !this.context ||
      !matching(this.offer, this.context.documents())?.active)) return this.guidance() ?? noSubstitute;
    if (target && !open && !action && op !== "agent_browser_get_url" && this.current) {
      const active = this.context?.documents().find(p => p.active);
      if (active && active.url !== this.current) return listFirst;
    }
    if (target && reload) {
      if (!this.refresh || this.refreshed || !stable(target) || this.current !== target || input.url || input.tab && !this.tabs?.some(t => t.id === input.tab && t.active)) return noSubstitute;
      return;
    }
    if (target && (op === "agent_browser_navigate" && !input.url || /_(?:back|forward)$/.test(op))) return noSubstitute;
    if (this.failed.size && /_(?:click|press|eval|batch|reload|forward|back|type|fill|navigate|close|restart)$/.test(op)) return noSubstitute;
    if (!target) return;
    if (action === "close" || /_(?:batch|eval|close|restart)$/.test(op)) return noSubstitute;
    if (!action && input.tab && input.tab !== "new" && !this.tabs?.some(t => t.id === input.tab && t.active)) return switchFirst;
    const existing = this.tabs?.filter(t => t.url === target);
    if (action === "switch") {
      const tab = this.tabs?.find(t => t.id === String(input.tab));
      if (!tab || tab.url !== target && tab.url !== this.supplement) return noSubstitute;
    } else if (open && url !== target) {
      if (!this.supplement || url !== this.supplement || action !== "new" || this.attempted) return noSubstitute;
      if (this.tabs?.some(t => t.url === url)) return "Switch to the matching existing public preview tab.";
    } else if (open) {
      if (this.failed.has(target)) return noSubstitute;
      if (existing?.length) return switchFirst;
      if (this.revisit && !stable(target)) return ask;
      if (action !== "new" && input.tab !== "new" && this.current && postPage(this.current)?.preview) return "Keep the preview tab. Open the original in a new tab.";
    } else if (op !== "agent_browser_get_url" && this.current !== target && (!this.supplement || this.current !== this.supplement)) {
      if (!this.revisit && !this.supplement && this.result === "unverified" && !this.current) return "Check only the current address with agent_browser_get_url before reading.";
      return existing?.length ? switchFirst : listFirst;
    }
  }

  record(op: string, input: Input, result: { ok: boolean; text: string; notOpened?: boolean; browserDocument?: BrowserDocumentFailure }): BrowserReadingResult | undefined {
    if (!this.selected) return;
    const action = tabCommand(op, input);
    const requested = address(input.url);
    const reload = op === "agent_browser_reload" || op === "agent_browser_navigate" && input.action === "reload";
    if (reload || this.refresh && requested === this.original) this.refreshed = true;
    const reading = /_(?:snapshot|read|get_text)$/.test(op);
    if (action === "new" && requested && requested === this.supplement || this.offer && reading) this.attempted = true;
    const navigation = requested || reload || action === "new";
    if (navigation || action === "switch") this.blank = false;
    const navigated = requested ?? (reload ? this.original : undefined);
    if (navigated && (navigated === this.original || navigated === this.supplement) && result.browserDocument) {
      this.current = result.ok || this.context?.documents().some(p => p.active && p.url === navigated) ? navigated : undefined;
      this.tabs = undefined;
      this.failed.add(navigated);
      this.failure = result.browserDocument.status === 403 ? "forbidden" : "failedDocument";
      this.loadFailed = !result.ok;
      this.blank = result.browserDocument.empty === true;
      this.result = "unverified";
      return this.result;
    }
    if (!result.ok) {
      if (requested && (requested === this.original || requested === this.supplement) || (reload || reading) && this.original) {
        if (navigation) { this.current = undefined; this.tabs = undefined; }
        if (!this.failure || reload) this.failure = result.notOpened ? "notOpened" : "unknown";
        if (requested) this.failed.add(requested);
        this.result = "unverified";
        return this.result;
      }
      return;
    }
    if (action === "list" || op === "agent_browser_status") {
      this.tabs = tabList(result.text);
      this.current = this.tabs?.find(t => t.active)?.url;
      if (this.supplement) {
        this.originalTab ??= this.tabs?.find(t => t.url === this.original)?.id;
        this.previewTab ??= this.tabs?.find(t => t.url === this.supplement)?.id;
      }
      if (this.needsPersonal) {
        this.personalTab ??= this.tabs?.find(t => t.active);
        this.original = this.personalTab?.url;
      }
      if (this.revisit && !this.original && !this.ambiguous && this.tabs?.length === 1 && this.current &&
        address(this.current) && !postPage(this.current)?.preview && stable(this.current)) this.original = this.current;
    } else if (op === "agent_browser_open" || op === "agent_browser_navigate" || op === "agent_browser_read" && input.url || action === "new" || action === "switch") {
      this.current = undefined;
      this.tabs = undefined;
      if (requested) this.result = "unverified";
    } else if (op === "agent_browser_get_url") this.current = address(result.text.trim());
    const target = this.original;
    if (!target) return;
    if (this.current && this.current !== target && this.current !== this.supplement) this.result = "unverified";
    if (reload) {
      this.current = undefined;
      this.tabs = undefined;
      this.failed.delete(target);
      this.failure = undefined;
      this.result = "unverified";
    }
    const subject = requested ?? (reload ? target : this.current);
    const active = subject && (subject === target || subject === this.supplement)
      ? this.context?.documents().find(p => p.active && p.url === subject) : undefined;
    const status = active?.status;
    if (active && navigation && active.url === target && !this.supplement) this.current = target;
    if (subject && status && status >= 400) {
      this.failure = status === 403 ? "forbidden" : "failedDocument";
      this.failed.add(subject);
      this.result = "unverified";
    }
    if (op === "agent_browser_open" && requested === target && !this.failed.has(target)) {
      const inline = result.text.split(/\nPage observed after navigation\.[^\n]*\n/, 2)[1];
      if (inline && readable(inline, target, true)) {
        this.current = target;
        this.result = postPage(target)?.preview ? "preview" : "original";
        this.remember(inline);
        return this.result;
      }
    }
    if (reading) {
      this.result = "unverified";
      if (this.offer && (!this.context || !matching(this.offer, this.context.documents())?.active)) return this.result;
      if (!this.current || this.failed.has(this.current) || !readable(result.text, this.current)) return this.result;
      if (this.current === this.supplement) {
        const samePair = this.tabs?.some(t => t.url === target && t.id === this.originalTab) &&
          this.tabs.some(t => t.active && t.url === this.current && t.id === this.previewTab);
        this.result = samePair ? "supplement" : "preview";
      }
      else if (this.current === target) this.result = postPage(target)?.preview ? "preview" : "original";
      this.remember(result.text);
      return this.result;
    }
    if (this.result === "unverified") return this.result;
  }

  private remember(text: string) {
    if (this.result !== "preview" || this.mode !== "built-in" || !this.context || this.limited) return;
    const page = this.context.documents().find(p => p.active && p.url === this.original);
    if (page) this.context.history.remember(this.context.owner, page, text);
  }

  outcome() { return this.result; }
}
