import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { RequestAuth } from "./request-auth.ts";
import { createShareRoutes, createShareToolRoute, type ShareToolContext } from "./routes/share.ts";
import { PASS } from "./routes/table.ts";
import { repoFolder, repoName } from "./share-github-repo.ts";
import { createCommunityPublisher } from "./share-publish.ts";
import { createShareHost } from "./share.ts";
import type { BotRecord } from "./store.ts";
import { createTeamTemplates, teamTemplatesFolder } from "./team-templates.ts";

const SKILL = "---\nname: report\ndescription: Weekly report.\n---\n\n# Report\n\nRun scripts/report.py.\n";
const SCRIPT = "import os\nprint(os.environ.get('WEEK', 'this week'))\n";
const TOKEN = `ghp_${"z".repeat(36)}`;
const folders: string[] = [];
const scratch = () => {
  const dir = mkdtempSync(join(tmpdir(), "aibot-team-templates-"));
  folders.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const helper = { id: "bot-1", name: "Reporter", title: "Weekly reports", color: "blue" } as BotRecord;
const ADMIN = { kind: "session", scopes: ["admin", "client"], via: "bearer", session: { id: "s1", email: "olive@acme.test" } } as unknown as RequestAuth;
const MEMBER = { kind: "session", scopes: ["client"], via: "bearer", session: { id: "s2", email: "rui@acme.test" } } as unknown as RequestAuth;

function setup(options: { team?: boolean } = {}) {
  const dataDir = scratch(), botFolder = scratch();
  const publisher = createCommunityPublisher({ access: () => null, selfHosted: true });
  const host = createShareHost({
    dataDir, bots: () => [helper], groups: () => [], routines: () => [], brief: () => undefined,
    collectTeamSkills: () => ({ ok: true, skipped: [], skillsByBot: new Map([["bot-1", [{ name: "report", description: "Weekly report.", instructions: SKILL, enabled: true }]]]) }),
    skillFiles: () => [{ path: "scripts/report.py", content: SCRIPT }], picture: () => undefined, botFolder: (id) => join(botFolder, id), publisher, patch: () => {},
  });
  let added = 0;
  const library = options.team === false ? null : { team: "Acme", templates: createTeamTemplates(dataDir, () => 1_700_000_000_000 + added++) };
  const view = { publicBot: (bot: BotRecord) => bot as never, publicGroup: (group: never) => group, broadcast: () => {} };
  const importDeps = async () => { throw new Error("not added in this test"); };
  const routes = createShareRoutes({
    host, localFolders: false, ...view, library, bots: () => [helper], routines: () => [], importDeps,
    who: (auth) => (auth.kind === "session" ? auth.session.email : undefined), personOf: () => null,
  });
  const tool = createShareToolRoute({ host, localFolders: false, ...view, library, bots: () => [helper], routines: () => [], importDeps });
  const request = async (auth: RequestAuth, method: string, path: string, body?: unknown) => {
    let answer: { status: number; body: any } = { status: 0, body: null };
    const url = new URL(`http://127.0.0.1${path}`);
    const out = await routes({
      req: {} as IncomingMessage, res: {} as ServerResponse, url, path: url.pathname, method, auth,
      json: ((_res: unknown, status: number, value: unknown) => { answer = { status, body: value }; }) as never,
      readBody: (async () => body) as never,
    });
    return out === PASS ? { status: 404, body: { error: "not routed" } } : answer;
  };
  const call = async (body: Record<string, unknown>, ctx: Partial<ShareToolContext> = {}) => {
    let answer: { status: number; body: any } = { status: 0, body: null };
    await tool({
      method: "POST", path: "/api/internal/share", res: {} as ServerResponse, readBody: async () => body, bot: helper, threadId: "thread-1",
      personMessage: "share yourself", post: () => "message-1", actsForAdmin: true, githubPerson: null,
      json: ((_res: unknown, status: number, value: unknown) => { answer = { status, body: value }; }) as never, ...ctx,
    });
    return answer;
  };
  return { host, dataDir, request, call, made: () => host.export({ scope: "bot", bot: helper }, []) };
}

describe("a team's own templates", () => {
  it("an admin adds one under team-files/templates/<slug>/; adding again replaces it and keeps the old one as <slug>.previous/", async () => {
    const { request, made, dataDir } = setup();
    const card = made().card;
    const first = await request(ADMIN, "POST", `/api/share/${card.id}/library`);
    expect(first).toMatchObject({ status: 201, body: { replaced: false, template: { slug: "reporter", name: "Reporter", scope: "bot", addedBy: "olive@acme.test" } } });
    const root = teamTemplatesFolder(dataDir);
    expect(root).toBe(join(dataDir, "team-files", "templates"));
    expect(readFileSync(join(root, "reporter", "skills", "report", "scripts", "report.py"), "utf8")).toBe(SCRIPT);
    writeFileSync(join(root, "reporter", "marker.txt"), "first");
    const again = await request(ADMIN, "POST", `/api/share/${card.id}/library`);
    expect(again).toMatchObject({ status: 201, body: { replaced: true } });
    expect(existsSync(join(root, "reporter.previous", "marker.txt"))).toBe(true);
    expect(existsSync(join(root, "reporter", "marker.txt"))).toBe(false);
    expect(readdirSync(root).sort()).toEqual(["reporter", "reporter.previous"]);
    expect(JSON.stringify(readdirSync(join(root, "reporter"), { recursive: true }))).not.toMatch(/library|\.json/);
  });

  it("lists name, kind, who added it and when; only an admin removes one", async () => {
    const { request, made } = setup();
    await request(ADMIN, "POST", `/api/share/${made().card.id}/library`);
    const listed = await request(ADMIN, "GET", "/api/share/library");
    expect(listed).toEqual({ status: 200, body: { team: "Acme", templates: [{ slug: "reporter", name: "Reporter", scope: "bot", tagline: "Weekly reports", addedBy: "olive@acme.test", addedAt: 1_700_000_000_000 }] } });
    const preview = await request(ADMIN, "POST", "/api/share/import?preview=1", { library: "reporter" });
    expect(preview).toMatchObject({ status: 404 });
    expect(await request(MEMBER, "DELETE", "/api/share/library/reporter")).toMatchObject({ status: 403 });
    expect(await request(MEMBER, "POST", `/api/share/${made().card.id}/library`)).toMatchObject({ status: 403 });
    expect(await request(ADMIN, "DELETE", "/api/share/library/reporter")).toEqual({ status: 200, body: { ok: true } });
    expect((await request(ADMIN, "GET", "/api/share/library")).body.templates).toEqual([]);
    expect(await request(ADMIN, "POST", "/api/share/import?preview=1", { library: "reporter" })).toMatchObject({ status: 404 });
    expect(await request(ADMIN, "DELETE", "/api/share/library/reporter")).toMatchObject({ status: 404 });
  });

  it("reads a library folder as untrusted: an edit that put a key in a script refuses the import", async () => {
    const { request, made, dataDir, call } = setup();
    await request(ADMIN, "POST", `/api/share/${made().card.id}/library`);
    writeFileSync(join(teamTemplatesFolder(dataDir), "reporter", "skills", "report", "scripts", "report.py"), `TOKEN = "${TOKEN}"\n`);
    const refused = await call({ action: "import_from_team_library", slug: "reporter" });
    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(/looks like it holds a key or password/);
  });

  it("is a Team Cloud's alone, and takes only plain slugs", async () => {
    const { request, made } = setup({ team: false });
    expect(await request(ADMIN, "GET", "/api/share/library")).toMatchObject({ status: 404 });
    expect(await request(ADMIN, "POST", `/api/share/${made().card.id}/library`)).toMatchObject({ status: 404 });
    const templates = createTeamTemplates(scratch());
    expect(() => templates.add("../escape", {}, { name: "x", scope: "bot", tagline: "" })).toThrow();
  });
});

describe("the share tool and the team's templates", () => {
  it("adds, lists and imports for the team's owner or an admin only, in a request of their own", async () => {
    const { call } = setup();
    expect(await call({ action: "export" })).toMatchObject({ status: 200 });
    expect(await call({ action: "add_to_team_library" }, { actsForAdmin: false })).toMatchObject({ status: 403 });
    expect(await call({ action: "add_to_team_library" }, { personMessage: null })).toMatchObject({ status: 403 });
    expect(await call({ action: "add_to_team_library" }, { actingName: "Olive" })).toMatchObject({ status: 201, body: { text: expect.stringContaining("Added Reporter in Acme's templates") } });
    expect((await call({ action: "list_team_library" })).body.text).toContain("added by Olive");
    expect(await call({ action: "add_to_team_library" })).toMatchObject({ status: 201, body: { text: expect.stringContaining("Replaced") } });
    expect((await call({ action: "list_team_library" })).body.text).toMatch(/- reporter: Reporter \(a bot\), Weekly reports; added 2023-11-14/);
    expect(await call({ action: "list_team_library" }, { actsForAdmin: false })).toMatchObject({ status: 403 });
    expect(await call({ action: "import_from_team_library", slug: "nope" })).toMatchObject({ status: 404 });
    expect(await call({ action: "import_from_team_library", slug: "reporter" }, { actsForAdmin: false })).toMatchObject({ status: 403 });
  });

  it("says there is no library off a Team Cloud", async () => {
    const { call } = setup({ team: false });
    expect(await call({ action: "list_team_library" })).toMatchObject({ status: 404, body: { error: expect.stringContaining("Team Cloud") } });
  });
});

describe("GitHub through the connection", () => {
  

  it("parses owner/repo and publication folders as plain names only", () => {
    expect(repoName("acme/playbooks")).toEqual({ owner: "acme", repo: "playbooks" });
    expect(repoName("https://github.com/acme/playbooks.git")).toEqual({ owner: "acme", repo: "playbooks" });
    for (const bad of ["acme", "acme/play/books", "../x/y", "acme/..", "-x/y"]) expect(repoName(bad), bad).toBeNull();
    expect(repoFolder(" templates/sales ")).toBe("templates/sales");
    expect(repoFolder(undefined)).toBe("");
    for (const bad of ["../x", "a/.git", "a/b/c/d/e/f/g"]) expect(repoFolder(bad), bad).toBeNull();
  });

  it("retired connected-app publication is refused while GitHub imports remain available", async () => {
    const { request, made } = setup();
    expect(await request(ADMIN, "GET", "/api/share/github")).toEqual({ status: 200, body: { connected: false, reason: "removed" } });
    expect(await request(ADMIN, "POST", `/api/share/${made().card.id}/publish-repo`, { repo: "acme/playbooks" })).toMatchObject({ status: 410, body: { code: "app_retired" } });
    expect(await request(ADMIN, "POST", `/api/share/${made().card.id}/publish-repo`, { repo: "nope" })).toMatchObject({ status: 410 });
    const missing = await request(ADMIN, "POST", "/api/share/import?preview=1", { url: "https://github.com/acme/private/tree/main/reporter" });
    expect(missing).toMatchObject({ status: 404 });
  });
});
