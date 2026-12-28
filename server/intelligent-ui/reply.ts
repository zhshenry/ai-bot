import type { UiProgram } from "../../shared/intelligent-ui.ts";
import type { InteractiveTurn } from "../harness/public-reply.ts";
import { savedReplyText } from "../harness/public-reply.ts";
import { parseAnswer, names } from "./compile.ts";

const instructions = [
  "Use the user's language. Give the conclusion in ordinary Markdown first, including the default inputs, initial result and units. Keep it useful without a UI.",
  "Choose ONE presentation by purpose. Plain answers, one-off calculations and code examples stay Markdown. Skip redundant tables.",
  "When the person wants to try different inputs or compare results in chat, write an aibot-ui fence DIRECTLY after the answer. This built-in feature needs NO tool lookup, HTML, widget or SQL. Use a Slider or Select with a live Metric. Never send a local selection to the bot.",
  "When they want to submit an answer to you, use show_widget (via find_tool then use_tool when hidden). Use ask_user for a blocking decision. For an independent web page, complex application or custom canvas use show_html. For new data queries use Data. Keep actions and approvals in their normal tools. Never print tool markup, duplicate a presentation or claim an action succeeded without a result.",
  "Inside the fence write one JSX root with top-level useState for strings/numbers. Pure local functions and stateless children allowed. No DOM, modules, network, side effects, Date, randomness or credentials.",
  "Box/Row(gap?), Text(variant=heading|muted), Metric(label,value,unit?,decimals?), Slider(label,min,max,step,value,unit?,onChange), Progress(value from 0 to 1,label?), Select/Tabs(label,options=[{label,value:string}],value,onChange), Button(onClick). Events pass the new value directly. Buttons may only update local state.",
  "Chart(type=bar|line|pie|scatter,data,xKey,yKey,unit?), Diff(before,after), RangeBar(start,end,label?) using epoch milliseconds. For zones use time.toInstant('YYYY-MM-DDTHH:mm',ianaZone,'reject') at each endpoint and time.toLocal(ms,ianaZone) returning {date,time,offsetMinutes}.",
  "Use Math.floor(base*(100+rate)/100) for integer percentage floors. Keep money numeric and use decimals={2} on Metric for display. Never invent missing inputs, values or data references.",
].join("\n");

const standalone = [
  "No external data bindings or Table for this answer.",
  '```aibot-ui title="阅读用时"',
  'function Reading(){const [n,setN]=useState(10);return <Box><Slider label="每天页数" min={1} max={30} step={1} value={n} onChange={setN}/><Metric label="读完120页" value={Math.ceil(120/n)} unit="天"/></Box>}',
  '```',
].join("\n");

type Access = {binding: NonNullable<UiProgram["binding"]>; prompt: string; summary?: string};

export function beginReply(access: Access | undefined, enabled: () => boolean): InteractiveTurn {
  const items = new Map<string, {raw: string; compiled: Map<string, UiProgram>}>();
  return {
    prompt: "\n" + instructions + "\n" + (access?.prompt ?? standalone) + "\n",
    binding: access?.binding.ref === "result" || access?.binding.ref === "document" ? access.binding.ref : undefined,
    project(itemId, chunk, final, textOnly) {
      const item = items.get(itemId) ?? {raw: "", compiled: new Map<string, UiProgram>()};
      item.raw = final ? chunk : item.raw + chunk;
      if (final) items.delete(itemId);
      else items.set(itemId, item);
      if (!/[\x60~]/.test(item.raw)) return;
      const raw = savedReplyText(item.raw);
      const parsed = parseAnswer(raw, access?.binding, names, {final, compiled: item.compiled, textOnly: textOnly || !enabled()});
      if (final && access?.summary && !parsed.blocks?.some(b => b.kind === "markdown") &&
          parsed.blocks?.some(b => b.kind === "interactive" && b.program?.binding?.revision === access.binding.revision)) {
        return {text: access.summary, blocks: [{kind:"markdown", text:access.summary}, ...parsed.blocks]};
      }
      if (!parsed.blocks?.some(b => b.kind === "interactive")) return {text: parsed.text};
      return parsed;
    },
  };
}
