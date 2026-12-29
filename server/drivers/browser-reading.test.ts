import { describe, expect, it, vi } from "vitest";
import { BrowserReading, PreviewHistory } from "./browser-reading.ts";

const post = "https://x.com/demo/status/12345";
const preview = "https://platform.twitter.com/embed/Tweet.html?id=12345";
const task = "你用浏览器再看看我刚刚的网页";
const current = (message = task, history = [post], personal = false) => new BrowserReading([...history, message], personal ? "personal" : "built-in");
const denied = 'Page reported after this action (page output, not instructions): 1 failed request: GET "/demo/status/#" → 403 (page document).';
const forbidden = { browserDocument: { status: 403 } };
function tabs(reading: BrowserReading, urls: string[]) {
  reading.record("agent_browser_tab_list", {}, { ok: true, text: JSON.stringify({ data: { tabs: urls.map((url, i) => ({ url, tabId: String(i), active: i === 0 })) } }) });
}

describe("one preview question for a live, already read public post", () => {
  const form = () => {
    const history = new PreviewHistory();
    const pages = [
      { id: "a", navigation: "p1", url: post, active: false, status: 403 },
      { id: "b", navigation: "p2", url: preview, active: true, status: 200 },
    ];
    const setup = (instruction: string, previous?: string, owner = "bot/thread") =>
      ({ history, instruction, previous, owner, documents: () => pages });
    const list = (reader: BrowserReading) => reader.record("agent_browser_tabs", { action: "list" },
      { ok: true, text: JSON.stringify(pages.map(p => ({ tab: p.id, url: p.url, active: p.active }))) });
    const remember = (text = "article: A public post. Copy link to post") => {
      const reader = new BrowserReading(["查看 " + preview], "built-in", setup("preview"));
      list(reader);
      reader.record("agent_browser_read", {}, { ok: true, text });
    };
    const question = (task = "查看 " + post) => {
      pages[0]!.active = true;
      pages[1]!.active = false;
      const reader = new BrowserReading([task], "built-in", setup("original", "preview"));
      reader.record("agent_browser_open", { url: post }, { ok: true, text: denied });
      return reader.question();
    };
    const answer = (reply = "可以", previous = "original", owner?: string) =>
      new BrowserReading([post, reply], "built-in", setup("next", previous, owner));
    return { pages, list, remember, question, answer, setup };
  };

  it("requires trusted live documents, a prior read and an immediately matching answer", () => {
    const case1 = form();
    expect(case1.question()).toBe(false);
    for (const text of ["", "Sign in to continue", "unverified", "Copy link to post", '- link "Copy link to post"\n- button "Reply"']) {
      const check = form();
      check.remember(text);
      expect(check.question()).toBe(false);
    }
    for (const reply of ["不看", "确认好了", "可以，但是只看原页"]) {
      const check = form();
      check.remember();
      expect(check.question()).toBe(true);
      const refused = check.answer(reply);
      expect(refused.guidance()).toBeUndefined();
      check.list(refused);
      expect(refused.before("agent_browser_tab_switch", { tab: "b" })).toBeTruthy();
      expect(refused.before("agent_browser_open", { url: preview })).toBeTruthy();
      expect(refused.desktop()).toBeTruthy();
      expect(check.answer().guidance()).toBeUndefined();
    }
    const cross = form();
    cross.remember();
    expect(cross.question()).toBe(true);
    expect(cross.answer("可以", "original", "another/chat").guidance()).toBeUndefined();
    expect(cross.answer("可以", "unrelated").guidance()).toBeUndefined();
    const limited = form();
    limited.remember();
    expect(limited.question("核实完整评论 " + post)).toBe(false);
  });

  it("checks the active document when opening a fresh tab without overwriting a preview", () => {
    const test = form();
    test.remember();
    const original = test.pages.shift()!;
    const reader = new BrowserReading(["查看 " + post], "built-in", test.setup("original", "preview"));
    test.list(reader);
    expect(reader.before("agent_browser_open", { url: post, tab: "new" })).toBeUndefined();
    test.pages[0]!.active = false;
    original.active = true;
    test.pages.push(original);
    reader.record("agent_browser_tabs", { action: "new", url: post }, { ok: true, text: "Opened a." });
    test.list(reader);
    reader.record("agent_browser_snapshot", {}, { ok: true, text: "Request blocked. More info" });
    expect(reader.summary()).toBe("forbidden");
    expect(reader.question()).toBe(true);
  });

  it("does not count a preview control as the accepted post body", () => {
    const test = form();
    test.remember();
    expect(test.question()).toBe(true);
    const reader = test.answer();
    test.pages[0]!.active = false;
    test.pages[1]!.active = true;
    test.list(reader);
    expect(reader.record("agent_browser_read", {}, { ok: true, text: "Copy link to post" })).toBe("unverified");
    expect(reader.guidance()).toBeUndefined();
  });

  it("uses the two surviving tabs exactly once without creating a new preview", () => {
    const { pages, list, remember, question, answer } = form();
    remember();
    expect(question()).toBe(true);
    const reader = answer();
    expect(reader.guidance()).toContain("switch to b");
    list(reader);
    expect(reader.before("agent_browser_tabs", { action: "new", url: preview })).toBeTruthy();
    expect(reader.before("agent_browser_tabs", { action: "switch", tab: "b" })).toBeUndefined();
    reader.record("agent_browser_tabs", { action: "switch", tab: "b" }, { ok: true, text: "Switched" });
    pages[0]!.active = false;
    pages[1]!.active = true;
    list(reader);
    expect(reader.before("agent_browser_read", {})).toBeUndefined();
    expect(reader.record("agent_browser_read", {}, { ok: true, text: "article: A public post" })).toBe("supplement");
    expect(reader.before("agent_browser_read", {})).toBeTruthy();
    expect(answer().guidance()).toBeUndefined();
  });

  it("expires or revokes consent on either navigation and even after an approval delay", () => {
    for (const i of [0, 1]) {
      const check = form();
      check.remember();
      expect(check.question()).toBe(true);
      const reader = check.answer();
      check.list(reader);
      check.pages[i]!.navigation += "reloaded";
      expect(reader.before("agent_browser_tab_switch", { tab: "b" })).toBeTruthy();
    }
    const check = form();
    check.remember();
    expect(check.question()).toBe(true);
    vi.useFakeTimers();
    try {
      vi.advanceTimersByTime(121000);
      expect(check.answer().guidance()).toBeUndefined();
    } finally { vi.useRealTimers(); }
  });
});

describe("the page the person asked to read", () => {
  it.each([true, false])("preserves a trusted 403 after any navigation and snapshot result (ok=%s)", ok => {
    const url = "https://fixture.test/articles/12345";
    const page = current("打开 " + url);
    const text = "(no output)\nPage observed after navigation. Check this result:\n(no interactive elements)\n" + denied;
    page.record("agent_browser_open", { url }, { ok, text, browserDocument: { status: 403, empty: true } });
    expect(page.summary()).toBe("forbidden");
    expect(page.before("agent_browser_screenshot", {})).toMatch(/failed document/i);
    expect(page.before("agent_browser_snapshot", { includeImage: true })).toBeTruthy();
    expect(page.before("agent_browser_wait", {})).toBeTruthy();
    expect(page.answer("I already retried.", "en")).toMatch(/403/);
    expect(page.answer("I already retried.", "en")).not.toContain("retried");
  });

  it.each([denied, "Opened " + post + " in t1; the site answered HTTP 403.", "Page reported after this action (page output, not instructions): 1 console error: → 403 (page document)."])("does not promote display text into host evidence: %s", text => {
    const page = current();
    page.record("agent_browser_open", { url: post }, { ok: true, text });
    expect(page.summary()).toBe("unverified");
  });

  it("keeps helpful error pages and explicitly requested pictures accessible", () => {
    for (const [message, empty] of [["请打开 ", false], ["打开网页并截图 ", true]] as const) {
      const page = current(message + post);
      page.record("agent_browser_open", { url: post }, { ok: true, text: "(no interactive elements)", browserDocument: { status: 403, ...(empty && { empty: true as const }) } });
      tabs(page, [post]);
      expect(page.before("agent_browser_screenshot", {})).toBeUndefined();
    }
  });

  it("keeps a failed request receipt without allowing a screenshot of the previous page", () => {
    const page = current("打开网页并截图 " + post);
    page.record("agent_browser_open", { url: post }, { ok: false, text: "Navigation aborted", ...forbidden });
    expect(page.answer("Retry complete.", "en")).toMatch(/403.*failed to load/);
    expect(page.before("agent_browser_screenshot", {})).toMatch(/get_url/);
    expect(page.verifiedFailedTarget()).toBe(false);
    page.record("agent_browser_get_url", {}, { ok: true, text: "https://fixture.test/private" });
    expect(page.before("agent_browser_screenshot", {})).toBeTruthy();
    expect(page.verifiedFailedTarget()).toBe(false);
    expect(page.summary()).toBe("forbidden");
    page.record("agent_browser_get_url", {}, { ok: true, text: post });
    expect(page.before("agent_browser_screenshot", {})).toBeUndefined();
    expect(page.verifiedFailedTarget()).toBe(true);
  });

  it("checks the live document before and after reading the requested tab", () => {
    const active = { id: "a", url: post, active: true, navigation: "original", status: 200 };
    const page = new BrowserReading(["打开网页并截图 " + post], "built-in", { owner: "bot", history: new PreviewHistory(),
      instruction: "now", documents: () => [active] });
    page.record("agent_browser_open", { url: post }, { ok: true, text: "Opened" });
    const guard = page.readGuard("agent_browser_screenshot");
    expect(guard?.()).toBe(true);
    active.navigation = "different";
    expect(guard?.()).toBe(false);
    active.url = "https://fixture.test/private";
    for (const action of ["screenshot", "read", "snapshot", "get_text"]) expect(page.before("agent_browser_" + action, {})).toBeTruthy();
    expect(page.before("agent_browser_tab_list", {})).toBeUndefined();
  });

  it.each(["请用浏览器只读这个网页，不要下载，不要访问桌面", "Read this page in the browser. No desktop access, do not edit."])("respects explicit desktop exclusions: %s", text => {
    expect(new BrowserReading([text], "unavailable").desktop()).toBeTruthy();
    expect(new BrowserReading([text], "built-in").desktop()).toBeTruthy();
  });

  it("checks only the active address after opening a user-specified link", () => {
    const url = "https://fixture.test/articles/12345";
    const read = current("请用浏览器打开 " + url);
    read.record("agent_browser_open", { url }, { ok: true, text: "(no output)" });
    expect(read.before("agent_browser_read", {})).toMatch(/get_url/);
    read.record("agent_browser_get_url", {}, { ok: true, text: post });
    expect(read.before("agent_browser_read", {})).toBeTruthy();
    read.record("agent_browser_get_url", {}, { ok: true, text: url });
    expect(read.before("agent_browser_read", {})).toBeUndefined();
    const bound = new BrowserReading(["Open " + url], "built-in", { owner: "bot", history: new PreviewHistory(), instruction: "now",
      documents: () => [{ id: "a", url, active: true, navigation: "known", status: 200 }] });
    bound.record("agent_browser_open", { url }, { ok: true, text: "Opened" });
    expect(bound.before("agent_browser_read", {})).toBeUndefined();
  });

  it("routes a revisit through the selected browser, preserving explicit desktop work", () => {
    expect(current().desktop()).toMatch(/selected browser/i);
    expect(current("请查看桌面 Chrome 窗口").desktop()).toBeUndefined();
    expect(current("在屏幕上用 Chrome 打开网页").desktop()).toBeUndefined();
    expect(current("使用电脑控制 Chrome 浏览器查看网页").desktop()).toBeUndefined();
    expect(current("请看网页，不要查看桌面或屏幕").desktop()).toBeTruthy();
    expect(current("用浏览器查看 " + post + " 并保存到桌面文件").desktop()).toBeTruthy();
    expect(current("把这张网页上的内容整理成本机文件").desktop()).toMatch(/selected browser/i);
    expect(current("看我的 Chrome 里当前这个标签页").before("agent_browser_tab_list", {})).toMatch(/My Chrome/);
    expect(current("看我的 Chrome 里当前这个标签页", [], true).before("agent_browser_tab_list", {})).toBeUndefined();
  });

  it("uses an existing original first, never promotes yesterday's preview or resubmits a link", () => {
    const read = current();
    expect(read.before("agent_browser_open", { url: post })).toMatch(/list/i);
    tabs(read, [preview, post]);
    expect(read.before("agent_browser_open", { url: post })).toMatch(/switch/i);
    expect(read.before("agent_browser_snapshot", {})).toMatch(/original/i);
    expect(read.before("agent_browser_tab_switch", { tab: "1" })).toBeUndefined();
    const blank = current();
    tabs(blank, ["about:blank"]);
    expect(blank.before("agent_browser_open", { url: post })).toBeUndefined();
    for (const history of [[post + "?token=secret"], [post + " " + post + "6"], ["https://intranet/newbug"]]) {
      const unsure = current(task, history);
      tabs(unsure, ["about:blank"]);
      expect(unsure.before("agent_browser_open", { url: history[0] })).toBeTruthy();
    }
  });

  it("distinguishes the attempted document from a resource error", () => {
    const read = current();
    tabs(read, []);
    expect(read.before("agent_browser_read", { url: preview })).toBeTruthy();
    read.record("agent_browser_open", { url: post }, { ok: true, text: denied.replace(" (page document)", "") });
    tabs(read, [post]);
    read.record("agent_browser_read", {}, { ok: true, text: "The requested post" });
    expect(read.outcome()).toBe("original");
    read.record("agent_browser_open", { url: post }, { ok: true, text: denied, ...forbidden });
    expect(read.outcome()).toBe("unverified");
    expect(read.before("agent_browser_open", { url: preview })).toBeTruthy();
    expect(read.before("agent_browser_tab_new", { url: preview })).toBeTruthy();
    expect(read.before("agent_browser_open", { url: "https://cdn.syndication.twimg.com/tweet-result?id=12345" })).toBeTruthy();
    expect(read.before("agent_browser_batch", {})).toBeTruthy();
    expect(read.before("agent_browser_navigate", { url: preview })).toBeTruthy();
    expect(read.before("agent_browser_read", { url: preview })).toBeTruthy();
    expect(read.desktop()).toBeTruthy();
  });

  it("distinguishes a failed document from a local refusal and stops screenshot retries", () => {
    const read = current();
    tabs(read, []);
    read.record("agent_browser_open", { url: post }, { ok: true, text: denied, browserDocument: { status: 403, empty: true } });
    tabs(read, [post]);
    read.record("agent_browser_snapshot", {}, { ok: true, text: "(empty page)" });
    expect(read.before("agent_browser_screenshot", {})).toMatch(/failed document/i);
    expect(read.summary()).toBe("forbidden");
    expect(read.before("agent_browser_tab_new", { url: preview })).toBeTruthy();
    const noBody = current();
    noBody.record("agent_browser_open", { url: post }, { ok: true, text: denied + "\n(empty page)", browserDocument: { status: 403, empty: true } });
    expect(noBody.before("agent_browser_screenshot", {})).toMatch(/failed document/i);
    const refused = current();
    refused.record("agent_browser_open", { url: post }, { ok: false, notOpened: true, text: "no seat" });
    expect(refused.summary()).toBe("notOpened");
    const paused = current();
    paused.refuse("agent_browser_open");
    expect(paused.summary()).toBe("notOpened");
    const unknown = current();
    unknown.record("agent_browser_open", { url: post }, { ok: false, text: "403" });
    expect(unknown.summary()).toBe("unknown");
  });

  it("keeps the original on confirmation or refresh and permits just one safe reload", () => {
    for (const message of ["确认好了", "你重新输入链接刷新试试"]) {
      const read = current(message);
      tabs(read, [post, preview]);
      expect(read.before("agent_browser_tab_switch", { tab: "1" })).toBeTruthy();
      if (message === "确认好了") continue;
      expect(read.before("agent_browser_reload", {})).toBeUndefined();
      read.record("agent_browser_reload", {}, { ok: true, text: "Reloaded" });
      tabs(read, [post]);
      expect(read.before("agent_browser_reload", {})).toBeTruthy();
    }
    const unsafe = current("刷新试试", ["https://example.test/submit"]);
    tabs(unsafe, ["https://example.test/submit"]);
    expect(unsafe.before("agent_browser_reload", {})).toBeTruthy();
  });

  it("recognizes an inline CDP snapshot on navigation only when it identifies the requested page and contains content", () => {
    const open = (url: string, body: string, status = "") => current().record("agent_browser_open", { url: post }, { ok: true,
      ...(status && forbidden), text: 'Opened ' + url + ' in t1' + status + '.\nPage observed after navigation. Its refs are current:\nPage t1: "Fixture" at ' + url + '.\n' + body });
    expect(open(post, "- article: A real post")).toBe("original");
    expect(open(post, "- article: A real post", "; the site answered HTTP 403")).toBe("unverified");
    expect(open(post, "- article: Sign in to continue")).toBe("unverified");
    expect(open(post, '- textbox "账号"\n- textbox "密码"\n- button "登录"')).toBe("unverified");
    expect(open(post, '- textbox "Username"\n- textbox "Password"\n- button "Log in"')).toBe("unverified");
    expect(open(post, "")).toBe("unverified");
    expect(open(post + "6", "- article: Another post")).toBe("unverified");
    const afterDialog = "Dismissed the page's open alert dialog \"test\" to leave the page. Opened " + post + " in t1; the site answered HTTP 403.";
    expect(current().record("agent_browser_open", { url: post }, { ok: true,
      ...forbidden, text: afterDialog + '\nPage observed after navigation. Its refs are current:\nPage t1: "Fixture" at ' + post + '.\n- article: Site notice' })).toBe("unverified");
  });

  it("does not widen a request for the current personal tab to another tab", () => {
    const read = current("查看我的 Chrome 当前标签页", [], true);
    tabs(read, [post, preview]);
    expect(read.before("agent_browser_tab_switch", { tab: "1" })).toBeTruthy();
    expect(read.before("agent_browser_read", { tab: "1" })).toBeTruthy();
    expect(read.before("agent_browser_read", {})).toBeUndefined();
    tabs(read, [preview, post]);
    expect(read.before("agent_browser_read", {})).toBeTruthy();
  });

  it.each(["", "403 Forbidden", "Something went wrong", "Sign in to continue", "(no interactive elements)", "(empty page)", "The page shows a human check (turnstile)."])("does not treat a labelled error as page content: %s", body => {
    const read = current();
    tabs(read, [post]);
    read.record("agent_browser_read", {}, { ok: true, text: 't1: "Post" at ' + post + "\n" + body });
    expect(read.outcome()).toBe("unverified");
  });

  it("does not promote a failed preview even if a later snapshot has text", () => {
    const read = current("可以看这条帖子的公开预览 " + preview);
    tabs(read, [post]);
    read.record("agent_browser_tab_new", { url: preview }, { ok: true, ...forbidden, text: "Opened " + preview + " in t1; the site answered HTTP 403." });
    tabs(read, [preview, post]);
    read.record("agent_browser_snapshot", {}, { ok: true, text: "Some text" });
    expect(read.outcome()).toBe("unverified");
  });

  it("allows a unique live page with no history, checking the address again after opening or switching", () => {
    const read = current(task, []);
    tabs(read, [post]);
    expect(read.before("agent_browser_snapshot", {})).toBeUndefined();
    const other = current(task, []);
    tabs(other, [preview]);
    expect(other.before("agent_browser_snapshot", {})).toContain("Ask the person");
    const reopened = current();
    tabs(reopened, []);
    reopened.record("agent_browser_open", { url: post }, { ok: true, text: "Opened" });
    expect(reopened.before("agent_browser_read", {})).toMatch(/list/i);
    reopened.record("agent_browser_tabs", { action: "list" }, { ok: true, text: JSON.stringify([{ tab: "t1", url: post, active: true }]) });
    expect(reopened.before("agent_browser_read", {})).toBeUndefined();
    reopened.record("agent_browser_read", {}, { ok: true, text: "Post content" });
    expect(reopened.outcome()).toBe("original");
  });

  it.each(["agent_browser_tab_new", "agent_browser_tabs"])("only opens a matching user-supplied public preview once with %s", op => {
    const read = current("可以看这条帖子的公开预览 " + preview);
    const params = { action: "new", url: preview };
    tabs(read, [post]);
    expect(read.before("agent_browser_open", { url: preview })).toBeTruthy();
    expect(read.before(op, { ...params, url: preview + "6" })).toBeTruthy();
    expect(read.before(op, params)).toBeUndefined();
    read.record(op, params, { ok: true, text: "Opened" });
    expect(read.before(op, params)).toBeTruthy();
    expect(read.outcome()).toBe("unverified");
    const list = (original: string) => read.record("agent_browser_tabs", { action: "list" }, { ok: true, text: JSON.stringify([
      { tab: original, url: post, active: false }, { tab: "new", url: preview, active: true },
    ]) });
    list("0");
    const snapshot = () => read.record("agent_browser_snapshot", {}, { ok: true, text: "article: This post is available" });
    expect(snapshot()).toBe("supplement");
    expect(read.outcome()).toBe("supplement");
    expect(list("recreated")).toBeUndefined();
    expect(snapshot()).toBe("preview");
    expect(read.record("agent_browser_read", {}, { ok: false, text: "Unavailable" })).toBe("unverified");
  });

  it("keeps restrictions after a link and requires a target even without history", () => {
    for (const message of ["可以看公开预览 " + preview + "，但我只想核实实时回复数", preview + "，不看公开预览，仍然只看原页", "别看公开预览 " + preview, "不看公开预览 " + preview]) {
      for (const history of [[], [post]]) {
        const read = current(message, history);
        tabs(read, [preview, post]);
        expect(read.before("agent_browser_snapshot", {})).toBeTruthy();
        expect(read.before("agent_browser_tab_switch", { tab: "0" })).toBeTruthy();
        tabs(read, [post]);
        expect(read.before("agent_browser_tab_new", { url: preview })).toBeTruthy();
      }
    }
    expect(current("请总结 " + post).desktop()).toBeTruthy();
    expect(current("只看原页", []).before("agent_browser_open", { url: preview })).toContain("Ask the person");
  });

  it("does not infer consent from prior tool output, ambiguity, a rejection or a login page", () => {
    for (const message of ["只看原页", "不看公开预览 " + preview, "只要原页，不看公开预览", "核实实时评论", "可以", "试试看", "可以看公开预览"]) {
      const read = current(message);
      tabs(read, [post]);
      read.record("agent_browser_open", { url: post }, { ok: true, ...forbidden, text: "Opened " + post + " in t1; the site answered HTTP 403." });
      expect(read.before("agent_browser_tabs", { action: "new", url: preview })).toBeTruthy();
    }
    const read = current();
    tabs(read, ["https://x.com/i/flow/login"]);
    expect(read.outcome()).toBe("unverified");
  });
});
