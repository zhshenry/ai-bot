import { app, BrowserWindow, session, WebContentsView } from "electron";
import { createBrowserPanes } from "../../../../electron/browser-pane-main.mjs";

app.setPath("userData", process.argv[2]);
app.commandLine.appendSwitch("site-per-process");
app.disableHardwareAcceleration();
app.whenReady().then(() => {
  const win = new BrowserWindow({ show: false, skipTaskbar: true, webPreferences: { sandbox: true } });
  const panes = createBrowserPanes({
    createView: options => new WebContentsView(options), owner: () => win,
    fromPartition: name => session.fromPartition(name), chromeVersion: process.versions.chrome, log: console.warn,
  });
  const port = { postMessage: message => process.send?.(message) };
  process.on("message", message => {
    if (message === "close") app.exit();
    else panes.receive(port, message);
  });
  process.on("disconnect", () => app.exit());
  panes.attach(port);
}).catch(error => { console.error(error); app.exit(1); });
