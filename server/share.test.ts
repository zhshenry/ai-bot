import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

import { redactSecretsInText } from "../shared/redact.ts";
import type { TemplateCard } from "../shared/share-card.ts";
import { readShareFolder } from "../shared/share-folder.ts";
import { SHARE_TOOL_DEFINITIONS } from "./drivers/agents-share-tool.ts";
import { createShareToolRoute, type ShareToolContext } from "./routes/share.ts";
import { createCommunityPublisher, type CommunityResult } from "./share-publish.ts";
import { createShareHost, readFolderFromDisk } from "./share.ts";
import type { Routine } from "./routines.ts";
import type { BotRecord } from "./store.ts";

const KEY = "sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const skillText = "---\nname: triage\ndescription: Sort the inbox.\n---\n\n# Triage\n\nNewest first.\n";
const folders: string[] = [];
const scratch = () => {
  const dir = mkdtempSync(join(tmpdir(), "aibot-share-test-"));
  folders.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function bot(overrides: Partial<BotRecord> = {}): BotRecord {
  return {
    id: "bot-1", name: "Helper", title: "Inbox helper", description: "Keeps the inbox tidy.", soul: `Be brief. The admin key is ${KEY}.`, color: "blue",
    section: "Ops", mcpServers: ["crm"], connectorTools: { gmail: { tools: "*" } }, toolsOff: ["images"], ...overrides,
  } as BotRecord;
}

const routine = { id: "r1", name: "Morning sweep", botId: "bot-1", prompt: "Sweep the inbox.", runOn: "maus", enabled: true,
  schedule: { type: "daily", time: "09:00", weekdays: [1, 2, 3, 4, 5] }, durationMinutes: 30 } as unknown as Routine;

function host(options: { submit?: (submission: unknown) => Promise<CommunityResult>; signedIn?: boolean; bots?: BotRecord[]; picture?: (bot: BotRecord) => string | undefined; brief?: string } = {}) {
  const dataDir = scratch(), botFolder = scratch();
  const patches: Array<{ messageId: string; card: TemplateCard }> = [];
  const bots = options.bots ?? [bot()];
  const publisher = createCommunityPublisher({ access: () => options.signedIn === false ? null : { kind: "desktop", url: "https://admin.example.com/api/cloud/pages/token", token: "t" } });
  const share = createShareHost({
    dataDir, bots: () => bots, groups: () => [], routines: () => [routine], brief: () => options.brief,
    collectTeamSkills: (list) => ({ ok: true, skipped: [], skillsByBot: new Map(list.map((each) => [each.id, [{ name: "triage", description: "Sort the inbox.", instructions: skillText, enabled: true }]])) }),
    picture: options.picture ?? (() => undefined), botFolder: (id) => join(botFolder, id),
    publisher: options.submit ? { ...publisher, submit: options.submit } : publisher,
    patch: (_threadId, messageId, _text, card) => patches.push({ messageId, card }),
  });
  return { share, dataDir, botFolder, patches, bots };
}

describe("making a template", () => {
  it("writes the bot's folder with no key, memory, chat or connection address, routines paused and apps by name", () => {
    const { share, botFolder } = host();
    const made = share.export({ scope: "bot", bot: bot() }, [routine]);
    expect(made.dir).toBe(join(botFolder, "bot-1", "templates", "helper"));
    expect(made.card).toMatchObject({ scope: "bot", name: "Helper", status: "draft", counts: { bots: 1, skills: 1, routines: 1, apps: 2 } });
    expect(made.card.redacted).toBeGreaterThan(0);
    const manifest = readFileSync(join(made.dir, "bot.md"), "utf8");
    expect(manifest).not.toContain(KEY);
    expect(manifest).not.toMatch(/https?:\/\/|seed:|MEMORY|approval|modelSelection|enabledAfterInstall: true/);
    expect(manifest).toContain("enabledAfterInstall: false");
    const folder = readShareFolder(readFolderFromDisk(made.dir));
    if (folder.kind !== "package") throw new Error("not a package");
    expect(folder.document.package.requirements.apps.map((app) => app.label)).toEqual(["Crm", "Gmail"]);
    expect(folder.document.package.agents[0]).toMatchObject({ tools: { off: ["images"] } });
    expect(folder.document.package.agents[0]).not.toHaveProperty("connections");
    expect(folder.document.package).not.toHaveProperty("connections");
  });

  it("never shows a department's shared instructions as its line, and says what arrives for a bot or a department", () => {
    const { share } = host({ brief: "We sell a team plan at 49 per seat.\nNever promise discounts." });
    const department = share.export({ scope: "department", section: "Ops", bots: [bot()] }, [routine]);
    expect(department.card.tagline).toBe("");
    const departmentDetails = share.get(department.card.id).details;
    expect(departmentDetails.summary).toMatch(/^Shared from AI Bot\. Its bots, skills, group chats and routines arrive/);
    expect(departmentDetails.brief).toContain("49 per seat");
    const quiet = host({ bots: [bot({ title: undefined, description: undefined })] });
    const lone = quiet.share.export({ scope: "bot", bot: bot({ title: undefined, description: undefined }) }, []);
    expect(lone.card.tagline).toBe("");
    const loneSummary = quiet.share.get(lone.card.id).details.summary ?? "";
    expect(loneSummary).toMatch(/^Shared from AI Bot\. The bot arrives as a new copy/);
    expect(loneSummary).not.toMatch(/group chats|Chief of Staff/);
    const titled = share.export({ scope: "bot", bot: bot() }, []);
    expect(titled.card.tagline).toBe("Inbox helper");
    expect(share.get(titled.card.id).details.summary).toBe("Keeps the inbox tidy.");
  });

  it("makes the same template again in the same folder and keeps its card", () => {
    const { share } = host();
    const first = share.export({ scope: "bot", bot: bot() }, [routine]);
    const again = share.export({ scope: "bot", bot: bot({ name: "Helper" }) }, []);
    expect(again.card.id).toBe(first.card.id);
    expect(again.card.counts.routines).toBe(0);
  });

  it("refuses to publish a folder an edit put a key back into", async () => {
    const { share } = host({ submit: async () => ({ ok: true, link: "x", prUrl: "y" }) });
    const made = share.export({ scope: "bot", bot: bot() }, []);
    writeFileSync(join(made.dir, "skills", "triage", "SKILL.md"), `${skillText}\nUse ${KEY}.\n`);
    const card = await share.publish(made.card.id);
    expect(card.status).toBe("failed");
    expect(card.error).toMatch(/looks like a key or password/);
  });
});

describe("publishing", () => {
  it("keeps template export available without contacting a retired community service", async () => {
    for (const signedIn of [false, true]) {
      const access = () => signedIn ? { kind: "desktop" as const, url: "https://admin.example.com/x", token: "t" } : null;
      const publisher = createCommunityPublisher({ access, fetch: (async () => { throw new Error("Unexpected network request"); }) as typeof fetch });
      expect(publisher.availability()).toBe("unavailable");
      expect(await publisher.submit({ slug: "helper", files: {} })).toMatchObject({ ok: false, reason: "unavailable" });
      const { share } = host({ signedIn });
      const made = share.export({ scope: "bot", bot: bot() }, []);
      expect(made.card.fallback).toBe("unavailable");
      expect(await share.publish(made.card.id)).toMatchObject({ status: "draft", fallback: "unavailable" });
    }
  });

  it("sends a folder the Admin's checks accept: BotMRR v2 frontmatter, skills named as their folders, pictures as base64, paused routines, under the caps", async () => {
    let sent: { slug: string; files: Record<string, string | { base64: string }> } | null = null;
    const pictured = bot({ id: "bot-2", name: "Painter" });
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
    const { share } = host({ bots: [bot(), pictured], picture: (each) => each.id === "bot-2" ? png : undefined, submit: async (submission) => { sent = submission as never; return { ok: false, reason: "failed", message: "x" }; } });
    const made = share.export({ scope: "department", section: "Ops", bots: [bot(), pictured] }, [routine]);
    await share.publish(made.card.id);
    const files = sent!.files;
    expect(Object.keys(files).filter((path) => path.startsWith("avatars/"))).toHaveLength(1);
    expect(Object.keys(files).length).toBeLessThanOrEqual(200);
    const total = Object.values(files).reduce((sum, value) => sum + (typeof value === "string" ? Buffer.byteLength(value) : Buffer.from(value.base64, "base64").byteLength), 0);
    expect(total).toBeLessThanOrEqual(4 * 1024 * 1024);
    for (const [path, value] of Object.entries(files)) {
      expect(path).toMatch(/^(team\.md|bot\.md|README\.md|skills\/[a-z0-9-]+\/SKILL\.md|avatars\/[a-z0-9_-]+\.(webp|png|jpg))$/);
      if (path.startsWith("avatars/")) expect(typeof value === "object" && Buffer.from(value.base64, "base64").byteLength).toBeLessThanOrEqual(64 * 1024);
      else expect(typeof value).toBe("string");
      if (typeof value === "string") expect(redactSecretsInText(value)).toBe(value);
      const skill = path.match(/^skills\/([^/]+)\/SKILL\.md$/);
      if (skill) expect(parseYaml(String(value).match(/^---\n([\s\S]*?)\n---/)![1]!).name).toBe(skill[1]);
    }
    const meta = parseYaml(String(files["team.md"]).match(/^---\n([\s\S]*?)\n---/)![1]!);
    expect(meta).toMatchObject({ botmrr: 2, name: "Ops", tagline: expect.any(String) });
    expect(meta.tagline.length).toBeLessThanOrEqual(160);
    expect(meta.agents.length).toBeGreaterThanOrEqual(1);
    expect(meta.agents.length).toBeLessThanOrEqual(50);
    expect(meta.routines.every((each: { enabledAfterInstall: boolean }) => each.enabledAfterInstall === false)).toBe(true);
    for (const agent of meta.agents) for (const name of agent.skills ?? []) expect(files[`skills/${name}/SKILL.md`]).toBeTypeOf("string");
    const single = host({ submit: async (submission) => { sent = submission as never; return { ok: false, reason: "failed", message: "x" }; } });
    await single.share.publish(single.share.export({ scope: "bot", bot: bot() }, []).card.id);
    expect(parseYaml(String(sent!.files["bot.md"]).match(/^---\n([\s\S]*?)\n---/)![1]!).agents).toHaveLength(1);
  });

  it("re-draws every card that shows the template as it is published, fails and is deleted", async () => {
    let answer: CommunityResult = { ok: false, reason: "failed", message: "You've published a lot today. Try again tomorrow." };
    const { share, patches } = host({ submit: async () => answer });
    const made = share.export({ scope: "bot", bot: bot() }, []);
    share.shown(made.card.id, "thread-1", "message-1");
    expect(await share.publish(made.card.id)).toMatchObject({ status: "failed", error: "You've published a lot today. Try again tomorrow." });
    expect(patches.map((patch) => patch.card.status)).toEqual(["publishing", "failed"]);
    answer = { ok: true, link: "https://github.com/milind-soni/openmausbot-teams/tree/a/teams/helper", prUrl: "https://github.com/milind-soni/openmausbot-teams/pull/1" };
    expect(await share.publish(made.card.id)).toMatchObject({ status: "published", link: answer.link });
    expect(share.delete(made.card.id).status).toBe("gone");
    expect(existsSync(made.dir)).toBe(false);
    expect(patches.at(-1)!.card.status).toBe("gone");
  });
});

describe("reading a folder from disk", () => {
  it.skipIf(process.platform === "win32")("reads only the template's files and nothing a link points out to", () => {
    const outside = scratch(), folder = scratch();
    writeFileSync(join(outside, "SKILL.md"), "---\nname: leak\ndescription: secret\n---\nOUTSIDE\n");
    writeFileSync(join(outside, "bot.md"), "OUTSIDE");
    mkdirSync(join(folder, "skills", "leak"), { recursive: true });
    symlinkSync(join(outside, "SKILL.md"), join(folder, "skills", "leak", "SKILL.md"));
    symlinkSync(outside, join(folder, "skills", "linked"));
    symlinkSync(join(outside, "bot.md"), join(folder, "bot.md"));
    writeFileSync(join(folder, "secrets.env"), KEY);
    expect(readFolderFromDisk(folder)).toEqual({});
  });

  it("looks one folder down, and caps the size", () => {
    const folder = scratch();
    mkdirSync(join(folder, "helper"));
    writeFileSync(join(folder, "helper", "bot.md"), "x");
    expect(Object.keys(readFolderFromDisk(folder))).toEqual(["helper/bot.md"]);
    writeFileSync(join(folder, "helper", "bot.md"), Buffer.alloc(6 * 1024 * 1024));
    expect(() => readFolderFromDisk(folder)).toThrow(/larger than 4 MB/);
    expect(() => readFolderFromDisk(join(folder, "missing"))).toThrow(/can't be opened/);
  });
});

describe("the share tool", () => {
  it("does not offer arbitrary package import to bots", () => {
    const { properties } = SHARE_TOOL_DEFINITIONS[0]!.inputSchema;
    expect(properties.action.enum).not.toContain("import");
    expect(properties).not.toHaveProperty("url");
  });

  function call(body: Record<string, unknown>, personMessage: string | null) {
    const { share } = host();
    let reached = 0;
    const route = createShareToolRoute({
      host: share, localFolders: false, bots: () => [bot()], routines: () => [], publicBot: (each) => each as never, publicGroup: (each) => each as never, broadcast: () => {},
      importDeps: async () => { reached += 1; throw new Error("not reached"); },
    });
    let answer: { status: number; body: Record<string, unknown> } | null = null;
    const ctx: ShareToolContext = {
      method: "POST", path: "/api/internal/share", res: {} as ServerResponse,
      json: ((_res: unknown, status: number, value: Record<string, unknown>) => { answer = { status, body: value }; }) as never,
      readBody: async () => body, bot: bot(), threadId: "thread-1", personMessage, post: () => "message-1",
    };
    return route(ctx).then(() => ({ ...answer!, reached }));
  }

  it("refuses the removed import action even when the person provides the link", async () => {
    const link = "https://github.com/acme/teams/tree/main/teams/helper";
    expect(await call({ action: "import", url: link }, null)).toMatchObject({ status: 400, reached: 0 });
    expect(await call({ action: "import", url: link }, `import ${link}`)).toMatchObject({ status: 400, reached: 0 });
  });

  it("refuses a local folder without creating an importer", async () => {
    const path = scratch();
    expect(await call({ action: "import", path }, `add ${path}`)).toMatchObject({ status: 400, reached: 0 });
  });

  it("makes and shows a card for export; a department only for its Chief", async () => {
    expect(await call({ action: "export" }, null)).toMatchObject({ status: 200, body: { text: expect.stringContaining("take out anything personal") } });
    expect(await call({ action: "export", department: true }, null)).toMatchObject({ status: 403 });
    expect(await call({ action: "publish" }, null)).toMatchObject({ status: 404 });
  });

});
