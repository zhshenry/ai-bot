import { afterEach, expect, it, vi } from "vitest";
import { parseMcpServerMutation, parseStoredMcpServer } from "../mcp-registry.ts";
import { mcpStdioServer } from "../mcp-gate-config.ts";
import { githubRepositoryTool, listMyRepositories, validRepositoryQuery as validate } from "./repository-queries.ts";
import { ToolDirectory } from "../mcp-directory.ts";

const sources = [{ name: "get_me" }, { name: "search_repositories" }];
const me = { content: [{ type: "text", text: '{"login":"sample","email":"not-returned@example.test"}' }] };
const results = { content: [{ type: "text", text: '{"total_count":0,"items":[]}' }] };

const access = { authorization: "Bearer sample", signal: new AbortController().signal };
const github = { url: "https://api.githubcopilot.com/mcp/", headers: { Authorization: access.authorization } };
const owned = { ...github, githubRepositories: true };
const item = { owner: { login: "Sample" }, name: "private", private: true, fork: true, created_at: "2026-12-01T01:00:00Z", pushed_at: null, description: "omit me" };
vi.mock("./mcp-network.ts", async importOriginal => ({
  ...await importOriginal<typeof import("./mcp-network.ts")>(),
  remoteRoute: () => undefined,
}));
afterEach(() => { vi.unstubAllGlobals(); });

it("binds owner enumeration to fresh consent, the official service and the private proxy configuration", () => {
  const current = parseStoredMcpServer("github", github);
  if (!current.ok) throw Error(current.error);
  expect(parseMcpServerMutation("github", { ...owned, headers: { Authorization: true } }, current.server).ok).toBe(false);
  expect(parseMcpServerMutation("github", { ...owned, url: "https://example.org/" }).ok).toBe(false);
  expect(parseMcpServerMutation("github", { ...owned, headers: { Authorization: "Bearer vault:old" } }).ok).toBe(false);
  const saved = parseMcpServerMutation("github", owned, current.server);
  if (!saved.ok) throw Error(saved.error);
  expect(JSON.parse(mcpStdioServer(saved.server)!.env!.AI_BOT_REMOTE_MCP_SERVER!).githubRepositories).toBe(true);
});

it("checks the caller, deduplicates pages, counts visible private forks and filters locally at midnight", async () => {
  const repos = Array.from({ length: 100 }, (_, i) => ({ ...item, name: "public" + i, private: false, created_at: "2026-11-30T15:59:59Z" }));
  const get = vi.fn().mockResolvedValueOnce(Response.json(repos)).mockResolvedValueOnce(Response.json([repos[99], item]));
  vi.stubGlobal("fetch", get);
  const run = vi.fn().mockResolvedValue(me);
  const input = { since: "2026-12-01T00:00:00+08:00" };
  const result = await listMyRepositories(input, new ToolDirectory(sources), run, access);
  expect(run).toHaveBeenCalledTimes(1);
  expect(get).toHaveBeenCalledTimes(2);
  expect(get.mock.calls[1]![0]).toBe("https://api.github.com/user/repos?affiliation=owner&visibility=all&sort=created&direction=desc&per_page=100&page=2");
  expect(get.mock.calls[0]![1]).toMatchObject({ method: "GET", redirect: "error", headers: { Authorization: access.authorization } });
  const text = result.content[0]!.text;
  expect(JSON.parse(text)).toMatchObject({ partial: true, visible: { public: 100, private: 1 }, matched: 1, items: [{ name: "private", fork: true }] });
  expect(text).not.toContain("omit me");
});

it("does not use REST outside the selection, follow redirects, fall back on error, or leak unrelated metadata", async () => {
  const get = vi.fn();
  vi.stubGlobal("fetch", get);
  const run = vi.fn().mockResolvedValue(me);
  expect((await listMyRepositories({}, new ToolDirectory(sources.slice(0, 1)), run, access)).isError).toBe(true);
  expect(get).not.toHaveBeenCalled();
  for (const response of [Response.json([{ ...item, owner: { login: "unrelated" } }]), ...[302,401,403,502].map(status => new Response("omit me", { status }))]) {
    get.mockResolvedValueOnce(response);
    const result = await listMyRepositories({}, new ToolDirectory(sources), run, access);
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).not.toContain("omit me");
  }
  expect(get).toHaveBeenCalledTimes(5);
  expect(run.mock.calls.every(([name]) => name === "get_me")).toBe(true);
});

it("lists only on the official endpoint with both selected tools and no name collision", () => {
  const url = "https://api.githubcopilot.com/mcp/";
  expect(githubRepositoryTool(url, sources)?.name).toBe("list_my_repositories");
  expect(githubRepositoryTool(url + "?other", sources)).toBeUndefined();
  expect(githubRepositoryTool("https://example.test/mcp/", sources)).toBeUndefined();
  expect(githubRepositoryTool(url, sources.slice(1))).toBeUndefined();
  expect(githubRepositoryTool(url, [...sources, { name: "list_my_repositories" }])).toBeUndefined();
});

it("uses the connected login, local midnight and forks in one bounded search", async () => {
  const call = vi.fn().mockResolvedValueOnce(me).mockResolvedValueOnce(results);
  const result = await listMyRepositories({ since: "2026-12-20T00:00:00+08:00", activity: "created" }, new ToolDirectory(sources), call);
  expect(call.mock.calls).toEqual([["get_me", {}], ["search_repositories", { query: "user:sample fork:true created:>=2026-12-19T16:00:00Z", perPage: 50, page: 1 }]]);
  expect(JSON.stringify(result)).not.toContain("not-returned");
  expect(JSON.stringify(result)).toContain("total_count");
  expect(JSON.stringify(result)).toContain("visible");
});

it("can check a specific repository for pushes and prevents search qualifier injection", async () => {
  const call = vi.fn().mockResolvedValueOnce(me).mockResolvedValueOnce(results);
  const directory = new ToolDirectory(sources);
  await listMyRepositories({ repository: "project org:other" }, directory, call);
  expect(call).not.toHaveBeenCalled();
  await listMyRepositories({ repository: "project", activity: "pushed", since: "2026-12-01T00:00:00Z" }, directory, call);
  expect(call).toHaveBeenLastCalledWith("search_repositories", { query: "repo:sample/project fork:true pushed:>=2026-12-01T00:00:00Z", perPage: 50, page: 1 });
});

it("does not widen a failed lookup, access an excluded tool or pass through arbitrary queries", async () => {
  const call = vi.fn().mockResolvedValue({ structuredContent: { login: "other org:secret" } });
  expect(validate({ query: "org:other" })).toBe(false);
  expect(validate({ since: "no" })).toBe(false);
  expect(validate({ activity: "pushed", page: 2 })).toBe(true);
  expect((await listMyRepositories({}, new ToolDirectory(sources), call)).isError).toBe(true);
  expect(call).toHaveBeenCalledTimes(1);
  call.mockResolvedValueOnce(me);
  expect((await listMyRepositories({}, new ToolDirectory(sources.slice(0, 1)), call)).isError).toBe(true);
  expect(call.mock.calls.every(([name]) => name === "get_me")).toBe(true);
});
