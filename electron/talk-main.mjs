const GONE = ["destroyed", "render-process-gone", "did-start-navigation"];

function createCallPresence() {
  const calling = new Map();
  const forget = sender => {
    const stop = calling.get(sender);
    if (!stop) return;
    calling.delete(sender);
    stop();
  };
  return {
    set(sender, active) {
      if (!active) return forget(sender);
      if (calling.has(sender)) return;
      const gone = () => forget(sender);
      for (const event of GONE) sender.on(event, gone);
      calling.set(sender, () => { for (const event of GONE) sender.removeListener(event, gone); });
    },
    active: () => calling.size > 0,
  };
}

export function installTalk({ ipcMain, localOnly, localOrHome, BrowserWindow, windowsSpeech = false, speech }) {
  const callPresence = createCallPresence();
  const nativeSpeech = windowsSpeech;
  ipcMain.handle("speech:start", localOnly("speech:start", (event, options) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    if (!nativeSpeech) {
      win.webContents.send("speech:end", { code: 2, reason: "unsupported-platform" });
      return;
    }
    speech.start(win, options);
  }));
  ipcMain.handle("speech:stop", localOnly("speech:stop", (event) => {
    if (nativeSpeech) speech.stop(BrowserWindow.fromWebContents(event.sender));
  }));
  ipcMain.handle("speech:finish", localOnly("speech:finish", (event) => {
    if (nativeSpeech) speech.finish(BrowserWindow.fromWebContents(event.sender));
  }));
  ipcMain.handle("call:active", localOrHome("call:active", (event, active) => {
    callPresence.set(event.sender, active === true);
  }));
  return { busy: () => speech.busy() || callPresence.active() };
}
