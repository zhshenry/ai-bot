// More preferences the app window keeps, or reaches through the desktop app's bridge, each applied with Undo on a card
// saying what it does. A window that can't apply one (a browser has no desktop bridge) refuses it.
import { PLACE_SWATCHES } from "../../shared/app-settings.ts";
import { type SettingEntry, type WindowPref } from "./registry.ts";

const turn = (on: boolean, yes: string, no: string) => (on ? yes : no);

export function windowEntries(windowPref: WindowPref): SettingEntry[] {
  const flag = (id: Parameters<WindowPref>[0], label: string, help: string, where: Parameters<WindowPref>[3], synonyms: string[], yes: string, no: string) =>
    windowPref(id, label, help, where, synonyms, "true or false", { says: (on: boolean) => turn(on, yes, no) });
  /** A way in to this computer: a bot may turn it on, but turning it off can cut off the device the person is using now. */
  return [
    flag("appearance.userBubbles", "Coloured messages", "Your own messages take the bot's colour.", "bubbles", ["bubbles", "message color", "my messages"],
      "Colour your messages with each bot's colour", "Show your messages in plain grey"),
    flag("appearance.showThreads", "Threads in the sidebar", "List each bot's conversations under it in the sidebar.", "page:appearance", ["threads", "conversations", "sidebar"],
      "List each bot's threads in the sidebar", "Hide threads from the sidebar"),
    flag("appearance.showComputers", "Show your computers", "The rail of places down the side of the window (desktop app).", "page:appearance", ["rail", "show your computers", "places"],
      "Show the rail of your computers and Clouds", "Hide the rail of your computers and Clouds"),
    windowPref("appearance.sidebarColor", "Sidebar colour", "This place's colour, tinting its sidebar and its circle on the rail (desktop app).", "sidebar-color", ["sidebar color", "sidebar colour", "tint", "cloud color", "place color"],
      `${PLACE_SWATCHES.join(", ")} or none`, { says: (swatch: string) => (swatch === "none" ? "Take the colour off this place's sidebar" : `Tint this place's sidebar ${swatch}`) }),
    windowPref("general.followUp", "Follow-up while a bot works", "What sending does while a bot is busy: steer its current run, or queue the message.", "send-key", ["follow up", "steer", "queue"], "steer or queue",
      { says: (choice: "steer" | "queue") => (choice === "steer" ? "Send follow-ups into the bot's current run" : "Queue follow-ups until the bot's run ends") }),
    flag("general.finishedNotifications", "Notifications on this device", "A system notification when a bot finishes or needs you; turning it on asks the system first.", "notifications", ["notify", "system notifications", "desktop notifications"],
      "Show a system notification when a bot finishes or needs you", "Stop system notifications from bots"),
    flag("general.openAtLogin", "Open at login", "Start AI Bot when you log in to this computer (desktop app).", "startup", ["startup", "launch", "login", "open at login"],
      "Open AI Bot when you log in", "Don't open AI Bot at login"),
  ];
}
