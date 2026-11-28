// Templates over HTTP (the department Share modal and the chat card) and behind the bots' `share` tool.
import type { ServerResponse } from "node:http";

import { PackageFormatError } from "../../shared/package-format.ts";
import type { TemplateCard } from "../../shared/share-card.ts";
import { readShareFolder, type ShareFolder } from "../../shared/share-folder.ts";
import type { WireBot, WireGroup } from "../../shared/wire.ts";
import type { json as sendJson } from "../harness/http.ts";
import { PackageImportError, importPackageDocument, importTeamManifest, type PackageImportDeps, type PackageImportResult } from "../package-import.ts";
import { ownerOrAdmin, type RequestAuth } from "../request-auth.ts";
import type { Routine } from "../routines.ts";
import { GithubTemplateError } from "../share-github.ts";
import { cardText, ShareError, type ShareHost } from "../share.ts";
import type { TeamTemplates } from "../team-templates.ts";
import { zipFolder } from "../share-zip.ts";
import type { BotRecord, GroupRecord } from "../store.ts";
import { parseTeamManifest } from "../team-manifest.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface ShareRouteDeps {
  host: ShareHost;
  /** The bots and routines this request's person may see. */
  bots(auth: RequestAuth): readonly BotRecord[];
  routines(auth: RequestAuth): readonly Routine[];
  /** True on a desktop's own server: template folders may be saved on this computer. */
  localFolders: boolean;
  importDeps(auth: RequestAuth | null): Promise<PackageImportDeps>;
  publicBot(bot: BotRecord): WireBot;
  publicGroup(group: GroupRecord): WireGroup;
  broadcast(payload: Record<string, unknown>): void;
  /** A Team Cloud's name and its own templates; absent anywhere else. */
  library?: { team: string; templates: TeamTemplates } | null;
  /** Who a request is, as the team's library names whoever added a template. */
  who?(auth: RequestAuth): string | undefined;
  /** A request's person on a Team Cloud, whose own GitHub their repository may use. */
  personOf?(auth: RequestAuth): string | null;
}

const NO_LIBRARY = "A team's own templates are on a Team Cloud.";

/** Words for an untrusted folder's refusal: the format's own sentence, else a plain one. */
function refusal(error: unknown): { status: number; error: string } | null {
  if (error instanceof ShareError || error instanceof GithubTemplateError) return { status: error.status, error: error.message };
  if (error instanceof PackageFormatError) return { status: error.code === "too_large" ? 413 : 400, error: error.message };
  if (error instanceof PackageImportError) return { status: error.status, error: error.message };
  return null;
}

/** Adds a template's bots alongside everything here: a bot template joins no department, a department arrives as a
 * new one. The answer has the shape `/api/teams/import` has, plus how many apps wait to be connected. */
export function addTemplate(folder: ShareFolder, deps: PackageImportDeps, view: Pick<ShareRouteDeps, "publicBot" | "publicGroup" | "broadcast">) {
  let imported: PackageImportResult;
  let apps = 0;
  if (folder.kind === "package") {
    const result = importPackageDocument(folder.document, { trust: "file", mode: "add", ...(folder.scope === "bot" ? { noDepartment: true } : {}) }, deps);
    if (result.alreadyAdded) throw new ShareError("This template is already added.", 409);
    imported = result;
    apps = folder.document.package.requirements.apps.length + (folder.document.package.connections?.length ?? 0);
  } else {
    let manifest;
    try {
      manifest = parseTeamManifest(folder.manifest as Parameters<typeof parseTeamManifest>[0]);
    } catch (error) {
      throw new ShareError(error instanceof Error ? error.message : "This folder has no bot.md or team.md.");
    }
    imported = importTeamManifest(manifest, { mode: "add" }, deps);
  }
  const bots = imported.bots.map((bot) => view.publicBot(deps.store.bot(bot.id) ?? bot));
  const groups = imported.groups.map((group) => ({ ...view.publicGroup(deps.store.group(group.id) ?? group), messages: [] }));
  for (const bot of bots) view.broadcast({ kind: "bot", bot });
  for (const group of groups) view.broadcast({ kind: "group", group });
  return {
    name: imported.name, section: imported.section, bots, groups, routines: imported.routines, offeredSkills: imported.offeredSkills,
    connections: imported.connections, skipped: imported.skipped, brief: imported.brief, appsToConnect: apps,
  };
}

const TEMPLATE_PATH = /^\/api\/share\/([a-f0-9]{16})(\/publish|\/publish-repo|\/library|\/save|\/download)?$/;
const LIBRARY_PATH = /^\/api\/share\/library\/([a-z0-9][a-z0-9-]{0,47})$/;

/** Adds the template to the team's library, as its folder is now. */
function addToLibrary(host: ShareHost, library: TeamTemplates, id: string, addedBy: string | undefined) {
  const { card } = host.get(id);
  const { slug, files } = host.files(id);
  return library.add(slug, files, { name: card.name, scope: card.scope, tagline: card.tagline, ...(addedBy ? { addedBy } : {}) });
}

export function createShareRoutes(deps: ShareRouteDeps): RouteHandler {
  const { host } = deps;
  const answer = (res: ServerResponse, json: typeof sendJson, error: unknown) => {
    const known = refusal(error);
    if (!known) throw error;
    return json(res, known.status, { error: known.error });
  };
  const mayOpen = (auth: RequestAuth, id: string) => {
    const record = host.record(id);
    return Boolean(record) && (record!.botId === undefined || deps.bots(auth).some((bot) => bot.id === record!.botId));
  };
  return async ({ req, res, path, method, auth, json, readBody }) => {
    if (method === "GET" && path === "/api/share/library") {
      if (!deps.library) return json(res, 404, { error: NO_LIBRARY });
      return json(res, 200, { team: deps.library.team, templates: deps.library.templates.list() });
    }
    const removing = method === "DELETE" ? path.match(LIBRARY_PATH) : null;
    if (removing) {
      if (!deps.library) return json(res, 404, { error: NO_LIBRARY });
      if (!ownerOrAdmin(auth)) return json(res, 403, { error: "Only the team's admins remove templates from its library." });
      try {
        deps.library.templates.remove(removing[1]!);
        return json(res, 200, { ok: true });
      } catch (error) {
        return answer(res, json, error);
      }
    }
    if (method === "GET" && path === "/api/share/github") return json(res, 200, { connected: false, reason: "removed" });
    if (method === "POST" && path === "/api/share/export") {
      const body = await readBody(req) as Record<string, unknown>;
      const bots = deps.bots(auth);
      try {
        if (typeof body?.botId === "string") {
          const bot = bots.find((each) => each.id === body.botId && !each.hidden);
          if (!bot) return json(res, 404, { error: "That bot no longer exists." });
          return json(res, 201, host.export({ scope: "bot", bot }, deps.routines(auth)).card);
        }
        if (typeof body?.department !== "string" || !body.department.trim()) return json(res, 400, { error: "Choose a group to share." });
        const section = body.department.trim();
        return json(res, 201, host.export({ scope: "department", section, bots }, deps.routines(auth)).card);
      } catch (error) {
        return answer(res, json, error);
      }
    }
    const m = path.match(TEMPLATE_PATH);
    if (!m) return PASS;
    const id = m[1]!;
    if (!mayOpen(auth, id)) return json(res, 404, { error: "This template was deleted." });
    try {
      if (method === "GET" && !m[2]) return json(res, 200, host.get(id));
      if (method === "DELETE" && !m[2]) {
        host.delete(id);
        return json(res, 200, { ok: true });
      }
      if (method === "POST" && m[2] === "/publish") return json(res, 200, await host.publish(id));
      if (method === "POST" && m[2] === "/library") {
        if (!deps.library) return json(res, 404, { error: NO_LIBRARY });
        if (!ownerOrAdmin(auth)) return json(res, 403, { error: "Only the team's admins add templates to its library." });
        return json(res, 201, addToLibrary(host, deps.library.templates, id, deps.who?.(auth)));
      }
      if (method === "POST" && m[2] === "/publish-repo") return json(res, 410, { error: "The connected-app publishing integration has been removed.", code: "app_retired" });
      if (method === "POST" && m[2] === "/save") {
        if (!deps.localFolders) return json(res, 403, { error: "Saving to a folder works in the desktop app. Download the template instead." });
        const body = await readBody(req) as Record<string, unknown>;
        if (typeof body?.path !== "string") return json(res, 400, { error: "Choose a folder to save the template in." });
        return json(res, 200, { path: host.saveTo(id, body.path) });
      }
      if (method === "GET" && m[2] === "/download") {
        const { slug, files } = host.files(id);
        const zip = zipFolder(slug, files);
        res.writeHead(200, { "content-type": "application/zip", "content-length": zip.length, "content-disposition": `attachment; filename="${slug}.zip"`, "cache-control": "no-store" });
        res.end(zip);
        return;
      }
    } catch (error) {
      return answer(res, json, error);
    }
    return PASS;
  };
}

export interface ShareToolContext {
  method: string;
  path: string;
  res: ServerResponse;
  json: typeof sendJson;
  readBody: () => Promise<unknown>;
  bot: BotRecord;
  threadId: string;
  /** The person's own message that started this turn; null when a person didn't start it. */
  personMessage: string | null;
  /** Puts a card in this conversation; its message id, or null when the conversation is gone. */
  post(text: string, card: TemplateCard): string | null;
  /** On a Team Cloud, whether the person this turn acts for is an owner or admin there; true anywhere else. */
  actsForAdmin?: boolean;
  /** The person whose own GitHub this turn may use (in their own chat), when each person on the team connects it. */
  githubPerson?: string | null;
  /** The name the team's library records for whoever this turn acts for. */
  actingName?: string;
}

const addedWords = (added: ReturnType<typeof addTemplate>) =>
  `Added ${added.bots.map((bot) => bot.name).join(", ")}${added.section ? ` in a new group, ${added.section}` : ""}. Routines arrived paused${added.appsToConnect ? `, and ${added.appsToConnect} apps need the person's own accounts` : ""}.`;

const PRIVATE_DETAILS = "Before anyone publishes it, read the files and take out anything personal: people's names, emails, phone numbers, client names, private links or facts only this person should know. Keep the instructions general. Edit the files in that folder directly; Publish re-reads them.";

/** The `share` tool exports templates and adds templates from the team's library. */
export function createShareToolRoute(deps: Omit<ShareRouteDeps, "bots"> & { bots(): readonly BotRecord[]; routines(): readonly Routine[]; importDeps(auth: null): Promise<PackageImportDeps> }) {
  const { host } = deps;
  const shown = (ctx: ShareToolContext, card: TemplateCard) => {
    const messageId = ctx.post(cardText(card), card);
    if (messageId) host.shown(card.id, ctx.threadId, messageId);
  };
  return async (ctx: ShareToolContext): Promise<typeof PASS | void> => {
    if (ctx.method !== "POST" || ctx.path !== "/api/internal/share") return PASS;
    const body = (await ctx.readBody() ?? {}) as Record<string, unknown>;
    const reply = (status: number, text: string) => ctx.json(ctx.res, status, status < 300 ? { text } : { error: text });
    const department = body.department === true;
    const section = ctx.bot.section?.trim() ?? "";
    if (department && (!ctx.bot.chiefOfStaff || !section)) return reply(403, "Only a group's Chief of Staff can share the group. Share yourself instead, or ask the person to use the group's Share.");
    try {
      if (body.action === "export") {
        const target = department ? { scope: "department" as const, section, bots: deps.bots() } : { scope: "bot" as const, bot: ctx.bot };
        const made = host.export(target, deps.routines(), ctx.bot);
        shown(ctx, made.card);
        const counts = made.card.counts;
        return reply(200, [
          `Made the template folder at ${made.dir} (${counts.skills} skills, ${counts.routines} routines that will arrive paused, ${counts.apps} apps by name only). It has no chats, memory, keys or connection addresses.`,
          PRIVATE_DETAILS,
          "If something you learned would help anyone using this template, add it to a skill in the folder. A card with Publish and Details is in the chat; call share with action publish only when the person asks to publish.",
        ].join("\n"));
      }
      if (body.action === "publish") {
        const record = host.latest(ctx.bot.id, department ? "department" : "bot");
        if (!record) return reply(404, "There is no template to publish yet. Call share with action export first.");
        const card = await host.publish(record.id);
        if (!record.cards.some((each) => each.threadId === ctx.threadId)) shown(ctx, card);
        if (card.status === "published") return reply(200, `Published. The template is at ${card.link} and the pull request for review is ${card.prUrl}.`);
        if (card.fallback) return reply(409, `Publishing isn't available here (${card.fallback === "sign_in" ? "this app isn't signed in to MausBot" : "the community service isn't offered here"}). The card offers Save folder… and the community repository's upload page instead; tell the person.`);
        return reply(502, card.error ?? "Publishing failed. Try again shortly.");
      }
      if (body.action === "list_team_library" || body.action === "add_to_team_library" || body.action === "import_from_team_library") {
        if (!deps.library) return reply(404, "There is no team library here: a team's own templates are on a Team Cloud.");
        if (!ctx.personMessage || ctx.actsForAdmin === false) return reply(403, "Only the team's owner or an admin can use the team's templates, in a request of their own. Tell the person.");
        const { team, templates } = deps.library;
        if (body.action === "list_team_library") {
          const listed = templates.list();
          if (!listed.length) return reply(200, `${team}'s library has no templates yet.`);
          return reply(200, [`${team}'s templates (import one with share action import_from_team_library and its slug):`,
            ...listed.map((one) => `- ${one.slug}: ${one.name} (${one.scope === "bot" ? "a bot" : "a group"})${one.tagline ? `, ${one.tagline}` : ""}; added${one.addedBy ? ` by ${one.addedBy}` : ""} ${new Date(one.addedAt).toISOString().slice(0, 10)}`)].join("\n"));
        }
        if (body.action === "add_to_team_library") {
          const record = host.latest(ctx.bot.id, department ? "department" : "bot");
          if (!record) return reply(404, "There is no template to add yet. Call share with action export first.");
          const added = addToLibrary(host, templates, record.id, ctx.actingName);
          return reply(201, `${added.replaced ? "Replaced" : "Added"} ${added.template.name} in ${team}'s templates${added.replaced ? "; the one it replaced is kept beside it" : ""}.`);
        }
        const slug = typeof body.slug === "string" ? body.slug.trim() : "";
        if (!templates.has(slug)) return reply(404, `${team}'s library has no template ${slug.slice(0, 48) || "with that slug"}. Call share with action list_team_library to see them.`);
        return reply(201, addedWords(addTemplate(readShareFolder(templates.files(slug)), await deps.importDeps(null), deps)));
      }
      if (body.action === "publish_to_repo") return reply(410, "The connected-app publishing integration has been removed.");
      return reply(400, "action must be export, publish, add_to_team_library, list_team_library, import_from_team_library.");
    } catch (error) {
      const known = refusal(error);
      if (!known) throw error;
      return reply(known.status, known.error);
    }
  };
}
