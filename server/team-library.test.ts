import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchGithubTeam, fetchLibraryTeam, fetchTeamCatalog, githubManifestUrls, libraryTeamRoles, TEAM_LIBRARY_REPOSITORY } from "./team-library.ts";

const retained = ["engineering", "atlas", "big4-consultant-for-bots", "ceo", "clicky", "daily-ai-news-report", "diagram-architect", "gemini", "mausbot-2", "odyeeey", "selma", "studio", "team-14", "team-15", "team-17", "team-2"];
const excludedSlugs = [
  "eros-conformal", "jarvis", "juno-csm", "kimon", "kocelmemex-department", "mausbot",
  "mausbot-3", "mausbot-4", "mausbot-5", "mausbot-6", "mausbot-7", "mausbot-8", "phu-loc",
  "team-12", "team-16", "team-18", "team-6", "team-9",
  "competitor-watch", "seo-growth", "jett-video-editor", "team-3",
  "colin", "social-design-studio", "team-8", "team-5",
  "100x-marketing", "reddit-lead-miner", "inbox-follow-up", "japan-life-admin", "taiwan-life-admin",
  "ai-media-studio", "base-dev", "kisho", "mailbot", "midia", "petsourcingexpert", "phong-van-hanh-it",
  "proxy-validator", "sm", "swiggy", "team-13", "video-repurposing", "ziggy",
  "team-7", "team-10", "mausbot-10", "seo-growth-2", "team-4", "1",
  "marketing", "maus", "mausbot-9", "quan-gia", "team", "team-11",
];
const manifest = { format: "openmaus.team", version: 2, team: { name: "Engineering", members: [{ key: "lead", name: "Ada", title: "Tech Lead", description: "Coordinates the work", appearance: { color: "purple" } }] } };
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
afterEach(() => vi.unstubAllGlobals());

describe("AI Bot's adapted template library", () => {
  it("offers exactly the selected 16 templates and 28 roles without network access", async () => {
    const network = vi.fn(() => { throw new Error("Unexpected upstream request"); });
    vi.stubGlobal("fetch", network);
    const catalog = await fetchTeamCatalog();
    expect(catalog.repositoryUrl).toBe(TEAM_LIBRARY_REPOSITORY);
    expect(catalog.teams.map((entry) => entry.slug)).toEqual(retained);
    expect(catalog.teams.reduce((sum, entry) => sum + entry.members, 0)).toBe(28);
    expect(catalog.teams.every((entry) => entry.requires.apps.length === 0)).toBe(true);
    expect(network).not.toHaveBeenCalled();
  });

  it.each(excludedSlugs)("keeps the excluded template unavailable: %s", async (slug) => {
    const network = vi.fn(() => { throw new Error("Unexpected upstream request"); });
    vi.stubGlobal("fetch", network);
    await expect(fetchLibraryTeam(slug)).rejects.toMatchObject({ status: 404 });
    expect(network).not.toHaveBeenCalled();
  });

  it.each(retained)("loads the adapted package with current instructions: %s", async (slug) => {
    const document = await fetchLibraryTeam(slug);
    const pkg = document.package;
    expect(document.format).toBe("openmaus.package");
    expect(document.version).toBe(2);
    expect(pkg.id).toBe(slug);
    expect(pkg.notes).toContain("39aa6538882af63c85448447ef29ef9657d406f9");
    expect(pkg.requirements.platforms).toEqual(["Windows", "Linux"]);
    expect(pkg.connections).toBeUndefined();
    for (const agent of pkg.agents) {
      expect(agent.soul).toContain("持续主聊天");
      expect(agent.soul).toContain("coordinate_bots");
      expect(agent.soul).not.toMatch(/OpenMausBot|MausBot|Binit|黄志鹏|localhost:8765|\/Users\/|~\/|oc_[a-f0-9]{24,}|start_thread|close_thread/);
      expect(agent.seed).toBeUndefined();
      expect(agent.connections).toBeUndefined();
      expect(agent.approval).toBeUndefined();
    }
  });

  it("returns separate copies so preview edits cannot change future imports", async () => {
    const preview = await fetchLibraryTeam("team-15");
    preview.package.agents[0]!.soul = "changed preview";
    const next = await fetchLibraryTeam("team-15");
    expect(next.package.agents[0]!.soul).toContain("Sage");
  });

  it("uses exactly the same packages for Chief suggestions and import previews", async () => {
    vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected upstream request"); }));
    const catalog = await fetchTeamCatalog(), suggestions = await libraryTeamRoles();
    expect(suggestions.map((team) => team.name)).toEqual(catalog.teams.map((team) => team.name));
    for (let index = 0; index < retained.length; index++) {
      const pkg = (await fetchLibraryTeam(retained[index]!)).package;
      expect(suggestions[index]!.roles.map((role) => role.name)).toEqual(pkg.agents.map((agent) => agent.name));
      expect(suggestions[index]!.roles.filter((role) => role.lead).map((role) => role.name)).toEqual(pkg.agents.filter((agent) => agent.key === pkg.team?.leader).map((agent) => agent.name));
    }
  });

  it("keeps only the three selected schedules, all paused with explicit time zones", async () => {
    const routines = (await Promise.all(retained.map(fetchLibraryTeam))).flatMap((document) => document.package.routines ?? []);
    expect(routines).toHaveLength(3);
    expect(routines.every((routine) => !routine.enabledAfterInstall && routine.schedule.type === "cron" && routine.schedule.timeZone === "Asia/Shanghai")).toBe(true);
  });

  it("uses native data tools and the actual decision lead", async () => {
    const pkg = (await fetchLibraryTeam("team-15")).package;
    expect(pkg.team?.leader).toBe("vega");
    expect(pkg.agents[1]!.soul).toContain("data_load");
    expect(pkg.agents[1]!.soul).toContain("data_export");
    expect(JSON.stringify(pkg)).not.toContain("localhost:8765");
    expect(pkg.requirements.apps).toEqual([]);
    expect((await fetchLibraryTeam("team-17")).package.team?.leader).toBe("pm");
  });

  it("keeps odyeeey's supported procedures and marks Feishu as not connected", async () => {
    const pkg = (await fetchLibraryTeam("odyeeey")).package;
    expect(pkg.skills?.entries).toHaveLength(6);
    expect(pkg.agents[0]!.soul).toContain("飞书桥接状态为“待接入”");
    expect(pkg.routines).toBeUndefined();
    expect(JSON.stringify(pkg)).not.toMatch(/lark-cli|feishu-bridge|oc_[a-f0-9]{24,}|WorkSpace/);
  });

  it("does not promise Office conversion or rendered diagrams without actual tools", async () => {
    expect((await fetchLibraryTeam("team-14")).package.agents[0]!.soul).toContain("需要实际可用的文档库");
    expect((await fetchLibraryTeam("diagram-architect")).package.agents[0]!.soul).toContain("缺少渲染器时交付可编辑源文件");
  });

  it("rejects invalid and unknown template identifiers", async () => {
    await expect(fetchLibraryTeam("../private")).rejects.toThrow("invalid");
    await expect(fetchLibraryTeam("not-curated")).rejects.toMatchObject({ status: 404 });
  });
});

describe("explicit GitHub imports", () => {
  it("normalizes public GitHub repository, blob, and raw links", () => {
    expect(githubManifestUrls("https://github.com/acme/team")).toEqual([
      "https://raw.githubusercontent.com/acme/team/main/botmrr.md",
      "https://raw.githubusercontent.com/acme/team/main/team.md",
      "https://raw.githubusercontent.com/acme/team/main/team.mausteam.json",
      "https://raw.githubusercontent.com/acme/team/master/botmrr.md",
      "https://raw.githubusercontent.com/acme/team/master/team.md",
      "https://raw.githubusercontent.com/acme/team/master/team.mausteam.json",
    ]);
    expect(githubManifestUrls("https://github.com/acme/team/blob/main/presets/seo.mausteam.json")).toEqual([
      "https://raw.githubusercontent.com/acme/team/main/presets/seo.mausteam.json",
    ]);
    expect(githubManifestUrls("https://raw.githubusercontent.com/acme/team/main/team.mausteam.json")).toEqual([
      "https://raw.githubusercontent.com/acme/team/main/team.mausteam.json",
    ]);
    expect(() => githubManifestUrls("http://example.com/team.json")).toThrow("public HTTPS GitHub");
    expect(() => githubManifestUrls("https://github.com/acme/team/blob/main/run.sh")).toThrow("Markdown playbook");
  });

  it("falls back from main to master for a repository link", async () => {
    const fetcher = vi.fn(async (url: string | URL | Request) =>
      String(url).endsWith("team.mausteam.json") && String(url).includes("/master/")
        ? response(manifest)
        : response({}, 404),
    ) as unknown as typeof fetch;

    const loaded = await fetchGithubTeam("https://github.com/acme/team", fetcher);
    if (loaded.format !== "openmaus.team") throw new Error("expected a legacy team");
    expect(loaded.team.members[0]?.name).toBe("Ada");
    expect(fetcher).toHaveBeenCalledTimes(6);
  });

  it("loads a shared team file (package v2) from GitHub as a file, without its claimed publisher", async () => {
    const shared = JSON.parse(readFileSync(join(import.meta.dirname, "..", "shared", "package-fixtures", "full-team.v2.json"), "utf8"));
    const fetcher = vi.fn(async () => response(shared)) as unknown as typeof fetch;
    const loaded = await fetchGithubTeam("https://github.com/acme/team/blob/main/sales-desk-1.3.0.openmaus.json", fetcher);
    if (loaded.format !== "openmaus.package" || loaded.version !== 2) throw new Error("expected a shared team");
    expect(loaded.package.team?.name).toBe("Sales desk");
    expect(loaded.package.publisher).toBeUndefined();
  });
});
