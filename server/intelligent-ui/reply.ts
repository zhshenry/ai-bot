import type { UiProgram } from "../../shared/intelligent-ui.ts";
import type { InteractiveTurn } from "../harness/public-reply.ts";
import { savedReplyText } from "../harness/public-reply.ts";
import { parseAnswer, names } from "./compile.ts";

const instructions = [
  "Use the user's language. Give the conclusion in ordinary Markdown first, including the default inputs, initial result and units. Keep it useful without a UI.",
  "Only for useful local exploration (adjusting, filtering, visualizing or comparing), follow with one aibot-ui fence. Skip redundant tables. Plain questions and source examples stay Markdown.",
  "Approvals, collecting choices, actions and independent pages use existing tools and their normal permissions. For an explicitly requested standalone page, use the native show_html tool when offered. Never print tool markup, duplicate a widget/page with an interactive block, or claim success without a tool result.",
  "Inside the fence write one JSX root with top-level useState for strings/numbers. Pure local functions and stateless children allowed. No DOM, modules, network, side effects, Date, randomness or credentials.",
  "Box/Row(gap?), Text(variant=heading|muted), Metric(label,value,unit?), Slider(label,min,max,step,value,unit?,onChange), Progress(value from 0 to 1,label?), Select/Tabs(label,options=[{label,value:string}],value,onChange), Button(onClick). Events pass the new value directly. Buttons may only update local state.",
  "Chart(type=bar|line|pie|scatter,data,xKey,yKey,unit?), Diff(before,after), RangeBar(start,end,label?) using epoch milliseconds. For zones use time.toInstant('YYYY-MM-DDTHH:mm',ianaZone,'reject') at each endpoint and time.toLocal(ms,ianaZone) returning {date,time,offsetMinutes}.",
  "Use Math.floor(base*(100+rate)/100) for integer percentage floors. For money preserve precision and round only the displayed result to two decimals, never truncate averages. Never invent missing inputs, values or data references.",
  '~~~aibot-ui title="字号试算"',
  'function Size(){const [n,setN]=useState(14);return <Box><Slider label="字号" min={10} max={24} step={1} value={n} onChange={setN}/><Text>{n} px</Text></Box>}',
  '~~~',
].join("\n").replaceAll("~~~", "\x60\x60\x60");

type Access = {binding: NonNullable<UiProgram["binding"]>; prompt: string; summary?: string};

export function beginReply(access: Access | undefined, enabled: () => boolean): InteractiveTurn {
  const items = new Map<string, {raw: string; compiled: Map<string, UiProgram>}>();
  return {
    prompt: instructions + "\n" + (access?.prompt ?? "No external data bindings or Table for this answer."),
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
