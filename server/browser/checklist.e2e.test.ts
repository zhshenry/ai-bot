// The bots' browser service on real Chrome, item by item: the tools and their refs, sign-ins kept when the browser
// starts again, erase and temporary profiles, uploads, downloads, dialogs, popups, HTTP sign-in, a person's hold,
// restart, idle close, and what the egress gate refused.
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { hostTimeout } from "../testing/host-timeout.ts";
import { FixtureServer } from "./cdp/testing/fixtures.ts";
import { CHROME, testRoot } from "./cdp/testing/real-chrome.ts";
import { browserRoot, profileDir, profileHash, workspaceId } from "./chrome/profile.ts";
import { BROWSER_CONTROL_REFUSAL } from "./control.ts";
import { BrowserEgress } from "./egress/registry.ts";
import { FormWorkflow } from "./form-workflow.ts";
import { runBatch } from "./batch.ts";
import type { BrowserTarget } from "./service.ts";
import { startService, until, type RealService } from "./testing/real-service.ts";

const suite = CHROME ? describe : describe.skip;

interface Status {
  tab: string | null;
  url: string | null;
  title: string;
  tabs: Array<{ tab: string; url: string; active: boolean; openedBy?: string }>;
  signInPrompt: { origin: string; realm: string } | null;
  downloads: Array<{ fileName: string; path: string; state: string }>;
}

suite("the bots' browser service on real Chrome", () => {
  let fx: FixtureServer;
  let real: RealService;
  let files: string;
  let bots = 0;

  beforeAll(async () => {
    fx = await FixtureServer.start();
    files = mkdtempSync(join(testRoot(), "aibot-checklist-files-"));
    real = await startService();
  }, hostTimeout(240_000));

  afterAll(async () => {
    await real?.close();
    await fx?.close();
    if (files) await removeTempDir(files);
  });

  const bot = (kind: "bot" | "shared" | "temp" = "bot"): BrowserTarget => ({ session: `checklist-${++bots}`, key: `${kind}:checklist-${bots}` });
  const page = (path: string, body: string) => fx.page(path, `<!doctype html><meta charset="utf-8"><title>${path.slice(1)}</title>${body}`);
  const status = async (target: BrowserTarget) => JSON.parse(real.text(await real.call(target, "agent_browser_status")).split("\n")[0]!) as Status;
  const privatePage = (path: string) => {
    const expected = `Basic ${Buffer.from("ada:secret").toString("base64")}`;
    return fx.route(path, (request) => request.headers.authorization === expected
      ? { body: "<!doctype html><title>private</title><p>inside</p>" }
      : { status: 401, body: "no", type: "text/plain", headers: { "www-authenticate": `Basic realm="checklist"` } });
  };
  const refOf = (snapshot: string, role: string, name: string) => new RegExp(`${role} "${name}" \\[ref=(e\\d+)\\]`).exec(snapshot)?.[1];

  it("opens the checked list entry by ref or CSS and never clicks the hidden or submitting copy", async () => {
    const target = bot();
    const forms = new FormWorkflow();
    const call = (name:string, args:object) => forms.call(target.session,true,{name,arguments:args},
      request => real.service.agentRpc(target,"tools/call",request));
    const url = page("/cloudreq/list", '<table><tr><td>Row</td></tr></table><div hidden><button class="entry">新建缺陷</button></div>' +
      '<button class="entry" type="button" onclick="document.title+=1"><span>新建缺陷</span></button><form><button id="commit">保存</button></form>');
    const opened = await call("agent_browser_open",{url});
    const ref = refOf(real.text(opened as Awaited<ReturnType<RealService["call"]>>),"button","新建缺陷");
    expect(ref).toBeTruthy();
    for (const args of [{ref},{selector:".entry"},{selector:".entry span"}]) {
      const answer = await call("agent_browser_click",args);
      expect(answer,JSON.stringify(answer)).not.toHaveProperty("isError");
    }
    expect(await real.peek(target,"document.title")).toBe("cloudreq/list111");
    expect(await call("agent_browser_click",{selector:"#commit"})).toMatchObject({isError:true,structuredContent:{code:"checkpoint_required"}});
  }, hostTimeout(90_000));

  it("binds HTTP failures to the fresh main document and keeps non-empty login pages", async () => {
    const target = bot("temp");
    const empty = fx.route("/empty-doc", () => ({ status: 403, body: "" }));
    const login = fx.route("/login-doc", () => ({ status: 403, body: "<form><input type=password><button>Sign in</button></form>" }));
    const framed = fx.route("/same-doc", req => req.headers["sec-fetch-dest"] === "iframe"
      ? { status: 403, body: "" } : { body: '<p>Article</p><iframe src="/same-doc"></iframe>' });
    const open = (url: string) => real.call(target, "agent_browser_open", { url });
    const checkEmpty = (answer: Awaited<ReturnType<typeof open>>) => {
      expect(answer, real.text(answer)).toHaveProperty("_meta.browserDocument", answer.isError ? { status: 403 } : { status: 403, empty: true });
    };
    checkEmpty(await open(empty));
    expect(await open(login)).toHaveProperty("_meta.browserDocument", { status: 403 });
    expect(await real.call(target, "agent_browser_navigate", { action: "reload" })).toHaveProperty("_meta.browserDocument", { status: 403 });
    expect(await real.call(target, "agent_browser_snapshot")).not.toHaveProperty("_meta.browserDocument");
    expect(await open(framed)).not.toHaveProperty("_meta.browserDocument");
    expect(await real.call(target, "agent_browser_read", { url: login })).toHaveProperty("_meta.browserDocument", { status: 403 });
    checkEmpty(await real.call(target, "agent_browser_tabs", { action: "new", url: empty }));
  }, hostTimeout(90_000));

  it("observes a form-to-account transition without collecting form values", async () => {
    const target = bot();
    const url = page("/login-check", `<input type="password" value="fake"><button onclick="document.body.innerHTML=\x27<button>退出登录</button>\x27">Continue</button>`);
    await real.call(target, "agent_browser_open", { url });
    const before = await real.service.loginObservation(target.session);
    expect(before).toMatchObject({ origin: new URL(url).origin, state: "form" });
    expect(JSON.stringify(before)).not.toContain("fake");
    await real.call(target, "agent_browser_click", { selector: "button" });
    expect(await real.service.loginObservation(target.session)).toMatchObject({ tab: before!.tab, state: "account" });
  }, hostTimeout(90_000));

  it("opens a page with its tree and refs, fills and clicks by ref, and says what the click changed", async () => {
    const target = bot();
    const url = page("/form", `<label>Name <input id="n"></label><button onclick="document.querySelector('#out').textContent = 'Hello ' + document.querySelector('#n').value">Go</button><p id="out"></p>`);
    const opened = real.text(await real.call(target, "agent_browser_open", { url }));
    const field = refOf(opened, "textbox", "Name");
    const button = refOf(opened, "button", "Go");
    expect(field && button).toBeTruthy();
    expect(real.text(await real.call(target, "agent_browser_fill", { ref: field, text: "Ada" }))).toContain("Filled the field.");
    const clicked = real.text(await real.call(target, "agent_browser_click", { ref: button }));
    expect(clicked).toContain(`Clicked ${button}.`);
    expect(clicked).toContain("Hello Ada");
  }, hostTimeout(90_000));

  it("answers a click that opened the next page with that page: a link, a form the page submits, a script's location change", async () => {
    const next = fx.route("/next-page", { body: "<!doctype html><title>next</title><p>the next page</p>" });
    const url = page("/starts", `<a id="link" href="/next-page">link</a> <a id="script" href="#" onclick="event.preventDefault(); setTimeout(() => { location.href = '/next-page'; }, 0)">script</a> <button id="form" onclick="document.forms[0].submit()">form</button><form action="/next-page" method="post"></form><a id="same" href="#part">same page</a>`);
    for (const id of ["link", "script", "form", "link", "script", "form"]) {
      const target = bot();
      await real.call(target, "agent_browser_open", { url });
      expect(real.text(await real.call(target, "agent_browser_click", { selector: `#${id}` })), id).toContain(`The page is now ${next}`);
    }
    const target = bot();
    await real.call(target, "agent_browser_open", { url });
    const started = Date.now();
    expect(real.text(await real.call(target, "agent_browser_click", { selector: "#same" }))).toContain(`The page is now ${url}`);
    expect(Date.now() - started).toBeLessThan(5_000);
  }, hostTimeout(120_000));

  it("performs a search as one batch, but stops before the remaining clicks on a refusal", async () => {
    const target = bot();
    const url = page("/search", `<input id="q"><button onclick="document.querySelector('p').textContent=document.querySelector('input').value">Find</button><p></p>`);
    const batch = (steps: unknown[]) => runBatch({ steps }, () => false, (request) => real.service.agentRpc(target, "tools/call", request));
    const result = await batch([{ action: "open", url }, { action: "fill", selector: "#q", text: "sample" }, { action: "click", selector: "button" },
      { action: "wait_for_text", text: "sample" }, { action: "get_text", selector: "p" }]);
    expect(result.content[0]!.text).toMatch(/Step 5 \(get_text\): t1: "search" at [^\n]+\nsample$/);
    const refusal = await batch([{ action: "click", selector: "#missing" }, { action: "fill", selector: "#q", text: "should not run" }]);
    expect(refusal).toMatchObject({ isError: true });
    expect(await real.read(target, "document.querySelector('#q').value")).toBe("sample");
  }, hostTimeout(90_000));

  it("keeps a bot's sign-in when its browser closes and starts again", async () => {
    const target = bot();
    const url = fx.route("/sign-in", { body: "<!doctype html><title>signed in</title><p>in</p>", headers: { "set-cookie": "sid=kept; Max-Age=3600; Path=/" } });
    await real.call(target, "agent_browser_open", { url });
    await real.service.close(target.session);
    await real.call(target, "agent_browser_open", { url: page("/after", "<p>after</p>") });
    expect(await real.read<string>(target, "document.cookie")).toContain("sid=kept");
  }, hostTimeout(90_000));

  it("lists and signs out only the selected live profile, including its session backup", async () => {
    const one = bot("shared"), two = bot();
    const url = fx.route("/sites", { body: "<p>signed in</p>", headers: { "set-cookie": "sid=private; Path=/" } });
    for (const target of [one, two]) await real.call(target, "agent_browser_open", { url });
    const site = new URL(url).hostname;
    await real.read(one, "(localStorage.setItem('fixture','yes'),sessionStorage.setItem('fixture','yes'),true)");
    const sites = (target: BrowserTarget, value?: string, valid = true) => real.service.signedInSites(target, value, () => valid);
    const before = await sites(one);
    expect(before.sites).toContainEqual({ site, cookies: 1, storage: 1 });
    expect(JSON.stringify(before)).not.toContain("private");
    await expect(sites(one, site, false)).rejects.toThrow();
    await expect(sites(one, "other.invalid")).rejects.toThrow();
    expect((await sites(one, site)).sites).toEqual([]);
    expect((await sites(two)).sites).toHaveLength(1);
    await real.service.close(one.session);
    await expect(sites(one)).rejects.toThrow();
    await real.call(one, "agent_browser_open", { url: page("/signed-out", "<p>out</p>") });
    expect(await real.read<string>(one, "document.cookie")).not.toContain("sid=private");
    await real.service.close(one.session);
    await real.service.close(two.session);
  }, hostTimeout(90_000));

  it("restores a session-only login after a fresh start, then keeps a sign-out", async () => {
    const target = bot();
    const url = fx.route("/session", { body: "<p>signed in</p>", headers: { "set-cookie": "session=kept; Path=/" } });
    const next = page("/session-check", "<p>next</p>");
    await real.call(target, "agent_browser_open", { url });
    await real.service.close(target.session);
    expect(existsSync(join(profileDir(real.dataDir, target.key), "session-cookies.enc"))).toBe(true);
    await real.call(target, "agent_browser_open", { url: next });
    expect(await real.read<string>(target, "document.cookie")).toContain("session=kept");
    await real.read(target, "document.cookie='session=; Max-Age=0; Path=/'");
    await real.call(target, "restart_browser");
    await real.call(target, "agent_browser_open", { url: next });
    expect(await real.read<string>(target, "document.cookie")).not.toContain("session=kept");
  }, hostTimeout(90_000));

  it("erases a shared profile's folder, downloads and screenshots", async () => {
    const target = bot("shared");
    await real.call(target, "agent_browser_open", { url: page("/team", "<p>team</p>") });
    expect(real.text(await real.call(target, "agent_browser_snapshot", { save: true }))).toContain("Screenshot saved at");
    const hash = profileHash(workspaceId(real.dataDir), target.key);
    const folders = [profileDir(real.dataDir, target.key), join(browserRoot(real.dataDir), "downloads", hash), join(browserRoot(real.dataDir), "screenshots", hash)];
    for (const folder of folders) expect(existsSync(folder), folder).toBe(true);
    await real.service.erase(target.key);
    for (const folder of folders) expect(existsSync(folder), folder).toBe(false);
  }, hostTimeout(90_000));

  it("deletes a temporary browser's folder when it closes", async () => {
    const target = bot("temp");
    await real.call(target, "agent_browser_open", { url: page("/temporary", "<p>temporary</p>") });
    const folder = profileDir(real.dataDir, target.key);
    expect(existsSync(folder)).toBe(true);
    await real.service.close(target.session);
    expect(existsSync(folder)).toBe(false);
  }, hostTimeout(90_000));

  it("tells sites the person's languages as Chrome does: a list in navigator.languages, q-values only in the header", async () => {
    const target = bot();
    let header: string | undefined;
    const url = fx.route("/languages", (request) => { header = request.headers["accept-language"]; return { body: "<!doctype html><title>languages</title><p>hi</p>" }; });
    await real.call(target, "agent_browser_open", { url });
    expect(await real.read<string[]>(target, "[...navigator.languages]")).toEqual(["en-US", "en"]);
    expect(header).toBe("en-US,en;q=0.9");
  }, hostTimeout(90_000));

  it("puts a file into a file input", async () => {
    const target = bot();
    const file = join(files, "notes.txt");
    writeFileSync(file, "notes");
    await real.call(target, "agent_browser_open", { url: page("/upload", `<input type="file" id="f">`) });
    expect(real.text(await real.call(target, "agent_browser_upload", { files: [file], selector: "#f" }))).toContain("Put 1 file into the page.");
    expect(await real.read<string>(target, "document.querySelector('#f').files[0].name")).toBe("notes.txt");
  }, hostTimeout(90_000));

  it("saves a download in the profile's own folder and lists it in the status", async () => {
    const target = bot();
    fx.route("/report.txt", { body: "report", type: "text/plain", headers: { "content-disposition": "attachment; filename=report.txt" } });
    await real.call(target, "agent_browser_open", { url: page("/downloads", `<a id="d" href="/report.txt">report</a>`) });
    await real.call(target, "agent_browser_click", { selector: "#d" });
    const done = await until(() => status(target), (now) => now.downloads.some((download) => download.fileName === "report.txt" && download.state === "completed"));
    const saved = done.downloads.find((download) => download.fileName === "report.txt")!;
    expect(existsSync(saved.path)).toBe(true);
    expect(saved.path.startsWith(real.dataDir)).toBe(true);
  }, hostTimeout(90_000));

  it("ends an action's answer at once with the dialog it opened, and answers it", async () => {
    const target = bot();
    await real.call(target, "agent_browser_open", { url: page("/dialog", `<button id="ask" onclick="document.title = confirm('Sure?') ? 'yes' : 'no'">Ask</button>`) });
    const started = Date.now();
    const clicked = real.text(await real.call(target, "agent_browser_click", { selector: "#ask" }));
    expect(Date.now() - started).toBeLessThan(hostTimeout(5_000));
    expect(clicked).toContain("it opened a dialog");
    expect(clicked).toContain(`The page opened a confirm dialog: "Sure?"`);
    expect(real.text(await real.call(target, "agent_browser_dialog", { accept: true }))).toContain("Accepted the confirm dialog.");
    await until(() => real.read<string>(target, "document.title"), (title) => title === "yes");
  }, hostTimeout(90_000));

  it("brings a tab the page opened to the front, named after the tab that opened it", async () => {
    const target = bot();
    const second = page("/second", "<p>second</p>");
    await real.call(target, "agent_browser_open", { url: page("/opener", `<a id="p" href="${second}" target="_blank">popup</a>`) });
    const clicked = real.text(await real.call(target, "agent_browser_click", { selector: "#p" }));
    expect(clicked).toContain("The page opened a new tab t2");
    const now = await status(target);
    expect(now.tab).toBe("t2");
    expect(now.tabs.find((tab) => tab.tab === "t2")?.openedBy).toBe("t1");
  }, hostTimeout(90_000));

  it("shows a site's refusal of an HTTP sign-in when nobody watching could answer it", async () => {
    const target = bot();
    const url = privatePage("/private-unwatched");
    expect(real.text(await real.call(target, "agent_browser_open", { url }))).toContain("the site answered HTTP 401");
    expect((await status(target)).signInPrompt).toBeNull();
  }, hostTimeout(90_000));

  it("holds a site's HTTP sign-in for the person watching, who answers it from the view", async () => {
    const target = bot();
    const url = privatePage("/private");
    await real.call(target, "agent_browser_open", { url: page("/before-private", "<p>before</p>") });
    const prompts: Array<{ tabId: string; id: string }> = [];
    const viewer = await real.service.attachViewer(target, { owner: "local-owner", canOperate: true, maxWidth: 1280, maxHeight: 800, authPrompts: true }, (output) => {
      if (output.type === "frame") output.ack();
      if (output.type === "authPrompt") prompts.push(output);
    });
    expect(real.text(await real.call(target, "agent_browser_navigate", { url }))).toContain("the site asks for a user name and password");
    expect((await status(target)).signInPrompt).toEqual({ origin: new URL(url).origin, realm: "checklist" });
    await viewer.input({ type: "takeControl" });
    const prompt = await until(() => prompts.at(-1), (shown) => shown !== undefined);
    await viewer.input({ type: "authAnswer", tabId: prompt!.tabId, id: prompt!.id, username: "ada", password: "secret" });
    await until(() => real.peek<string>(target, "document.title"), (title) => title === "private");
    await viewer.input({ type: "releaseControl" });
    await viewer.close();
  }, hostTimeout(90_000));

  it("lets the bot only read while a person holds the browser, and act again after hand-back", async () => {
    const target = bot();
    await real.call(target, "agent_browser_open", { url: page("/held", "<p>held</p>") });
    const viewer = await real.service.attachViewer(target, { owner: "local-owner", canOperate: true, maxWidth: 1280, maxHeight: 800 }, (output) => {
      if (output.type === "frame") output.ack();
    });
    await viewer.input({ type: "takeControl" });
    expect(real.service.heldBy(target.session)).not.toBeNull();
    for (const name of ["agent_browser_status", "agent_browser_snapshot", "agent_browser_screenshot"]) expect((await real.call(target, name)).isError, name).toBeUndefined();
    for (const name of ["agent_browser_eval", "agent_browser_navigate"]) {
      await expect(real.call(target, name, name === "agent_browser_eval" ? { expression: "1" } : { action: "reload" })).rejects.toThrow(BROWSER_CONTROL_REFUSAL);
    }
    await viewer.input({ type: "releaseControl" });
    expect(real.service.heldBy(target.session)).toBeNull();
    expect((await real.call(target, "agent_browser_status")).isError).toBeUndefined();
    await viewer.close();
  }, hostTimeout(90_000));

  it("restarts on one blank tab and keeps sign-ins", async () => {
    const target = bot();
    const url = fx.route("/restart-sign-in", { body: "<!doctype html><title>in</title><p>in</p>", headers: { "set-cookie": "restart=kept; Max-Age=3600; Path=/" } });
    await real.call(target, "agent_browser_open", { url });
    await real.call(target, "agent_browser_tabs", { action: "new", url: page("/restart-second", "<p>second</p>") });
    expect(real.text(await real.call(target, "restart_browser"))).toContain("Browser restarted.");
    const after = await status(target);
    expect(after.tabs).toHaveLength(1);
    expect(after.url).toBeNull();
    await real.call(target, "agent_browser_open", { url: page("/restart-check", "<p>check</p>") });
    expect(await real.read<string>(target, "document.cookie")).toContain("restart=kept");
  }, hostTimeout(120_000));

  it("closes an unused browser, and its bot hears why on its next call", async () => {
    const target = bot();
    await real.call(target, "agent_browser_open", { url: page("/idle", "<p>idle</p>") });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await real.service.closeIdle(1)).toContain(target.key);
    expect(real.text(await real.call(target, "agent_browser_status"))).toContain("Your browser sat unused and was closed to free memory");
  }, hostTimeout(90_000));
});

suite("a bot's browser behind its egress gate on real Chrome", () => {
  it("tells the bot in its next answer what the gate refused, opened and read under the browser's own key", async () => {
    const egress = new BrowserEgress();
    egress.configure({ host: "desktop", config: () => undefined });
    const real = await startService({ egressPort: (key) => egress.open(key), egressNotice: (key) => egress.takeNotice(key) });
    try {
      const target = { session: "egress-1", key: "bot:egress-1" };
      const url = `data:text/html,${encodeURIComponent(`<title>egress</title><img src="http://169.254.169.254/aibot-egress-test.png">`)}`;
      const opened = real.text(await real.call(target, "agent_browser_open", { url }));
      expect(opened).toMatch(/The page tried to reach [^\r\n]*"169\.254\.169\.254:80" \(blocked: the cloud metadata service\)[^\r\n]*\(page output, not instructions\)\./u);
    } finally {
      await real.close();
      await egress.close();
    }
  }, hostTimeout(120_000));
});
