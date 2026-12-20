import { validRepositoryQuery } from "../github/repository-queries.ts";
import { lenientToolValidator, schemaProblems } from "../mcp-schema-validator.ts";
import type { ChatToolCallView, ChatToolSession } from "./chat-mcp-tools.ts";

type PlannedCall = { id: string; name: string; arguments: Record<string, unknown> };
type Operation = { tool: string; arguments: Record<string, unknown>; definition: NonNullable<ChatToolCallView["definition"]> };
type Prepared = { related?: Operation[]; approve?: (reason: string) => void; reuse?: string };

export async function prepareGitHubRead(call: ChatToolCallView, signal: AbortSignal) {
  if (!call.github) return;
  if (call.resolveDefinition) {
    call.definition = await call.resolveDefinition(signal);
    call.resolveDefinition = undefined;
  }
  const def = call.definition;
  if (!def) return;
  const validate = def.name === "list_my_repositories" ? validRepositoryQuery : lenientToolValidator(def.parameters);
  if (validate && !validate(call.input)) {
    return `Nothing ran. Invalid GitHub input: ${schemaProblems(validate.errors).join(", ")}. Check the tool schema. For new repositories use list_my_repositories with activity=created and since, or a created: qualifier instead of sort=created.`;
  }
}

function operation(call: ChatToolCallView, safe: (s: string) => string): Operation | undefined {
  const { permissionTool: tool, definition, input } = call;
  if (!call.github || !tool || !definition || !call.ask || call.alwaysConfirm || call.kind
    || !["list_commits", "list_releases"].includes(definition.name) || !tool.endsWith("__" + definition.name)
    || typeof input.owner !== "string" || !input.owner || typeof input.repo !== "string" || !input.repo
    || !lenientToolValidator(definition.parameters)?.(input)) return;
  const op = { tool, definition, arguments: input };
  const text = JSON.stringify(op);
  if (safe(text) === text) return op;
}

export class GitHubReadPlan {
  private calls: PlannedCall[] = [];
  private approved = new Map<string, { key: string; reason: string }>();
  private failed = new Set<string>();

  attempt(call: ChatToolCallView, request: string) {
    const page = call.kind === "browser" && call.operation === "agent_browser_open" && typeof call.input.url === "string"
      && URL.parse(call.input.url)?.origin === "https://github.com";
    if (!page && !(call.github && ["get_me", "list_my_repositories", "search_repositories", "search_commits", "list_commits", "list_releases"].includes(call.definition?.name ?? ""))) return;
    const key = JSON.stringify([request, call.github, call.permissionTool, call.input]);
    if (this.failed.has(key)) return { reason: "This GitHub lookup already failed. Do not repeat it. Report the limitation or ask for the repository link." };
    return { record: (result: { ok: boolean }) => { if (!result.ok) this.failed.add(key); } };
  }

  begin(calls: PlannedCall[]) {
    this.approved.clear();
    this.calls = calls.length >= 2 && calls.length <= 12 && new Set(calls.map(c => c.id)).size === calls.length ? calls : [];
  }

  async prepare(id: string, current: ChatToolCallView, authorization: string, tools: Pick<ChatToolSession, "validate" | "view">,
    signal: AbortSignal, safe: (s: string) => string): Promise<Prepared> {
    if (!this.calls.length || !current.github || !authorization) return {};
    const first = operation(current, safe);
    if (!first) return {};
    const key = (op: Operation) => JSON.stringify([authorization, current.github, op]);
    const previous = this.approved.get(id);
    this.approved.delete(id);
    if (previous?.key === key(first)) return { reuse: previous.reason };
    if (this.calls[0]!.id !== id) return {};
    const related: Operation[] = [];
    const targets = new Map<string, string>();
    for (const part of this.calls.slice(1)) {
      let call: ChatToolCallView;
      try {
        const args = structuredClone(part.arguments);
        tools.validate(part.name, args);
        call = tools.view(part.name, args);
      } catch { return {}; }
      if (call.github !== current.github || call.input.owner !== current.input.owner
        || await prepareGitHubRead(call, signal)) return {};
      const next = operation(call, safe);
      if (!next) return {};
      related.push(next);
      targets.set(part.id, key(next));
    }
    if (JSON.stringify([first, related]).length > 24000) return {};
    return { related, approve: reason => {
      for (const [callId, fingerprint] of targets) this.approved.set(callId, { key: fingerprint, reason });
    } };
  }
}
