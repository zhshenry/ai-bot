import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import Markdown from "react-markdown";
import gfm from "remark-gfm";
import { ArrowUp, Check, ChevronRight, CirclePlay, Clock3, CodeXml, Copy, Layers, MapPin, Menu, Moon, SlidersHorizontal, Sun, Users, X, ChartColumn, Square, Database, FileDiff, FileText, Bell, Globe, CalendarClock, SunMedium, Calculator, FileCode, PenTool } from "lucide-react";
import type { examples, holdoutExamples, answer } from "./samples.ts";
import { Card, Placeholder } from "./card.tsx";
import { presentMarkdown, trialOverview } from "./presentation.ts";
import type { Frame } from "./validate.ts";
import "@fontsource-variable/geist";
import "./style.css";

type Answer = ReturnType<typeof answer> & {usage?: {input?: number; output?: number}; review?: string};
type Config = { examples: ReturnType<typeof examples>; held: ReturnType<typeof holdoutExamples>; model: string; ready: boolean };
const modes = {standard: "标准样例", replay: "模型回放", held: "新题回放", live: "自由提问"};
const icons = [SlidersHorizontal, Users, Clock3, ChartColumn, MapPin, Layers, FileDiff, FileText, Bell, Globe, CalendarClock, SunMedium];
const testIcons = [FileCode, Bell, Globe, Globe, MapPin, SlidersHorizontal, FileText, Users, FileCode, Calculator,
  SlidersHorizontal, Clock3, MapPin, ChartColumn, FileDiff, Globe, Calculator, FileText, FileCode, PenTool];
type Mode = keyof typeof modes;

function Source({raw, close}: {raw: string; close: () => void}) {
  const modal = useRef<HTMLDialogElement>(null);
  const [copy, setCopy] = useState("复制");
  useEffect(() => { modal.current?.showModal(); }, []);
  return <dialog ref={modal} onClose={close} aria-label="回答源码">
    <div className="between"><h2>回答源码</h2>
      <button onClick={async () => {
        try {await navigator.clipboard.writeText(raw); setCopy("已复制");}
        catch {setCopy("请手动复制");}
      }}>{copy === "已复制" ? <Check/> : <Copy/>}{copy}</button>
      <button aria-label="关闭" onClick={close}><X/></button>
    </div>
    <pre>{raw}</pre>
  </dialog>;
}

function Prose({text, fraction = 1}: {text: string; fraction?: number}) {
  return <div className="markdown">
    <Markdown remarkPlugins={[gfm, [presentMarkdown, Math.ceil(text.length * fraction)]]}
      skipHtml disallowedElements={["a", "img", "input"]} unwrapDisallowed>{text}</Markdown>
  </div>;
}

function Response({item, mode, standard}: {item: Answer; mode: Mode; standard: () => void}) {
  const [source, setSource] = useState(false);
  const [run, setRun] = useState(0);
  const [elapsed, setElapsed] = useState(Infinity);
  const overview = useMemo(() => {
    const [intro, tool] = item.blocks ?? [];
    if (intro?.kind === "markdown" && tool?.kind === "interactive" && tool.program) {
      return trialOverview(intro.text, item.question);
    }
  }, [item]);
  const [keepFull, setKeepFull] = useState(false);
  const checkRange = useCallback((view?: Frame) => {
    if (!overview) return;
    const {steps} = overview;
    if (!view || !Array.from(view.controls.values()).some(c => c.type === "Slider" &&
      c.p.min === steps[0] && c.p.max === steps.at(-1) && c.p.step === 1)) setKeepFull(true);
  }, [overview]);
  const compact = overview && !keepFull;
  const blocks = item.blocks ?? [{kind: "markdown" as const, text: item.text}];
  const durations = blocks.map(b => b.kind === "markdown" ? Math.min(1650, 500 + b.text.length * 17) : 850);
  const end = durations.reduce((a,b) => a + b, 0);
  useEffect(() => {
    if (!run) return;
    const start = performance.now();
    const timer = setInterval(() => {
      const now = performance.now() - start;
      setElapsed(now);
      if (now >= end) clearInterval(timer);
    }, 35);
    return () => clearInterval(timer);
  }, [run, end]);
  let offset = 0;
  const parts = blocks.map((b,i) => {
    const time = (elapsed - offset) / durations[i];
    offset += durations[i];
    if (time < 0) return null;
    if (b.kind === "markdown") return <Prose key={i} text={i === 0 && compact ? overview.lead : b.text} fraction={time}/>;
    if (time < 1) return <Placeholder key={b.blockId} title={b.title}/>;
    if (!b.program) return <div key={b.blockId} className="notice"><strong>{b.title}</strong>
      <span>{b.issue || "此交互区无法显示"}，已保留正文。</span>
      {mode === "replay" && <button onClick={standard}>操作同题标准样例<ChevronRight/></button>}</div>;
    return <Card key={b.blockId} title={b.title} program={b.program} grant={item.grant}
      onFrame={i === 1 && overview ? checkRange : undefined}/>;
  });
  return <>
    <div className="question">{item.question}</div>
    <div className="byline"><img alt="" src="/mark.png"/>AI Bot
      {mode !== "standard" && <small>{mode === "replay" ? "DeepSeek · 首轮原始回答" : mode === "held" ? "DeepSeek · 留出题原始回答" : "DeepSeek · 本次生成"}</small>}
    </div>
    <div className="response" key={run}>{parts}
      {mode === "replay" && elapsed >= end && !blocks.some(b => b.kind === "interactive") &&
        <div className="notice"><span>{item.raw ? "首轮回答只给了文字。" : "模型首轮未返回正文。"}</span>
          <button onClick={standard}>操作同题标准样例<ChevronRight/></button></div>}
      {compact && elapsed >= end && blocks[0].kind === "markdown" && <details className="breakdown">
        <summary><ChevronRight/>完整说明与 {overview.steps.length} 档对照表</summary>
        <Prose text={blocks[0].text}/>
      </details>}
    </div>
    {elapsed >= end && item.review && <p className="hint">{item.review}</p>}
    <div className="actions">
      <button disabled={elapsed < end} onClick={() => {setElapsed(0); setRun(n => n + 1);}}>
        <CirclePlay/>{elapsed < end ? "正在回放" : "重新播放"}</button>
      <button onClick={() => setSource(true)}><CodeXml/>查看源码</button>
      {item.usage && <small>输入 {item.usage.input ?? "—"} · 输出 {item.usage.output ?? "—"} tokens</small>}
    </div>
    {source && <Source raw={item.raw} close={() => setSource(false)}/>}
  </>;
}

function Live({config, index}: {config: Config; index: number}) {
  const [question, setQuestion] = useState(config.examples[index].replay.question);
  const ref = config.examples[index].standard.grant?.ref ?? "orders_q3";
  const [attached, setAttached] = useState(!!config.examples[index].standard.grant);
  const attachment = ref === "orders_q3" ? "合成订单" : ref === "offices" ? "时区与日期" : "两版文稿";
  const [pending, setPending] = useState(false);
  const [item, setItem] = useState<Answer>();
  const [error, setError] = useState("");
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  async function send() {
    if (!question.trim() || pending || !config.ready) return;
    const controller = new AbortController();
    current.current = controller;
    setError(""); setPending(true); setItem(undefined);
    try {
      const result = await fetch("/ask", {method: "POST", headers: {"Content-Type":"application/json"},
        body: JSON.stringify({question, useOrders: attached && ref === "orders_q3",
          ref: attached && ref !== "orders_q3" ? ref : undefined}), signal: controller.signal});
      if (!result.ok) throw new Error(result.status === 429 ? "另一个请求尚未结束。" : "未收到完整回答，请检查连接或调整提问。");
      setItem(await result.json());
    } catch (e) {
      setError(controller.signal.aborted ? "已停止。已发送的请求可能产生用量。" :
        e instanceof Error ? e.message : "请求失败");
    } finally { setPending(false); }
  }
  return <>
    <section className="live">
      <h2>试试自己的问题</h2>
      <p>选择场景可以换一道示例题，也可以直接改写。每次只发送当前问题和所选示例数据。</p>
      <div className="composer">
        <textarea aria-label="你的问题" disabled={pending} value={question} maxLength={2000} rows={3}
          placeholder="比如，帮我试算不同人数下的完成时间" onChange={e => setQuestion(e.target.value)}/>
        <div className="between">
          <button aria-pressed={attached} disabled={pending} onClick={() => setAttached(x => !x)}>
            <Database/>附加{attachment}{attached && <Check/>}</button>
          {pending ? <button className="send" onClick={() => current.current?.abort()}><Square/>停止</button> :
            <button className="send" disabled={!config.ready || !question.trim()} onClick={() => void send()}>发送<ArrowUp/></button>}
        </div>
      </div>
      <small>{config.model} · {config.ready ? "发送会消耗 OpenRouter 额度，请勿填写敏感信息。" : "未设置 OPENROUTER_API_KEY，自由提问不可用。"}</small>
      {error && <p role="alert">{error}</p>}
    </section>
    {pending && <Placeholder title="AI Bot 正在生成回答…"/>}
    {item && <Response item={item} mode="live" standard={() => {}}/>}
  </>;
}

function App({config}: {config: Config}) {
  const [mode, setMode] = useState<Mode>("standard");
  const [scenario, setScenario] = useState(0);
  const [test, setTest] = useState(0);
  const held = mode === "held";
  const index = held ? test : scenario;
  const scenes = held ? config.held : config.examples;
  const [dark, setDark] = useState(false);
  const [open, setOpen] = useState(false);
  const main = useRef<HTMLElement>(null);
  useEffect(() => { main.current?.scrollTo(0, 0); }, [mode,index]);
  useEffect(() => { document.documentElement.dataset.skin = dark ? "midnight" : "daylight"; }, [dark]);
  return <div className="layout" onKeyDown={e => { if (e.key === "Escape") setOpen(false); }}>
    {open && <button className="shade" aria-label="收起场景" onClick={() => setOpen(false)}/>}
    <aside className={open ? "open" : ""}>
      <div className="brand"><img alt="" src="/mark.png"/>AI Bot
        <button className="mobile" aria-label="关闭场景" onClick={() => setOpen(false)}><X/></button></div>
      <div className="nav-title">{held ? "数据绑定复测" : "测试场景"}</div>
      <nav aria-label="测试场景">{scenes.map((scene,i) => {
        const Icon = (held ? testIcons : icons)[i];
        return <Fragment key={scene.id}>
          {held && scene.id === "h-work-a" && <div className="nav-title">上轮留出题</div>}
          <button aria-current={index === i ? "page" : undefined}
            onClick={() => {if (held) setTest(i); else setScenario(i); setOpen(false);}}><Icon/>{scene.label}</button>
        </Fragment>;
      })}</nav>
      <footer><button onClick={() => setDark(!dark)}>{dark ? <Sun/> : <Moon/>}{dark ? "浅色模式" : "深色模式"}</button></footer>
    </aside>
    <section className="workspace">
      <header><button aria-label="选择场景" className="mobile" onClick={() => setOpen(true)}><Menu/></button>
        <h1>智能 UI 实验室</h1>
        <div className="modes" role="group" aria-label="体验方式">{(Object.keys(modes) as Mode[]).map(k =>
          <button key={k} aria-pressed={mode === k} onClick={() => setMode(k)}>{modes[k]}</button>)}</div>
      </header>
      <main ref={main}><div className="thread">
        {mode === "live" ? <Live key={index} config={config} index={index}/> :
          <Response key={mode + index} item={mode === "held" ? config.held[index].replay : config.examples[index][mode]} mode={mode} standard={() => setMode("standard")}/>}
      </div></main>
    </section>
  </div>;
}

const root = createRoot(document.getElementById("root")!);
fetch("/samples").then(r => r.json()).then(config => root.render(<App config={config}/>))
  .catch(() => root.render(<p>没有读到样例，请检查本地服务并刷新页面。</p>));
