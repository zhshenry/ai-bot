import { expect, it } from "vitest";
import { GitHubReadPlan, prepareGitHubRead } from "./github-read-plan.ts";
import type { ChatToolCallView, ChatToolSession } from "./chat-mcp-tools.ts";

const signal = new AbortController().signal;
const safe = (s: string) => s;
const actions = ["list_commits", "list_releases"].flatMap(name => ["one", "two"].map(repo => ({
  id: name + repo, name: "github_call_tool", arguments: { name, arguments: { owner: "sample", repo } },
})));
const view = (_: string, args: Record<string, unknown>): ChatToolCallView => ({
  github: "same-connection", grant: String(args.name), title: String(args.name), permissionTool: "mcp__github__" + args.name,
  input: args.arguments as Record<string, unknown>, ask: true,
  definition: { name: String(args.name), description: "Bounded GitHub read", parameters: { type: "object", required: ["owner", "repo"] } },
});
const tools = { view, validate() {} };
const show = (i: number) => view("", actions[i]!.arguments);

it("reviews the four proposed reads together and consumes only each approved operation once", async () => {
  const plan = new GitHubReadPlan();
  plan.begin(actions);
  const first = await plan.prepare(actions[0]!.id, show(0), "user", tools, signal, safe);
  expect(first.related?.map(op => [op.tool, op.arguments.repo])).toEqual([
    ["mcp__github__list_commits", "two"], ["mcp__github__list_releases", "one"], ["mcp__github__list_releases", "two"],
  ]);
  first.approve?.("checked");
  for (const i of [1,2,3]) {
    const check = () => plan.prepare(actions[i]!.id, show(i), "user", tools, signal, safe);
    expect((await check()).reuse).toBe("checked");
    expect((await check()).reuse).toBeUndefined();
  }
});

it("does not carry decisions into another plan, authorization, account, tool, definition or arguments", async () => {
  for (const change of [{ github: "other" }, { input: { owner: "sample", repo: "other" } }, { permissionTool: "mcp__github__delete_repository" },
    { alwaysConfirm: true as const }, { definition: { ...show(1).definition!, description: "changed" } }]) {
    const plan = new GitHubReadPlan();
    plan.begin(actions);
    const start = await plan.prepare(actions[0]!.id, show(0), "user", tools, signal, safe);
    start.approve?.("checked");
    expect((await plan.prepare(actions[1]!.id, { ...show(1), ...change }, "user", tools, signal, safe)).reuse).toBeUndefined();
    expect((await plan.prepare(actions[2]!.id, show(2), "new instructions", tools, signal, safe)).reuse).toBeUndefined();
    plan.begin(actions);
    expect((await plan.prepare(actions[3]!.id, show(3), "user", tools, signal, safe)).reuse).toBeUndefined();
  }
});

it("declines to batch untrusted servers, writes or invalid arguments and never grants on a fallback", async () => {
  const plan = new GitHubReadPlan();
  plan.begin(actions);
  for (const mount of [{ ...tools, view: () => ({ ...show(1), github: undefined }) }, { ...tools, view: () => view("", { name: "create_issue", arguments: { owner: "sample", repo: "two" } }) },
    { ...tools, validate() { throw Error("excluded"); } }]) {
    plan.begin(actions);
    expect((await plan.prepare(actions[0]!.id, show(0), "user", mount as Pick<ChatToolSession, "view" | "validate">, signal, safe)).related).toBeUndefined();
  }
  plan.begin(actions);
  await plan.prepare(actions[0]!.id, show(0), "user", tools, signal, safe);
  expect((await plan.prepare(actions[1]!.id, show(1), "user", tools, signal, safe)).reuse).toBeUndefined();
});

it("checks the remote target schema before asking for review", async () => {
  const call = { ...show(1), input: { sort: "created" }, definition: undefined, resolveDefinition: async () => ({
    name: "search_repositories", description: "Search", parameters: { type: "object", properties: { sort: { enum: ["updated"] } } },
  }) };
  expect(await prepareGitHubRead(call, signal)).toContain("sort");
  expect(await prepareGitHubRead({ ...call, input: { sort: "updated" } }, signal)).toBeUndefined();
});

it("prevents repeat approval after a failed GitHub search even when its definition timed out", () => {
  const plan = new GitHubReadPlan();
  const search = { ...show(0), permissionTool: "mcp__github__search_repositories", input: { query: "skydive" }, definition: undefined };
  plan.attempt(search, "turn")?.record?.({ ok: false });
  expect(plan.attempt(search, "turn")?.reason).toContain("failed");
  expect(plan.attempt({ ...search, definition: { ...show(0).definition!, name: "search_repositories" } }, "turn")?.reason).toContain("failed");
  expect(plan.attempt({ ...search, github: "another" }, "turn")?.reason).toBeUndefined();
  expect(plan.attempt({ ...search, github: undefined }, "turn")).toBeUndefined();
  expect(plan.attempt({ ...search, permissionTool: "mcp__github__create_issue" }, "turn")).toBeUndefined();
});

it("stops identical failed GitHub lookups and page opens, not corrected queries or unrelated sites", () => {
  const plan = new GitHubReadPlan();
  const open: ChatToolCallView = { title: "browser", ask: true, kind: "browser", operation: "agent_browser_open", input: { url: "https://github.com/sample?tab=repositories" } };
  for (const call of [open, show(0)]) {
    const first = plan.attempt(call, "turn");
    expect(first?.reason).toBeUndefined();
    first?.record?.({ ok: false });
    expect(plan.attempt(call, "turn")?.reason).toContain("failed");
    expect(plan.attempt({ ...call, input: { ...call.input, page: 2 } }, "turn")?.reason).toBeUndefined();
    expect(plan.attempt(call, "updated request")?.reason).toBeUndefined();
  }
  expect(plan.attempt({ ...open, input: { url: "https://example.test" } }, "turn")).toBeUndefined();
});
