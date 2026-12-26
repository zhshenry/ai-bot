import { parseAskQuestions, questionAnswersById } from "../../shared/ask-question.ts";
import { redactSecretsInText } from "../../shared/redact.ts";
import { buildPlanApprovalElicitation, buildSchemaFormElicitation, isHumanOnlyTool, normalizeDelegatedQuestion } from "../drivers/elicitation.ts";
import type { NativeCliApps } from "../native-cli-apps.ts";

type Answer = Parameters<NativeCliApps["run"]>[4];
type Request = Parameters<Answer>[0];
type Detail = { input: Record<string, unknown>; automatic: boolean; description: string };

// Keep untrusted native arguments off the public permission event.
const details = new WeakMap<Request, Detail>();
export const desktopPermissionDetail = (request: Request) => details.get(request);
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const simple = /^(read|read_file|list_files|glob|grep|search|ls|file_search|readfile|write|write_file|edit|edit_file|multiedit|apply_patch|bash|powershell|shell)$/i;
const shell = /^(bash|powershell|shell)$/i;
const repeatable = /^(read|read_file|list_files|glob|grep|search|ls|file_search|readfile)$/i;

export async function desktopPermission(answer: Answer, base: Omit<Request, "type" | "requestType" | "summary" | "tool">, tool: string,
    input: Record<string, unknown>, options: { question?: boolean; allowSession?: boolean; session?: Set<string> } = {}) {
  const plan = /^(exitplanmode|exit_plan_mode)$/i.test(tool);
  const prompt = text(input.question) || text(input.prompt) || text(input.message);
  const question = options.question || isHumanOnlyTool(tool);
  const command = text(input.command);
  const target = command || text(input.file_path) || text(input.filePath) || text(input.path) || text(input.pattern) || text(input.description);
  const summary = redactSecretsInText([tool, target].filter(Boolean).join(" · ")).slice(0, 32000);
  if (question) {
    const proposal = plan ? buildPlanApprovalElicitation({ plan: redactSecretsInText(text(input.plan) || prompt) }) : null;
    const form = input.requestedSchema ? buildSchemaFormElicitation({ requestedSchema: input.requestedSchema, message: prompt }) : null;
    if (plan && !proposal || input.requestedSchema && !form) throw new Error("Answer this input in the original app.");
    const parsed = parseAskQuestions(input);
    if (!proposal && !form && !parsed && !prompt && options.question) throw new Error("Answer this input in the original app.");
    const questions = proposal?.card.questions ?? form?.card.questions ?? parsed ?? normalizeDelegatedQuestion({
      summary: redactSecretsInText(prompt || "Please answer in the original window."),
      choices: Array.isArray(input.options) ? input.options.map(text).filter(Boolean) : undefined,
    });
    const decision = await answer({ ...base, type: "request.opened", requestType: "question", tool, questions, summary });
    const message = decision.behavior === "answer" && decision.message?.trim();
    if (!message) return { allow: false, question: true };
    if (proposal) return { allow: proposal.parseAnswer(message)?.approved === true, question: true };
    if (form) {
      const response = form.parseAnswer(message);
      return { allow: response?.action === "accept", answers: response?.action === "accept" ? response.content : undefined, question: true };
    }
    const answers = questionAnswersById(message, questions.map(item => ({ id: item.question, question: item })));
    return { allow: !!(parsed || prompt) && Object.keys(answers).length === questions.length, answers, question: true };
  }
  const canRemember = repeatable.test(tool) && !!target && !command && options.allowSession === true;
  const key = JSON.stringify([tool, input]);
  if (canRemember && options.session?.has(key)) return { allow: true };
  const request: Request = { ...base, type: "request.opened", requestType: "permission", tool, summary,
    requiresExplicitApproval: !canRemember, ...(canRemember ? { allowSession: true } : {}), ...(command ? { commandLine: command } : {}) };
  const description = shell.test(tool) ? "Run a native desktop shell command. Its working directory is unverified."
    : repeatable.test(tool) ? "Read or search files in the original desktop chat." : "Write or edit local files in the original desktop chat.";
  details.set(request, { input, description, automatic: simple.test(tool) && !!target && shell.test(tool) === !!command });
  const decision = await answer(request);
  const allow = decision.behavior === "allow", always = canRemember && allow && decision.always === true;
  if (always) options.session?.add(key);
  return { allow, always };
}
