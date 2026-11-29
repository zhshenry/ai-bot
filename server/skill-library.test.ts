import { describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { APP_LIMITS } from "../shared/app.ts";
import { JSX_PAGE_LIBRARIES, JSX_PAGE_MODULES } from "../shared/app-frame/jsx-page.ts";
import { BOT_HTML_CDNS } from "../shared/app-frame/csp.ts";
import { bundledSkillCapabilities, loadBundledSkills, loadUserSkills, mergeSkills, parseSkillManifest, renderSkillInstructions, selectBundledSkills, type BundledSkill } from "./skill-library.ts";

const instructionsFor = (text: string, capabilities: string[], skills: BundledSkill[], options?: { includeRoot?: boolean }) =>
  renderSkillInstructions(selectBundledSkills(text, capabilities, skills), options);

const phone: BundledSkill = {
  directory: "/skills/phone-harness",
  instructions: "---\nname: phone-harness\ndescription: test\n---\nUse phone tools.",
  manifest: {
    id: "phone-harness",
    name: "Phone Harness",
    version: "0.1.0",
    description: "Control a phone",
    defaultEnabled: true,
    triggerTerms: ["android", "phone"],
    requiredCapabilities: ["phoneMcp"],
  },
};

describe("bundled skill library", () => {
  it("offers skill capabilities only for mounted, permitted tools", () => {
    const mounted = { agents: true, phone: true, skillAuthoring: true };
    expect(bundledSkillCapabilities(mounted)).toEqual(["chatPages", "skillAuthoring", "phoneMcp"]);
    expect(bundledSkillCapabilities({ agents: false, phone: false, skillAuthoring: true })).toEqual([]);
    expect(bundledSkillCapabilities({ ...mounted, toolsOff: ["pages"] })).not.toContain("chatPages");
    expect(bundledSkillCapabilities({ ...mounted, toolScope: { deny: ["mcp:agents:show_html", "mcp:agents:skill_manage", "mcp:phone:*"] } })).toEqual([]);
    expect(bundledSkillCapabilities({ ...mounted, toolScope: { allow: ["mcp:agents:show_html"] } })).toEqual(["chatPages"]);
    expect(bundledSkillCapabilities({ ...mounted, toolScope: { allow: "invalid" } })).toEqual([]);
  });
  it("selects a skill only when both its trigger and capability are present", () => {
    const rendered = instructionsFor("Open Uber on my Android", ["phoneMcp"], [phone]);
    expect(rendered).toContain("Use phone tools");
    expect(rendered).not.toContain('root="/skills/phone-harness"');
    expect(instructionsFor("Open Uber on my Android", ["phoneMcp"], [phone], { includeRoot: true }))
      .toContain('root="/skills/phone-harness"');
    expect(instructionsFor("Open Uber on my Android", [], [phone])).toBe("");
    expect(instructionsFor("Write a poem", ["phoneMcp"], [phone])).toBe("");
  });

  it("requires the manifest id to match its isolated folder", () => {
    expect(() => parseSkillManifest({
      ...phone.manifest,
      id: "other-skill",
    }, "/skills/phone-harness")).toThrow(/invalid id/);
  });

  it("loads a user skill without letting a broken sibling disable it", () => {
    const root = mkdtempSync(join(tmpdir(), "openmausbot-skills-"));
    const valid = join(root, "file-expense");
    mkdirSync(valid);
    writeFileSync(join(valid, "manifest.json"), JSON.stringify({
      id: "file-expense", name: "File expense", version: "1.0.0", description: "File expenses",
      defaultEnabled: true, triggerTerms: ["expense"], requiredCapabilities: [],
    }));
    writeFileSync(join(valid, "SKILL.md"), "---\nname: file-expense\ndescription: File expenses\n---\nDo it safely.\n");
    const broken = join(root, "broken");
    mkdirSync(broken);
    writeFileSync(join(broken, "manifest.json"), "not json");
    writeFileSync(join(broken, "SKILL.md"), "broken");

    expect(loadUserSkills(root).map((skill) => skill.manifest.id)).toEqual(["file-expense"]);
  });

  it("does not let a user skill shadow a bundled skill id", () => {
    expect(mergeSkills([phone], [{ ...phone, instructions: "user replacement" }])).toEqual([phone]);
  });

  it("treats a non-directory user skill root as empty", () => {
    const root = mkdtempSync(join(tmpdir(), "openmausbot-skills-root-"));
    const file = join(root, "not-a-directory");
    writeFileSync(file, "nope");
    expect(loadUserSkills(file)).toEqual([]);
  });
});

describe("bundled verification skill", () => {
  const skills = loadBundledSkills(join(process.cwd(), "skills"));
  const instructions = skills.find((skill) => skill.manifest.id === "create-verification-skill")?.instructions ?? "";

  it("ships one reviewed authoring adapter", () => {
    const ids = skills.map((skill) => skill.manifest.id);
    expect(ids).toContain("create-verification-skill");
    expect(ids).not.toContain("maintain-verification-skill");
    expect(instructions).toContain("skill_manage");
    expect(instructions).not.toContain("~/.openmausbot");
    expect(instructions).not.toContain("propose_routine");
  });

  it("requires skill authoring and an explicit creation request", () => {
    for (const text of [
      "/create-verification-skill for my notes app",
      "can you make a verification skill so you can prove changes work",
      "帮我写一个项目验收技能",
      "为这个项目创建验收技能",
      "创建验证技能，检查我的应用",
    ]) {
      expect(selectBundledSkills(text, [], skills)).toEqual([]);
      expect(selectBundledSkills(text, ["skillAuthoring"], skills).map((skill) => skill.manifest.id))
        .toEqual(["create-verification-skill"]);
    }
  });

  it("does not mount for generic verification or maintenance phrasing", () => {
    for (const text of [
      "please verify the numbers in this invoice",
      "maintain the verification skill for atlas",
      "the verification skill is stale",
      "make a control cli",
      "create a feature map for my app",
      "帮我验收这个页面",
      "更新已有验收技能",
    ]) {
      expect(selectBundledSkills(text, ["skillAuthoring"], skills)).toEqual([]);
    }
  });
});

describe("bundled data-dashboards skill", () => {
  const skills = loadBundledSkills(join(process.cwd(), "skills"));
  const guide = skills.find((skill) => skill.manifest.id === "data-dashboards")?.instructions ?? "";
  const template = readFileSync(join(process.cwd(), "skills", "data-dashboards", "dashboard.html"), "utf8");
  const ids = (text: string) => selectBundledSkills(text, ["chatPages"], skills).map((skill) => skill.manifest.id);

  it("mounts for dashboards and charts only with chat pages, and stays out of other turns", () => {
    for (const text of ["Build me a sales dashboard", "Chart revenue by month", "can you visualise this?", "Show our KPIs on a page", "make a graph of signups", "graph it by week", "帮我做一个销售数据看板", "把这些数据做成图表", "可视化每月收入"]) {
      expect(ids(text), text).toContain("data-dashboards");
      expect(selectBundledSkills(text, [], skills).map((skill) => skill.manifest.id), text).not.toContain("data-dashboards");
    }
    for (const text of ["Write a paragraph about photography", "fix the typo in my biography", "summarize this email", "book a call for Friday", "How do I add a page break in Word?", "给 Word 文档添加分页符"]) {
      expect(ids(text), text).not.toContain("data-dashboards");
    }
  });

  it("mounts for a page to look at, and its page guide names the shell's own building blocks and versions", () => {
    for (const text of ["Make me a pricing page", "build a landing page for the bake sale", "Can you mock-up a signup form as a page?", "a quick prototype of the settings screen"]) {
      expect(ids(text), text).toContain("data-dashboards");
    }
    for (const module of JSX_PAGE_MODULES.filter((name) => !name.includes("/"))) expect(guide, module).toContain(`\`${module}\``);
    const minor = (version: string) => version.split(".").slice(0, 2).join(".");
    expect(guide).toContain(`\`react\` (${minor(JSX_PAGE_LIBRARIES.react)})`);
    expect(guide).toContain(`\`echarts\` (${minor(JSX_PAGE_LIBRARIES.echarts)})`);
    expect(guide).toContain(`Tailwind classes (${minor(JSX_PAGE_LIBRARIES["@tailwindcss/browser"])})`);
  });

  it("keeps the guide short, in plain words, and pointing at its template", () => {
    expect(guide.split("\n").length).toBeLessThanOrEqual(150);
    expect(guide).not.toMatch(/\b(engines?|servers?)\b/i);
    expect(guide).toContain("dashboard.html");
  });

  it("ships a template that loads exact versions from a CDN a chat page allows, with room left for embedded data", () => {
    const urls = [...template.matchAll(/https:\/\/[^\s"'`)]+/g)].map((match) => match[0]);
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) expect(BOT_HTML_CDNS.some((cdn) => url === cdn || url.startsWith(`${cdn}/`)), url).toBe(true);
    for (const url of urls.filter((each) => each.includes("/npm/"))) expect(url, url).toMatch(/\/npm\/(@[\w-]+\/)?[\w.-]+@\d+\.\d+\.\d+\//);
    expect(template).toContain('id="embedded-data"');
    expect(Buffer.byteLength(template)).toBeLessThan(APP_LIMITS.htmlBytes / 4);
  });
});

describe("bundled USB phone skill", () => {
  const skills = loadBundledSkills(join(process.cwd(), "skills"));
  const guide = skills.find((skill) => skill.manifest.id === "phone-harness")?.instructions ?? "";

  it("requires USB phone tools for Chinese and English phone requests", () => {
    for (const text of ["Open settings on my Android phone", "通过 USB 操作我的安卓手机", "读取手机屏幕", "查看 USB 调试状态"]) {
      expect(selectBundledSkills(text, ["phoneMcp"], skills).map((skill) => skill.manifest.id)).toContain("phone-harness");
      expect(selectBundledSkills(text, [], skills).map((skill) => skill.manifest.id)).not.toContain("phone-harness");
    }
  });

  it("keeps physical authorization and the USB workflow in its guide", () => {
    for (const instruction of ["status", "read_screen", "batch", "USB", "unlock"]) expect(guide).toContain(instruction);
    expect(guide).not.toContain("MausBot Relay");
  });

  it("does not ship the retired remote-phone connection guide", () => {
    expect(skills.map((skill) => skill.manifest.id)).not.toContain("phone-connection");
    expect(skills.map((skill) => skill.manifest.id)).not.toContain("openmausbot-docs");
    expect(skills).toHaveLength(5);
  });
});
