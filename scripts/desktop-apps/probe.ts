import { DESKTOP_APPS } from "../../shared/desktop-apps.ts";
import { discoverDesktopApp } from "../../server/desktop-apps/discovery.ts";

console.log(JSON.stringify({ checkedAt: new Date().toISOString(), apps: DESKTOP_APPS.map(app => discoverDesktopApp(app.id)) }, null, 2));
