import type { CatalogTool, ToolDirectory } from "../mcp-directory.ts";
import { compileToolSchema } from "../mcp-schema-validator.ts";
import { githubMcp } from "./mcp-network.ts";
import { ownedRepositories } from "./owned-repositories.ts";

type Input = Record<string, unknown>;
const lookup = {
  name: "list_my_repositories",
  description: "List my visible GitHub repositories including forks. Uses authorized owner listing when enabled, otherwise GitHub search. For new repos use activity=created and since at local midnight. For updates use pushed. Report visible counts and coverage. Never infer private access from empty results or switch to a browser without permission.",
  inputSchema: {
    type: "object", additionalProperties: false, properties: {
      activity: { type: "string", enum: ["created", "pushed"], description: "Defaults to created." },
      since: { type: "string", format: "date-time", description: "Inclusive start with timezone, e.g. 2026-01-15T00:00:00+08:00." },
      repository: { type: "string", pattern: "^[A-Za-z0-9_.-]{1,100}$", description: "Optional exact name under my login, to check visibility." },
      page: { type: "integer", minimum: 1, maximum: 20, description: "50 results per page." },
    },
  },
  annotations: { readOnlyHint: true },
};

export const validRepositoryQuery = compileToolSchema(lookup.inputSchema);

export function githubRepositoryTool(url: string, tools: CatalogTool[]) {
  if (githubMcp(url) && !tools.some(t => t.name === lookup.name)
    && ["get_me", "search_repositories"].every(name => tools.some(t => t.name === name))) return lookup;
}

function record(value: unknown): value is Input {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function payload(result: unknown) {
  if (!record(result) || result.isError) return;
  if (record(result.structuredContent)) return result.structuredContent;
  const first = Array.isArray(result.content) && result.content[0];
  if (first?.type === "text") {
    try {
      const parsed: unknown = JSON.parse(first.text);
      if (record(parsed)) return parsed;
    } catch { return; }
  }
}

const failed = (text: string) => ({ isError: true, content: [{ type: "text", text }] });

export async function listMyRepositories(input: Input, directory: ToolDirectory, run: (name: string, args: Input) => Promise<unknown>, access?: Parameters<typeof ownedRepositories>[2]) {
  if (!validRepositoryQuery(input) || input.since && !Number.isFinite(Date.parse(String(input.since)))) return failed("Check the repository name, time with timezone and page. Nothing was run.");
  const call = async (name: string, args: Input) => {
    const target = directory.call({ name, arguments: args });
    if ("answer" in target) return;
    return payload(await run(target.name, target.arguments));
  };
  const login = (await call("get_me", {}))?.login;
  if (typeof login !== "string" || !/^[a-zA-Z0-9-]{1,39}$/.test(login)) return failed("Cannot verify the connected GitHub account. No repositories searched.");
  const owner = input.repository ? `repo:${login}/${input.repository}` : `user:${login}`;
  if (access) {
    if ("answer" in directory.call({ name: "search_repositories", arguments: { query: owner } })) return failed("Repository lookup excluded.");
    const result = await ownedRepositories(login, input, access);
    if (typeof result === "string") return failed(result);
    return { isError: false, content: [{ type: "text", text: JSON.stringify(result) }] };
  }
  const activity = input.activity === "pushed" ? "pushed" : "created";
  const filter = input.since ? ` ${activity}:>=${new Date(String(input.since)).toISOString().slice(0, 19)}Z` : "";
  const result = await call("search_repositories", { query: `${owner} fork:true${filter}`, perPage: 50, page: input.page ?? 1 });
  if (!result) return failed("Repository search did not return a result. Visibility is unknown.");
  const scope = "Only repositories visible to this connection and indexed by GitHub search. Counts cover this search page only. An empty result does not establish absence or private access. For owner listing enable api.github.com when entering the GitHub key. Do not switch to the browser.";
  const items = result.items;
  const pageVisible = Array.isArray(items) && items.every(item => typeof item?.private === "boolean")
    ? { public: items.filter(item => !item.private).length, private: items.filter(item => item.private).length } : null;
  return { isError: false, content: [{ type: "text", text: JSON.stringify({ login, source: "search", scope, pageVisible, result }) }] };
}
