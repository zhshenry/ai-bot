import { interactiveReplies, savedReplyText, type InteractiveTurn } from "../../../../../server/harness/public-reply.ts";
import type { UiProgram } from "../../../../../shared/intelligent-ui.ts";
import { components } from "../../../../../tests/evals/intelligent-ui/prompt.ts";
import { names, parseAnswer } from "./compile.ts";
import { dataset } from "./data.ts";
import { desktopCases } from "./desktop-cases.ts";
import { livePrompt, sampleSummary } from "./desktop-prompt.ts";

export function begin(question: string, generate = false): InteractiveTurn | undefined {
  const live = generate ? livePrompt(question) : undefined;
  const sample = !live && desktopCases.find(t => question.includes(t.text));
  if (!live && (!sample || !sample.expectUi)) return;
  const ref = live?.ref ?? (sample ? sample.ref : undefined);
  const grant = ref ? dataset(ref) : undefined;
  const items = new Map<string, { raw: string; compiled: Map<string,UiProgram> }>();
  return {
    prompt: live?.prompt ?? [
      "For local exploration in this desktop chat, first give an independent Markdown conclusion with the initial result.",
      "Use one aibot-ui fenced block for adjustable values, comparisons or filters. Plain answers and source examples stay Markdown.",
      "Use show_widget for collecting answers and show_html for independent pages. Do not duplicate either in the reply.",
      'Opening line: ```aibot-ui' + (grant ? ' data="' + grant.ref + '"' : "") + ' title="标题"',
      "Write one JSX function Panel({data}) with top-level useState, no DOM, networking, imports or side effects.",
      ...Object.entries(components).filter(([name]) => name !== "Table" || grant?.ref === "orders_q3").map(([name,args]) => name+" "+args),
    ].join("\n"),
    project(itemId, chunk, final, textOnly) {
      const item = items.get(itemId) ?? {raw:"", compiled:new Map<string,UiProgram>()};
      item.raw = final ? chunk : item.raw + chunk;
      if (final) items.delete(itemId);
      else items.set(itemId,item);
      if (!item.raw.includes("`")) return;
      const raw = savedReplyText(item.raw);
      const visible = final ? raw : raw.replace(/(^|\n) {0,3}`+[^\n]*$/, "$1");
      const result = parseAnswer(visible,grant,names,{final,compiled:item.compiled,textOnly});
      if (!result.blocks?.some(b => b.kind === "interactive")) return {text:result.text};
      if (final && grant && !result.blocks.some(b => b.kind === "markdown") &&
          result.blocks.some(b => b.kind === "interactive" && b.program?.binding?.ref === grant.ref)) {
        const summary = sampleSummary(grant.ref);
        if (summary) return {text:summary,blocks:[{kind:"markdown",text:summary},...result.blocks]};
      }
      return result;
    },
  };
}

if (process.env.AI_BOT_TEST_SEALED_PATH === "1" && process.env.AI_BOT_TEST_PI_TRACE) {
  interactiveReplies.begin = question => begin(question, process.env.AI_BOT_TEST_UI_GENERATION === "1");
}
