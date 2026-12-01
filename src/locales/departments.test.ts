import { describe, expect, it } from "vitest";

import en from "./en.json";

const english = en as Record<string, string>;

const GROUP_COPY = [
  "sidebar.section.", "sidebar.bot.moveToSection", "sidebar.newChannel.context", "team.", "teamSettings.", "template.",
  "teamMemory.", "templateImport.", "sidebar.addDepartment", "botAccess.teams.", "newBot.team",
  "botPanel.page.team", "botPanel.page.chiefTeams", "permissions.chief.", "composer.mention.team", "canvas.", "canvasComputers.",
  "mapComposer.placeholder", "place.view.autoTeam.line",
];
const TEAM_MAP = new Set(["canvas.title", "canvas.addToMap", "canvas.region"]);
const words = (text: string) => text.replace(/\{\w+\}/g, "");

describe("the sidebar's groups of bots", () => {
  it("are called groups, never organization teams", () => {
    const keys = Object.keys(english).filter((key) => GROUP_COPY.some((prefix) => key.startsWith(prefix)) && !TEAM_MAP.has(key));
    expect(keys.filter((key) => /\bteams?\b/i.test(words(english[key]!)))).toEqual([]);
    for (const key of ["sidebar.section.moveToContext", "sidebar.section.newContext", "sidebar.bot.moveToSection", "team.create", "newBot.team"]) {
      expect(english[key], key).toMatch(/group/i);
    }
  });

  it("list only prefixes that exist", () => {
    const all = Object.keys(english);
    expect(GROUP_COPY.filter((prefix) => !all.some((key) => key.startsWith(prefix)))).toEqual([]);
    expect([...TEAM_MAP].filter((key) => !Object.hasOwn(english, key))).toEqual([]);
  });
});
