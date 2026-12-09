import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { FeedbackService } from "./feedback-service.mjs";
import { FeedbackWelink, resolveFeedbackCli } from "./feedback-welink.mjs";

export const FEEDBACK_MAINTAINER = "z00545972";
export function feedbackChannel(mode, network) {
  if (!["auto", "online", "intranet"].includes(mode)) throw new Error("feedback.invalidMode");
  return mode === "intranet" ? "welink" : mode === "online" ? network.online ? "online" : "unavailable" : network.company ? "welink" : network.online ? "online" : "unavailable";
}
export function installFeedback({ app, ipcMain, clipboard, dialog, shell, request, network, allowed, owner }) {
  let service;
  const directory = () => join(app.getPath("userData"), "feedback");
  const get = () => service ??= new FeedbackService(directory(), "ai_bot", app.getVersion(), request);
  const welink = new FeedbackWelink(() => resolveFeedbackCli([process.resourcesPath, app.getAppPath()]));
  const modeFile = () => join(directory(), "feedback-mode.json");
  const readMode = () => {
    if (!existsSync(modeFile())) return "auto";
    const mode = JSON.parse(readFileSync(modeFile(), "utf8")).mode;
    if (!["auto", "online", "intranet"].includes(mode)) throw new Error("feedback.invalidMode");
    return mode;
  };
  async function delivery(force = false) {
    const value = await network.read(force), mode = readMode();
    return { mode, channel: feedbackChannel(mode, value), company: value.company, online: value.online, checkedAt: new Date(value.checkedAt).toISOString(), receiver: FEEDBACK_MAINTAINER, cliAvailable: welink.available() };
  }
  const handle = (channel, action) => ipcMain.handle("feedback:" + channel, async (event, ...args) => {
    if (!allowed(event)) throw new Error("Feedback is only available in this app's local window.");
    return action(event, ...args);
  });
  handle("prepare", (_event, description, page, images) => get().prepare(description, page, images));
  handle("images", (_event, id) => get().images(id));
  handle("list", () => get().list());
  handle("delivery", (_event, force) => delivery(force === true));
  handle("mode", (_event, mode) => {
    feedbackChannel(mode, { online: false, company: false });
    mkdirSync(directory(), { recursive: true });
    writeFileSync(modeFile() + ".tmp", JSON.stringify({ mode }), { mode: 0o600 });
    renameSync(modeFile() + ".tmp", modeFile());
    return delivery();
  });
  handle("send", async (_event, id, channel) => {
    const target = await delivery();
    if (channel === "unavailable" || channel !== target.channel) throw new Error("feedback.networkChanged");
    return channel === "welink" ? get().handoff(id, app.getPath("downloads"), target.receiver, welink) : get().send(id);
  });
  handle("refresh", (_event, id) => get().refresh(id));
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
