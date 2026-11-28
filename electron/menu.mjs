
import { Menu } from "electron";
import nativeText from "./native-text.cjs";

const role = (t, name, key, params) => ({ role: name, label: t(key, params) });

// Electron 43's role labels are English only (lib/browser/api/menu-item-roles.ts), so each role menu is written out
// with Electron's own items and order, and a label on every item.
function roleMenus(t) {
  const file = { role: "fileMenu", label: t("native.role.file"), submenu: [role(t, "quit", process.platform === "win32" ? "native.role.exit" : "native.role.quit")] };
  const edit = {
    role: "editMenu",
    label: t("native.role.edit"),
    submenu: [
      role(t, "undo", "native.role.undo"),
      role(t, "redo", "native.role.redo"),
      { type: "separator" },
      role(t, "cut", "native.role.cut"),
      role(t, "copy", "native.role.copy"),
      role(t, "paste", "native.role.paste"),
      role(t, "delete", "native.role.delete"), { type: "separator" }, role(t, "selectAll", "native.role.selectAll"),
    ],
  };
  const view = {
    role: "viewMenu",
    label: t("native.role.view"),
    submenu: [
      role(t, "reload", "native.role.reload"),
      role(t, "forceReload", "native.role.forceReload"),
      role(t, "toggleDevTools", "native.role.toggleDevTools"),
      { type: "separator" },
      role(t, "resetZoom", "native.role.actualSize"),
      role(t, "zoomIn", "native.role.zoomIn"),

      { ...role(t, "zoomIn", "native.role.zoomIn"), accelerator: "Control+=", visible: false },
      role(t, "zoomOut", "native.role.zoomOut"),
      { type: "separator" },
      role(t, "togglefullscreen", "native.role.toggleFullScreen"),
    ],
  };
  const window = {
    role: "windowMenu",
    label: t("native.role.window"),
    submenu: [
      role(t, "minimize", "native.role.minimize"),
      role(t, "zoom", "native.role.zoom"),
      role(t, "close", "native.role.close"),
    ],
  };
  return { file, edit, view, window };
}

/** A local environment has a folder and no address. */
const whereItLives = (environment) => (environment.kind === "local" ? environment.dataDir : new URL(environment.origin).host);


export function buildApplicationMenu({ environments, activeId, onSwitch, onAddFromClipboard, onConnect, onForget, onOrganizationSignIn, onAddCloud, sublabels = {}, home = null, openAtLogin = null, t = nativeText.englishText.t }) {
  const active = environments.find((e) => e.id === activeId) ?? null;
  const others = home ? environments.filter((e) => e.origin !== home.origin && e.kind !== "local") : [];
  const away = Boolean(active && home && active.origin !== home.origin);
  const homeServer = {
    label: t("native.menu.server"),
    submenu: [
      { id: "back-to-my-cloud", label: t("native.menu.backToMyCloud"), enabled: away, click: () => home?.onBack() },
      { type: "separator" },
      ...others.map((e) => ({ label: `${e.name} — ${new URL(e.origin).host}`, type: "radio", checked: e.id === activeId, click: () => onSwitch(e.id) })),
      { type: "separator" },
      { label: t("native.menu.addFromLink"), click: () => onAddFromClipboard() },
      { label: away ? t("native.menu.forgetNamed", { name: active.name }) : t("native.menu.forgetServer"), enabled: away, click: () => away && onForget(active.id) },
    ],
  };
  const server = home ? homeServer : {
    label: t("native.menu.server"),
    submenu: [
      { label: t("place.local"), type: "radio", checked: !active, click: () => onSwitch("local") },
      ...environments.map((e) => ({
        label: `${e.name} — ${Object.hasOwn(sublabels, e.id) ? sublabels[e.id] : whereItLives(e)}`,
        type: "radio",
        checked: e.id === activeId,
        click: () => onSwitch(e.id),
      })),
      ...(onAddCloud ? [{ id: "add-cloud", label: t("native.menu.addCloud"), click: () => onAddCloud() }] : []),
      { type: "separator" },
      { id: "organization-sign-in", label: t("native.menu.orgSignIn"), click: onOrganizationSignIn },
      { label: t("native.menu.connectOther"), click: onConnect },
      { label: t("native.menu.addFromLink"), click: () => onAddFromClipboard() },
      {
        label: active ? t("native.menu.forgetNamed", { name: active.name }) : t("native.menu.forgetServer"),
        enabled: Boolean(active),
        click: () => active && onForget(active.id),
      },
    ],
  };
  const atLogin = openAtLogin ? [{ id: "open-at-login", label: t("native.menu.openAtLogin"), type: "checkbox", checked: openAtLogin.checked, click: () => openAtLogin.onToggle(!openAtLogin.checked) }] : [];
  const roles = roleMenus(t);
  const template = [
    openAtLogin ? { ...roles.file, submenu: [...atLogin, { type: "separator" }, role(t, "quit", "native.role.quit")] } : roles.file,
    roles.edit,
    ...(home && !others.length ? [] : [server]),
    roles.view,
    roles.window,
  ];
  return Menu.buildFromTemplate(template);
}
