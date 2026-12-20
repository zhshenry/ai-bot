import { readBounded } from "../mcp-http.ts";
import { remoteFetch, remoteRoute } from "./mcp-network.ts";

const endpoint = "https://api.github.com/user/repos";
type Query = Record<string, unknown>;
type Entry = { name: string; private: boolean; fork: boolean; created_at: string; pushed_at: string | null };
type Access = { authorization: string; signal: AbortSignal; pipe?: string };

export async function ownedRepositories(login: string, input: Query, access: Access) {
  if (!/^Bearer [^\s,]+$/.test(access.authorization)) return "GitHub repository access requires a personal access token.";
  const route = remoteRoute(endpoint, process.env, access.pipe);
  const send = route ? remoteFetch(endpoint, route) : fetch;
  const seen = new Map<string, Entry>();
  const activity = input.activity === "pushed" ? "pushed" : "created";
  const signal = AbortSignal.any([access.signal, AbortSignal.timeout(20000)]);
  let partial = false;
  try {
    for (let page = 1; page <= 10; page++) {
      const response = await send(`${endpoint}?affiliation=owner&visibility=all&sort=${activity}&direction=desc&per_page=100&page=${page}`, {
        method: "GET", signal, credentials: "omit", redirect: "error",
        headers: { Authorization: access.authorization, Accept: "application/vnd.github+json", "User-Agent": "AI-Bot" },
      });
      if (response.status !== 200) {
        void response.body?.cancel().catch(() => {});
        if (response.status === 401) return "GitHub rejected the repository credential (401). Check the key.";
        if (response.status === 403 || response.status === 429) return "GitHub restricted repository listing. Check permissions, organization approval and rate limits.";
        return "GitHub repository listing unavailable. Visibility is unknown.";
      }
      const items = JSON.parse(await readBounded(response, 4 * 1024 * 1024));
      if (!Array.isArray(items) || items.length > 100) return "Invalid GitHub repository list.";
      const before = seen.size;
      for (const item of items) {
        if (typeof item?.owner?.login !== "string" || item.owner.login.toLowerCase() !== login.toLowerCase()) return "Could not verify repository ownership. No data returned.";
        const { name, private: hidden, fork, created_at, pushed_at } = item;
        if (typeof name !== "string" || !/^[\w.-]{1,100}$/.test(name) || typeof hidden !== "boolean" || typeof fork !== "boolean"
          || typeof created_at !== "string" || !Number.isFinite(Date.parse(created_at))
          || (pushed_at !== null && (typeof pushed_at !== "string" || !Number.isFinite(Date.parse(pushed_at))))) return "Invalid GitHub repository metadata.";
        const key = name.toLowerCase();
        if (seen.has(key)) partial = true;
        seen.set(key, { name, private: hidden, fork, created_at, pushed_at });
      }
      if (items.length < 100) break;
      if (page === 10 || seen.size === before) { partial = true; break; }
    }
  } catch {
    return "GitHub repository listing failed. Visibility is unknown. Do not switch to a browser.";
  }
  const all = [...seen.values()];
  const hidden = all.filter(item => item.private).length;
  const matches = all.filter(item => {
    const time = activity === "created" ? item.created_at : item.pushed_at;
    return (!input.repository || item.name.toLowerCase() === String(input.repository).toLowerCase())
      && (!input.since || time && Date.parse(time) >= Date.parse(String(input.since)));
  });
  const page = Number(input.page ?? 1);
  return { login, source: "user/repos", scope: "Owned repositories visible to this key, including forks. Counts before filters. Missing private repositories may be outside this key's selection. Never infer absence or switch to browser.",
    visible: { public: all.length - hidden, private: hidden }, partial, matched: matches.length, page,
    nextPage: page * 50 < matches.length ? page + 1 : null, items: matches.slice((page - 1) * 50, page * 50) };
}
