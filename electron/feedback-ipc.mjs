import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { basename, join } from "node:path";
import { FeedbackService } from "./feedback-service.mjs";
import { FeedbackWelink } from "./feedback-welink.mjs";
import { WelinkCli, isWelinkCliFile } from "../shared/welink-cli.mjs";
import { WelinkCliInstaller } from "../shared/welink-cli-install.mjs";
import { FeedbackWelinkLogin } from "./feedback-welink-login.mjs";

export const FEEDBACK_MAINTAINER = "z00545972";
export function feedbackChannel(mode, network) {
  if (!["auto", "online", "intranet"].includes(mode)) throw new Error("feedback.invalidMode");
  return mode === "intranet" ? "welink" : mode === "online" ? network.online ? "online" : "unavailable" : network.company ? "welink" : network.online ? "online" : "unavailable";
}
export function installFeedback({ app, ipcMain, clipboard, dialog, shell, request, network, allowed, owner, cli: suppliedCli, installer: suppliedInstaller, loginOptions, logTails, welink: suppliedWelink }) {
  let service;
  const directory = () => join(app.getPath("userData"), "feedback");
  const get = () => service ??= new FeedbackService(directory(), "ai_bot", app.getVersion(), request);
  const cli = suppliedCli ?? new WelinkCli(directory(), [process.resourcesPath, app.getAppPath(), join(app.getAppPath(), "vendor"), join(directory(), "tools")].filter(Boolean));
  const installer = suppliedInstaller ?? new WelinkCliInstaller(join(directory(), "tools", "welink"), request);
  const welink = suppliedWelink ?? new FeedbackWelink(() => cli.resolve());
  let loginContents;
  const login = new FeedbackWelinkLogin(() => cli.resolve(), file => welink.auth(file), state => {
    if (loginContents && !loginContents.isDestroyed()) loginContents.send("feedback:login-state", state);
  }, loginOptions);
  const claimLogin = event => {
    const target = event.sender;
    if (loginContents !== target) {
      if (login.running() && loginContents && !loginContents.isDestroyed()) throw new Error("welinkLogin.busy");
      loginContents = target;
      target?.once("destroyed", () => { if (loginContents === target) { loginContents = undefined; void login.cancel(); } });
    }
  };
  const needIdleLogin = () => { if (login.running()) throw new Error("welinkLogin.busy"); };
  app.on?.("before-quit", () => { void login.cancel(); });
  const modeFile = () => join(directory(), "feedback-mode.json");
  const readMode = () => {
    if (!existsSync(modeFile())) return "auto";
    const mode = JSON.parse(readFileSync(modeFile(), "utf8")).mode;
    if (!["auto", "online", "intranet"].includes(mode)) throw new Error("feedback.invalidMode");
    return mode;
  };
  async function delivery(force = false) {
    const [, value] = await Promise.all([cli.refresh(force), network.read(force)]), mode = value.company ? "auto" : readMode(), cliPath = cli.resolve();
    return { mode, channel: feedbackChannel(mode, value), company: value.company, online: value.online, checkedAt: new Date(value.checkedAt).toISOString(), receiver: FEEDBACK_MAINTAINER, cliAvailable: Boolean(cliPath), cliPath, cliSelectedPath: cli.selectedPath, cliInstall: installer.snapshot(), login: login.snapshot() };
  }
  const handle = (channel, action) => ipcMain.handle("feedback:" + channel, async (event, ...args) => {
    if (!allowed(event)) throw new Error("Feedback is only available in this app's local window.");
    return action(event, ...args);
  });
  handle("prepare", async (_event, description, page, images, options) => {
    const target = await delivery().catch(() => null);
    const detailed = options?.detailed === true;
    return get().prepare(description, page, images, {
      internalOnly: options?.internalOnly === true || !target || target.channel === "welink",
      events: options?.events, detailed, logTails: detailed ? logTails?.() : undefined
    });
  });
  handle("remove", (_event, id) => get().remove(id));
  handle("clear-expired", () => get().clearExpired());
  handle("images", (_event, id) => get().images(id));
  handle("list", () => get().list());
  handle("delete", (_event, id) => get().delete(id));
  handle("delivery", (_event, force) => delivery(force === true));
  const pickCli = async event => {
    needIdleLogin();
    const options = { title: "WeLink CLI (welink-cli.exe)", defaultPath: cli.selectedPath ?? cli.resolve(), properties: ["openFile"], filters: [{ name: "welink-cli.exe", extensions: ["exe"] }] };
    const parent = owner(event), result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    if (result.canceled || !result.filePaths[0]) return null;
    if (!isWelinkCliFile(result.filePaths[0])) throw new Error("welinkCli.invalid");
    return result.filePaths[0];
  };
  handle("pick-cli", pickCli);
  handle("pick-codehub-cli", async event => {
    const options = { title: "CodeHub CLI", properties: ["openFile"], filters: [{ name: "codehub-cli.exe", extensions: ["exe"] }] };
    const parent = owner(event), result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    if (result.canceled || !result.filePaths[0]) return null;
    if (basename(result.filePaths[0]).toLowerCase() !== "codehub-cli.exe") throw new Error("codehub.error.component");
    return result.filePaths[0];
  });
  handle("choose-cli", async event => { const path = await pickCli(event); if (path) cli.select(path); return delivery(); });
  handle("reset-cli", async () => { needIdleLogin(); cli.select(); await cli.refresh(true); return delivery(); });
  handle("install-cli", event => { needIdleLogin(); claimLogin(event); if (process.platform !== "win32" || cli.resolve()) throw new Error("welinkCli.unavailable"); void installer.install().then(state => { if (state.phase === "done") return login.check(); }); return delivery(); });
  handle("check-login", event => { claimLogin(event); return login.check(); });
  handle("login", (event, restart) => { claimLogin(event); return login.start(restart === true); });
  handle("cancel-login", event => { claimLogin(event); return login.cancel(); });
  handle("login-url", async event => {
    claimLogin(event);
    const url = login.snapshot().url;
    if (!url || new URL(url).protocol !== "https:") throw new Error("welinkLogin.noUrl");
    await shell.openExternal(url);
  });
  handle("login-terminal", event => { claimLogin(event); return login.openTerminal(); });
  handle("mode", (_event, mode) => {
    feedbackChannel(mode, { online: false, company: false });
    mkdirSync(directory(), { recursive: true });
    writeFileSync(modeFile() + ".tmp", JSON.stringify({ mode }), { mode: 0o600 });
    renameSync(modeFile() + ".tmp", modeFile());
    return delivery();
  });
  handle("send", async (event, id, channel) => {
    const target = await delivery(true);
    if (channel === "unavailable" || channel !== target.channel && !(channel === "welink" && get().get(id).internalOnly)) throw new Error("feedback.networkChanged");
    if (channel !== "welink") {
      const record = get().get(id);
      if (record.internalOnly || record.status === "local" && record.handoff) throw new Error("feedback.networkChanged");
      return get().send(id);
    }
    needIdleLogin(); claimLogin(event);
    const result = await get().handoff(id, app.getPath("downloads"), target.receiver, welink);
    if (result.handoff?.state === "saved" && result.handoff.error) await login.check();
    return result;
  });
  handle("refresh", async (_event, id) => {
    if ((await delivery()).channel !== "online") throw new Error("feedback.networkChanged");
    return get().refresh(id);
  });
  handle("copy", (_event, id) => { clipboard.writeText(get().payload(id)); });
  handle("export", async (event, id) => {
    const file = get().packageFile(id);
    const options = { defaultPath: join(app.getPath("downloads"), file.name), filters: [{ name: "Feedback", extensions: [file.name.endsWith(".zip") ? "zip" : "json"] }] };
    const parent = owner(event), result = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return false;
    writeFileSync(result.filePath, file.data, { mode: 0o600 });
    return true;
  });
  handle("copy-welink", async (_event, id) => {
    const record = await get().savePackage(id, app.getPath("downloads"), FEEDBACK_MAINTAINER);
    const checksum = createHash("sha256").update(readFileSync(record.handoff.packagePath)).digest("hex");
    clipboard.writeText(get().summary(id, FEEDBACK_MAINTAINER) + "\nSHA256: " + checksum);
    let opened = false;
    try { await shell.openExternal("welink://"); opened = true; } catch {}
    return { record, opened };
  });
  return { event(value) { try { get().record(value); } catch {} } };
}
