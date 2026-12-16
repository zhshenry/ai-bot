import { z } from "zod";
import { CodeHubError, type ReadCodeHub } from "./cli.ts";
import type { CodeHubReport, CodeHubSite } from "../../shared/codehub.ts";

const id = z.number().int().positive();
const sha = z.string().regex(/^[a-f0-9]{40,64}$/i);
const user = z.object({ id, username: z.string().min(1).max(128) });
export const identity = async (read: ReadCodeHub) => user.parse(await read("user"));
export function target(text: string, site: CodeHubSite) {
  const links = text.match(/https?:\/\/[^\s<>"，。！？）)\]]+/gi) ?? [];
  if (!links.length) return;
  if (links.length !== 1 || !links[0]!.toLowerCase().startsWith("https://" + site + "/")) throw new CodeHubError("link");
  const parts = links[0]!.split(/[?#]/)[0]!.split("/").slice(3);
  if (parts.at(-1) === "") parts.pop();
  if (parts.some(part => !/^[\w.-]+$/.test(part) || part === ".." || part === ".")) throw new CodeHubError("link");
  const index = parts.findIndex((part, i) => i >= 2 && /^(merge[_-]?requests?|issues?|files|tree|blob|commits|branches|tags)$/i.test(part));
  const name = (index < 0 ? parts : parts.slice(0, index)).filter((part, i) => !(i === index - 1 && part === "-")).join("/").replace(/\.git$/, "");
  if (!name.includes("/")) throw new CodeHubError("link");
  const kind = index < 0 ? "" : parts[index]!.toLowerCase();
  const number = parts[index + 1];
  if (/^(merge|issue)/.test(kind) && !/^[1-9]\d{0,9}$/.test(number ?? "")) throw new CodeHubError("link");
  return { name, url: links[0]!, mr: kind.startsWith("merge") ? number : undefined, issue: kind.startsWith("issue") ? number : undefined };
}
export async function project(read: ReadCodeHub, name: string, site: CodeHubSite) {
  const value = z.object({ id, path_with_namespace: z.string(), web_url: z.string().optional(), default_branch: z.string().nullish() }).parse(await read("projects/" + encodeURIComponent(name)));
  if (value.path_with_namespace !== name || value.web_url && !value.web_url.startsWith("https://" + site + "/")) throw new CodeHubError("link");
  return value;
}
const detail = z.object({ iid: id, title: z.string(), description: z.string().nullish(), state: z.string(), source_branch: z.string().optional(), target_branch: z.string().optional(), sha: sha.optional(), diff_refs: z.object({ base_sha: sha, head_sha: sha }).nullish(), changes_count: z.union([z.string(), z.number()]).optional() });
const change = z.object({ old_path: z.string(), new_path: z.string(), diff: z.string().nullish(), deleted_file: z.boolean().optional(), collapsed: z.boolean().optional(), too_large: z.boolean().optional() });
const comment = z.object({ body: z.string(), author: z.object({ username: z.string() }).optional(), resolved: z.boolean().optional(), position: z.object({ new_path: z.string().nullish(), new_line: z.number().nullish() }).nullish() });
const summary = z.object({ id: z.union([id, z.string()]).optional(), iid: id.optional(), name: z.string().optional(), title: z.string().optional(), state: z.string().optional(), web_url: z.string().optional(), updated_at: z.string().optional(), path: z.string().optional(), committed_date: z.string().optional() });
export async function materials(read: ReadCodeHub, site: CodeHubSite, name: string, projectId: number, accountId: number, question: string) {
  const link = target(question, site);
  if (link && link.name !== name) throw new CodeHubError("denied");
  const root = "projects/" + projectId + "/";
  const report: Omit<CodeHubReport, "text"> = { source: link?.url.split(/[?#]/)[0] ?? "https://" + site + "/" + name, partial: false };
  const pages = async <T>(path: string, schema: z.ZodType<T>) => {
    const rows: T[] = [];
    for (let page = 1; page <= 3; page++) {
      const chunk = z.array(schema).parse(await read(root + path + (path.includes("?") ? "&" : "?") + "per_page=30&page=" + page));
      rows.push(...chunk);
      if (chunk.length < 30) return rows;
    }
    report.partial = true;
    return rows;
  };
  const file = async (path: string, ref: string) => {
    if (!path || path.split("/").some(part => !part || part === "." || part === "..") || /[\\\0]/.test(path)) throw new CodeHubError("link");
    const data = z.object({ content: z.string(), encoding: z.literal("base64"), file_path: z.string(), commit_id: sha.optional() }).parse(await read(root + "repository/files/" + encodeURIComponent(path) + "?ref=" + encodeURIComponent(ref)));
    if (data.file_path !== path || data.commit_id && sha.safeParse(ref).success && data.commit_id !== ref) throw new CodeHubError("version");
    const body = Buffer.from(data.content, "base64").toString("utf8");
    if (body.includes("\0")) throw new CodeHubError("format");
    if (body.length > 6000) report.partial = true;
    return { path, ref, content: body.slice(0, 6000) };
  };
  const data: Record<string, unknown> = { project: name };
  if (link?.mr || link?.issue) {
    const iid = link.mr ?? link.issue;
    const item = (link.mr ? "merge_requests/" : "issues/") + iid;
    const info = detail.parse(await read(root + item));
    if (String(info.iid) !== iid) throw new CodeHubError("link");
    data.detail = info;
    const notes = await pages(item + "/notes", comment);
    data.notes = notes;
    report.notes = notes.length;
    if (link.mr) {
      const head = info.diff_refs?.head_sha ?? info.sha;
      if (!head || info.sha && info.sha !== head) throw new CodeHubError("version");
      const diff = z.object({ sha: sha.optional(), diff_refs: detail.shape.diff_refs, changes: z.array(change), overflow: z.boolean().optional() }).parse(await read(root + item + "/changes"));
      if ((diff.diff_refs?.head_sha ?? diff.sha) !== head || info.diff_refs && diff.diff_refs?.base_sha !== info.diff_refs.base_sha) throw new CodeHubError("version");
      report.version = (info.diff_refs ? info.diff_refs.base_sha.slice(0, 10) + " → " : "") + head.slice(0, 10);
      const readable = (row: z.infer<typeof change>) => !!row.diff && !row.too_large && !row.collapsed;
      const changes = diff.changes.filter(readable);
      report.files = changes.length;
      if (!info.diff_refs || diff.overflow || changes.length !== diff.changes.length || Number(info.changes_count) !== changes.length) report.partial = true;
      data.changes = changes;
      data.skipped = diff.changes.filter(row => !readable(row)).map(row => row.new_path);
      const context = [];
      for (const row of changes.filter(row => !row.deleted_file).slice(0, 2)) {
        try { context.push(await file(row.new_path, head)); }
        catch { report.partial = true; }
      }
      data.context = context;
      const current = detail.parse(await read(root + item));
      report.changed = (current.diff_refs?.head_sha ?? current.sha) !== head || current.diff_refs?.base_sha !== info.diff_refs?.base_sha;
    }
  } else {
    const url = new URL(link?.url ?? report.source);
    const path = url.searchParams.get("filePath");
    if (path) data.file = await file(path, url.searchParams.get("ref") || "HEAD");
    else {
      const query = question.replace(/https?:\/\/\S+/gi, "");
      const route = /待我|reviewer/i.test(query) ? "merge_requests?state=opened&reviewer_id=" + accountId
        : /\bmr\b|合并请求|merge request/i.test(query) ? "merge_requests?author_id=" + accountId
        : /issue|问题单/i.test(query) ? "issues?assignee_id=" + accountId
        : /分支|branch/i.test(query) ? "repository/branches"
        : /标签|\btag(s)?\b/i.test(query) ? "repository/tags"
        : /提交|commit/i.test(query) ? "repository/commits" : "repository/tree";
      data.query = route;
      data.items = await pages(route, summary);
    }
  }
  const serialized = JSON.stringify(data);
  if (serialized.length > 40000) report.partial = true;
  return { report, content: serialized.slice(0, 40000) };
}
