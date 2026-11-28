// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { countsLine } from "./template-share";
import { templateDetailsOf } from "./template-details";

const fixture = (name: string) => JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "shared", "package-fixtures", name), "utf8"));

describe("a template's words", () => {
  it("counts only what it has, and bots only for a department", () => {
    expect(countsLine({ scope: "bot", counts: { bots: 1, skills: 0, routines: 1, apps: 2 } })).toBe("1 routine (paused) · 2 apps");
    expect(countsLine({ scope: "department", counts: { bots: 1, skills: 1, routines: 0, apps: 0 } })).toBe("1 bot · 1 skill");
  });
});

describe("a gallery team's details", () => {
  it("reads a shared department with its lead, skills, paused routines and apps", () => {
    const details = templateDetailsOf(fixture("full-team.v2.json"));
    expect(details).toMatchObject({ scope: "department", name: "Sales desk" });
    expect(details.bots.some((bot) => bot.lead)).toBe(true);
    expect(details.bots.map((bot) => bot.name)).toContain("Scout");
  });

  it("reads a legacy team file by its members", () => {
    expect(templateDetailsOf({ format: "openmaus.team", version: 2, team: { name: "Sales crew", members: [{ key: "a", name: "Lead finder", appearance: { color: "cyan" } }] } }))
      .toMatchObject({ name: "Sales crew", bots: [{ name: "Lead finder", color: "cyan" }] });
  });

  it("refuses anything else with a sentence", () => {
    expect(() => templateDetailsOf({ hello: "world" })).toThrow("This isn't a template.");
  });
});
