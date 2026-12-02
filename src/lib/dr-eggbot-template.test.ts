import { describe, expect, it } from "vitest";
import type { NewBotDefaults } from "../../shared/new-bot-defaults";
import { parseSkillMd } from "../../shared/skill-md";
import { newBotDefaultsSchema } from "../../server/new-bot-defaults";
import { DR_EGGBOT, DR_EGGBOT_SKILLS, drEggbotTemplate } from "./dr-eggbot-template";
import { setLocale } from "./i18n";

const defaults = (): NewBotDefaults => ({
  profile: { name: "Old default", soul: "Old role", color: "green", mascotBody: "circle", avatarUrl: "/old.png",
    modelSelection: { instanceId: "pi", model: "chosen" }, approvalMode: "ask", computer: "local", cwd: "C:/work",
    mcpServers: ["existing"], chiefOfStaff: true, managedSections: ["Other"] },
  memory: { "MEMORY.md": "Old template notes" },
  skills: [{ name: "unrelated", description: "Other work", source: "default", text: "other", enabled: true, warnings: [] }],
  routines: [{ name: "Old automatic scan", prompt: "Scan", schedule: { type: "daily", time: "08:44", weekdays: [1] }, enabled: true }],
});

describe("dr eggbot template", () => {
  it("is a valid ordinary Bot with the selected AI and access, four complete skills and no automations", () => {
    const template = drEggbotTemplate(defaults());
    expect(() => newBotDefaultsSchema.parse(template)).not.toThrow();
    expect(template.profile).toMatchObject({ ...DR_EGGBOT, modelSelection: { instanceId: "pi", model: "chosen" }, approvalMode: "ask",
      computer: "local", cwd: "C:/work", mcpServers: ["existing"], chiefOfStaff: false, managedSections: [], avatarUrl: "" });
    expect(template.profile.soul).not.toBe("Old role");
    expect(template.routines).toEqual([]);
    expect(template.skills.map(skill => skill.name)).toEqual(["design-ai-bot", "make-bot-ui", "routine-healthcheck", "transcript-healthcheck"]);
    for (const skill of template.skills) {
      const parsed = parseSkillMd(skill.text);
      expect(parsed).not.toHaveProperty("error");
      expect(parsed).toMatchObject({ name: skill.name });
      expect(skill.enabled).toBe(true);
      expect(skill.source).toBe("builtin:dr-eggbot");
    }
    expect(template.memory["MEMORY.md"]).not.toBe("Old template notes");
  });

  it("keeps the complete role in SOUL and a valid localized public description", () => {
    try {
      for (const language of ["en", "zh"] as const) {
        setLocale(language);
        const { profile } = drEggbotTemplate(defaults());
        expect(profile.description!.length).toBeLessThanOrEqual(140);
        expect(profile.soul!.length).toBeGreaterThan(profile.description!.length);
        expect(profile.title).not.toBe("templates.drEggbot.title");
      }
    } finally { setLocale("en"); }
  });

  it("does not mutate defaults or share mutable skill state between new Bots", () => {
    const source = defaults(), before = structuredClone(source);
    const first = drEggbotTemplate(source);
    first.profile.modelSelection!.model = "changed";
    first.skills[0]!.enabled = false;
    first.memory["MEMORY.md"] = "changed";
    expect(source).toEqual(before);
    expect(drEggbotTemplate(source).skills).toEqual(DR_EGGBOT_SKILLS);
    expect(drEggbotTemplate(source).memory["MEMORY.md"]).not.toBe("changed");
  });
});
