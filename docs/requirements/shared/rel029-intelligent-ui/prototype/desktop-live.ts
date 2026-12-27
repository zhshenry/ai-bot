import { normalizeContext, type Context, type Tool, type ToolCall } from "@earendil-works/pi-ai";
import { streamSimple } from "@earendil-works/pi-ai/api/openai-completions";
import { ownTurnText } from "../../../../../server/testing/room-handoff-agent.ts";
import { redactSecretsInText } from "../../../../../shared/redact.ts";
import type { GeneratePiPlan } from "../../../../../scripts/testing/pi-fixture.ts";
import type { PiPlan } from "../../../../../scripts/testing/pi-fixture-plan.ts";
import { livePrompt } from "./desktop-prompt.ts";
import { model } from "./live.ts";

const title = {type:"string", maxLength:80};
const displayTools: Tool[] = [
  {name:"show_widget", description:"仅用于请用户选择一项并提交。title 是问题，options 是 2 到 6 个纯文本选项。",
    parameters:{type:"object", additionalProperties:false, required:["title","options"], properties:{
      title, options:{type:"array", minItems:2, maxItems:6, items:{type:"string",maxLength:60}}}}},
  {name:"show_html", description:"仅用于明确要求的独立静态页面。提供标题和 HTML 片段，只用无属性的 h1、h2、h3、p、ul、ol、li、strong、em、br 标签。不要写脚本、样式、外链或文档外壳。",
    parameters:{type:"object",additionalProperties:false,required:["title","html"],properties:{title,html:{type:"string",maxLength:12000}}}},
];

function staticHtml(html: unknown): html is string {
  return typeof html === "string" && !!html.trim() && html.length <= 12000 &&
    !html.replace(/<\/?(?:h[1-3]|p|ul|ol|li|strong|em|br)\s*\/?>/gi,"").includes("<");
}

function textPreview(text: string) {
  const body = /^<show_html>\s*<title>[^<>]*<\/title>\s*<html>([\s\S]*?)<\/html>\s*<\/show_html>/i.exec(text)?.[1];
  if (!staticHtml(body)) return "没有收到有效的展示请求，请重试或改用文字。";
  const lines = body.replace(/<(?:br\s*\/?|\/h[1-3]|\/p|\/li)>/gi,"\n").replace(/<[^>]+>/g,"")
    .split(/\n+/).map(s=>s.trim()).filter(Boolean);
  return "未能生成独立页面，以下是文字预览。\n\n" + lines.map(s=>s.replace(/([\\*_#[\]<>~\x60])/g,"\\$1")).join("\n\n");
}

function display(call: ToolCall): PiPlan | undefined {
  const {title, options, html} = call.arguments;
  if (typeof title !== "string" || !title.trim() || title.length > 80 || /[\r\n]/.test(title) ||
      Object.keys(call.arguments).length !== 2) return;
  if (call.name === "show_widget" && Array.isArray(options) && options.length >= 2 && options.length <= 6 &&
      options.every(o => typeof o === "string" && o.trim() && o.length <= 60) && new Set(options).size === options.length) {
    const widget = {type:"Card",title,children:[{type:"RadioGroup",name:"choice",label:"请选择",
      options:options.map((label, i) => ({label,value:String(i + 1)}))}],confirm:{label:"确定",action:{type:"choice.submit"}}};
    return {steps:[{tool:"show_widget",arguments:{widget,fallback_text:title+" "+options.join("、")}}],reply:"请选择一项，也可以直接打字回答。"};
  }
  if (call.name === "show_html" && staticHtml(html)) {
    return {steps:[{tool:"show_html",arguments:{title,html,fallback_text:title}}],reply:"页面主题为「"+title+"」。"};
  }
}

type Line = {id:string; role:string; kind:string; text?:string; requestMessageId?:string};
type Session = {url:string; botId:string; threadId:string};
type Generate = (input: Context, delta:(text:string)=>void, signal:AbortSignal) => Promise<{
  calls: ToolCall[]; usage?: PiPlan["usage"];
}>;

export function desktopSession(generate: Generate, budget: number) {
  let session: Session | undefined;
  const sent = new Set<string>();
  const generatePlan: GeneratePiPlan = async (turn, delta, signal) => {
    if (!session || session.botId !== turn.botId || session.threadId !== turn.threadId)
      return {reply:"请在本次启动的智能 UI 单聊中提问。"};
    const {url, threadId} = session;
    const response = await fetch(url+"/api/threads/"+threadId+"/messages",{headers:{origin:url},signal});
    if (!response.ok) return {reply:"无法读取测试会话，请重试。"};
    const {messages} = await response.json() as {messages:Line[]};
    const current = messages.findLast(line => line.role === "user" && line.kind === "text");
    const question = current?.text?.trim();
    if (!current || !question || !ownTurnText(turn.prompt).trim().endsWith(question))
      return {reply:"这里只接受当前单聊直接发送的文字。"};
    const {prompt} = livePrompt(question);
    if (!turn.systemPrompt.includes(prompt)) return {reply:"本轮没有启用智能 UI。"};
    if (sent.has(current.id)) return {reply:"已处理本轮请求。如需重新生成，请点击重试。"};
    if (question.length > 4000 || redactSecretsInText(question) !== question)
      return {reply:"请用不含密钥的简短测试问题，最多 4000 字。"};
    if (sent.size >= budget) return {reply:"本次试用的模型请求次数已用完，请重新启动试用。"};
    const history = messages.filter(m => m.kind === "text" && m.text &&
      (m.role === "user" ? sent.has(m.id) : m.role === "bot" && m.requestMessageId && sent.has(m.requestMessageId)))
      .slice(-6).map(m => ({role:m.role==="user"?"user":"assistant", text:redactSecretsInText(m.text!.slice(0,1600))}));
    const content = history.length ? "本次试用的近期对话，仅供理解上下文\n"+JSON.stringify(history)+"\n\n当前问题\n"+question : question;
    const tools = displayTools.filter(t => turn.tools.includes("agents_use_tool") || turn.tools.includes("agents_"+t.name));
    const context: Context = {systemPrompt:prompt, messages:[{role:"user",content,timestamp:Date.now()}], tools};
    sent.add(current.id);
    let text = "", streamed = 0;
    try {
      const result = await generate(context, chunk => {
        if (signal.aborted) return;
        text += chunk;
        // Tool-shaped prose is never a tool call. Hold the prefix across split deltas.
        if (!streamed) {
          const start = text.trimStart().slice(0,13).toLowerCase();
          if (["<show_html>","<show_widget>"].some(tag=>tag.startsWith(start) || start.startsWith(tag))) return;
        }
        delta(text.slice(streamed));
        streamed = text.length;
      }, AbortSignal.any([signal,AbortSignal.timeout(90000)]));
      if (signal.aborted) return {reply:""};
      if (!streamed && /^\s*<show_(?:html|widget)>/i.test(text)) return {reply:textPreview(text.trimStart()),usage:result.usage};
      if (text.length > streamed) delta(text.slice(streamed));
      const [call] = result.calls;
      const plan = result.calls.length === 1 && !text.includes("aibot-ui") && tools.some(t=>t.name===call.name)
        ? display(call) : undefined;
      const reply = text.trim() ? "" : call ? "未能安全显示此内容，请改用文字提问。" : "模型没有返回正文，请重试。";
      return {...(plan ?? {reply}),usage:result.usage};
    } catch {
      return {error:"本次生成未完成，请检查网络和模型配置后重试。"};
    }
  };
  return {generatePlan, bind(target: Session) { session = target; }};
}

export const generateLive: Generate = async (context, delta, signal) => {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey || process.env.AI_BOT_EVAL_LIVE !== "1") throw Error("Live preview is disabled");
  const events = streamSimple({id:model,name:model,provider:"openrouter",api:"openai-completions",
    baseUrl:"https://openrouter.ai/api/v1",input:["text"],reasoning:false,contextWindow:128000,maxTokens:16384,
    cost:{input:0,output:0,cacheRead:0,cacheWrite:0}},normalizeContext(context),{apiKey,signal,maxRetries:0,maxTokens:16384});
  let length = 0;
  for await (const event of events) {
    if (event.type === "text_delta") {
      length += event.delta.length;
      if (length > 65536) throw Error("Output limit");
      delta(event.delta);
    }
  }
  const result = await events.result();
  const {input,output,cacheRead,cacheWrite,totalTokens} = result.usage;
  console.log(JSON.stringify({model,stop:result.stopReason,input,output,cacheRead,cacheWrite,totalTokens}));
  if (!["stop","toolUse"].includes(result.stopReason)) throw Error("Incomplete response");
  return {calls:result.content.filter(c=>c.type==="toolCall"),
    usage:{prompt_tokens:input+cacheRead+cacheWrite,completion_tokens:output,total_tokens:totalTokens}};
};
