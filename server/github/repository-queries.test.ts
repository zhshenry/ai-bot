import { expect, it, vi } from "vitest";
import { githubRepositoryTool, listMyRepositories, validRepositoryQuery as validate } from "./repository-queries.ts";
import { ToolDirectory } from "../mcp-directory.ts";

const sources = [{ name: "get_me" }, { name: "search_repositories" }];
const me = { content: [{ type: "text", text: '{"login":"sample","email":"not-returned@example.test"}' }] };
const results = { content: [{ type: "text", text: '{"total_count":0,"items":[]}' }] };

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
