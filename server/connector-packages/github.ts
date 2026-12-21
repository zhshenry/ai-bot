import { HOSTED_MCP_ENDPOINTS } from "../../shared/hosted-mcp.ts";
import { allowsTool } from "../../shared/tool-scope.ts";
import { listMyRepositories, validRepositoryQuery } from "../github/repository-queries.ts";
import type { ToolDirectory } from "../mcp-directory.ts";
import type { GithubRead } from "./format.ts";
import type { PublicConnectorStore } from "./store.ts";

export interface GithubBinding {
  owner: "public/github" | "custom" | "unknown";
  server: string;
  type: string;
  url: string;
  enabled: boolean;
  verifiedLogin: string;
  revision: string;
  bot: { id: string; mcpServers?: readonly string[]; toolScope?: unknown };
  assignedBot?: string;
  approved: readonly GithubRead[];
  directory: ToolDirectory;
  permits: (name: GithubRead, args: Record<string, unknown>) => boolean;
  call: (name: GithubRead, args: Record<string, unknown>, signal: AbortSignal) => Promise<unknown>;
}

function bound(binding: GithubBinding | undefined) {
  return binding?.owner === "public/github" && binding.type === "http" && binding.url === HOSTED_MCP_ENDPOINTS.github
    && binding.enabled && /^[a-zA-Z0-9-]{1,39}$/.test(binding.verifiedLogin) && !!binding.revision
    && (!binding.assignedBot || binding.assignedBot === binding.bot.id)
    && (!binding.bot.mcpServers || binding.bot.mcpServers.includes(binding.server));
}

// Only the host supplies the live binding and its model, account, repository and task policy.
export async function readGithubRepositories(store: PublicConnectorStore, resolve: () => GithubBinding | undefined,
  input: Record<string, unknown>, signal: AbortSignal) {
  signal.throwIfAborted();
  const instance = store.status()?.instance;
  const initial = resolve();
  if (!instance || !initial || !bound(initial) || !validRepositoryQuery(input)) throw new Error("GitHub binding unavailable");
  const { server, verifiedLogin, revision, directory } = initial;
  const botId = initial.bot.id;
  const query = structuredClone(input);
  const check = (name: GithubRead, args: Record<string, unknown>) => {
    signal.throwIfAborted();
    const current = resolve();
    if (!current || !bound(current) || current.server !== server || current.bot.id !== botId
      || current.verifiedLogin !== verifiedLogin || current.revision !== revision || !store.allows(instance, name)
      || !current.approved.includes(name) || !current.permits(name, args)
      || !allowsTool(current.bot.toolScope, { kind: "mcp", server, name: "list_my_repositories" }, query)
      || !allowsTool(current.bot.toolScope, { kind: "mcp", server, name }, args)) {
      throw new Error("GitHub read denied");
    }
    return current;
  };
  check("search_repositories", { query: query.repository ? "repo:" + verifiedLogin + "/" + query.repository : "user:" + verifiedLogin });
  return listMyRepositories(query, directory, async (name, args) => {
    if (name !== "get_me" && name !== "search_repositories") throw new Error("Unknown GitHub tool");
    const host = check(name, args);
    if (name === "search_repositories" && !(String(args.query) + " ").startsWith(
      (query.repository ? "repo:" + verifiedLogin + "/" + query.repository : "user:" + verifiedLogin) + " ")) {
      throw new Error("GitHub identity changed");
    }
    const result = await host.call(name, args, signal);
    check(name, args);
    return result;
  });
}
