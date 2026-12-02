import { describe, expect, it } from "vitest";

import en from "./en.json";

const english = en as Record<string, string>;

const TEAM_COPY = [
  "sidebar.section.", "sidebar.bot.moveToSection", "sidebar.newChannel.context", "team.", "teamSettings.", "template.",
  "teamMemory.", "templateImport.", "sidebar.addDepartment", "botAccess.teams.", "newBot.team",
  "botPanel.page.team", "botPanel.page.chiefTeams", "permissions.chief.", "composer.mention.team", "canvas.", "canvasComputers.",
  "mapComposer.placeholder", "place.view.autoTeam.line",
];
const words = (text: string) => text.replace(/\{\w+\}/g, "");

describe("the sidebar's teams of bots", () => {
  it("are called teams, while group chats keep their name", () => {
    const keys = Object.keys(english).filter((key) => TEAM_COPY.some((prefix) => key.startsWith(prefix)));
    expect(keys.filter((key) => /\b(?:groups?|departments?)\b/i.test(words(english[key]!).replace(/group chats?/gi, "")))).toEqual([]);
    for (const key of ["sidebar.section.moveToContext", "sidebar.section.newContext", "sidebar.bot.moveToSection", "team.create", "newBot.team"]) {
      expect(english[key], key).toMatch(/team/i);
    }
    expect(english["sidebar.newChannel.contextAria"]).toBe("Team for group chat");
  });

  it("list only prefixes that exist", () => {
    const all = Object.keys(english);
    expect(TEAM_COPY.filter((prefix) => !all.some((key) => key.startsWith(prefix)))).toEqual([]);
  });
});
