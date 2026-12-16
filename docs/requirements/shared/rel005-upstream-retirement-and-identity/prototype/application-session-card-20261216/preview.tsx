import { useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { ArrowUp, ArrowUpRight, BriefcaseBusiness, Check, ChevronDown, ChevronRight, Clock3, FileText, Folder, History, Inbox, LoaderCircle, Mic, Minus, Monitor, PanelLeftClose, Plus, Search, Settings2, ShieldCheck, Sparkles, Square, SquareTerminal, X } from "lucide-react";
import { BotAvatar } from "@/components/Avatar";
import { loadLocale } from "@/lib/i18n";
import "@/styles.css";
import "./prototype.css";

await loadLocale("zh");
document.documentElement.dataset.skin = new URLSearchParams(location.search).get("skin") ?? "daylight";

type Session = { id: string; title: string; app: string; engine?: string; project: string; state: "running" | "waiting" | "done" | "accepted"; summary: string; started: string; replyTime?: string; time: string };
const sessions: Session[] = [
  { id: "coding", title: "检查会话接入改动", app: "Coding Agent", engine: "Codex", project: "ai_bot", state: "running", summary: "正在核对原会话回执与任务状态。", started: "10:24", replyTime: "10:25", time: "10:28" },
  { id: "workbuddy", title: "整理发布验收清单", app: "WorkBuddy", project: "发布准备", state: "waiting", summary: "需要确认本次验收范围。", started: "10:18", replyTime: "10:26", time: "10:26" },
  { id: "trae", title: "核对构建配置", app: "TRAE", project: "ai_bot", state: "done", summary: "配置项核对完成，未修改文件。", started: "10:16", replyTime: "10:20", time: "10:20" },
  { id: "employee", title: "汇总评审意见", app: "员工助手", project: "产品评审", state: "accepted", summary: "已提交，等待应用返回执行进度。", started: "10:18", time: "10:18" },
];
const bot = { id: "design-session-bot", name: "CODEX监管员", color: "red" as const };
const stateLabels = { running: "执行中", waiting: "待确认", done: "已完成", accepted: "已受理" };

function AppMark({ id, size = 26 }: { id: string; size?: number }) {
  if (id === "workbuddy" || id === "trae") return <img src={`/app-logos/${id === "workbuddy" ? "workbuddy.png" : "trae-cn.png"}`} width={size} height={size} className="app-logo" alt="" />;
  const Icon = id === "coding" ? SquareTerminal : BriefcaseBusiness;
  return <Icon size={size} aria-hidden="true" className="app-symbol" />;
}

function Status({ state, compact = false }: { state: Session["state"]; compact?: boolean }) {
  return <span className={`session-status ${state} ${compact ? "compact" : ""}`}>
    {state === "running" ? <LoaderCircle size={13} aria-hidden="true" /> : state === "done" ? <Check size={13} aria-hidden="true" /> : <span className="status-dot" />}
    {stateLabels[state]}
  </span>;
}

function Sidebar() {
  const bots = [
    { ...bot, id: "mother", name: "母鸡BOT", color: "red" as const, group: "参谋室", preview: "今天的工作已经安排好了。" },
    { ...bot, id: "checkin", name: "WB打卡鸡", color: "orange" as const, group: "每日打卡", preview: "今日打卡已完成。" },
    { ...bot, group: "开发团队", preview: "正在核对原会话回执与任务状态。" },
  ];
  return <aside className="prototype-sidebar">
    <div className="sidebar-tools"><PanelLeftClose size={18} /><span /><Search size={18} /><Plus size={20} /></div>
    <div className="primary-bot"><BotAvatar bot={{ ...bot, id: "primary", name: "AI Bot", color: "blue" }} size={65} animated={false} motion="none" label="" /><span>AI Bot</span></div>
    <nav aria-label="示例 Bot 列表">{bots.map(item => <div className="sidebar-group" key={item.id}>
      <div className="section-caption">{item.group}</div>
      <div className={`sidebar-bot ${item.id === bot.id ? "active" : ""}`}>
        <BotAvatar bot={item} size={42} animated={false} motion="none" label="" />
        <div><strong>{item.name}</strong><p>{item.preview}</p></div>
        {item.id === bot.id && <span className="sidebar-working" />}
      </div>
    </div>)}</nav>
    <div className="sidebar-bottom"><div><Inbox size={18} />收件箱</div><div><span className="user-avatar">O</span>OnOSaN<Settings2 size={17} /></div></div>
  </aside>;
}

function TaskCard({ session, onOpen, onNotice, small = false }: { session: Session; onOpen: (session: Session) => void; onNotice: (value: string) => void; small?: boolean }) {
  return <article className={`application-task-card ${small ? "small" : ""}`} data-task-card={session.id}>
    <header><AppMark id={session.id} size={30} /><div className="task-identity"><h2>{session.title}</h2><p>{session.app}{session.engine && ` · ${session.engine}`}<span>·</span>{session.project}</p></div><Status state={session.state} /></header>
    <p className="task-summary">{session.summary}</p>
    {!small && <div className="task-updated"><Clock3 size={13} aria-hidden="true" />{session.started} 开始<span>·</span>刚刚更新</div>}
    <footer><button className={small ? "secondary-button" : "primary-button"} onClick={() => onOpen(session)}>{session.state === "done" ? "查看结果" : "查看会话"}<ChevronRight size={14} aria-hidden="true" /></button>
      {!small && session.id === "coding" && <button className="quiet-button" onClick={() => onNotice("设计预览：真实停止需由连接器核对当前任务并确认结果。")}>停止任务</button>}
      {small && <span className="completion-time">{session.time} 完成</span>}
    </footer>
  </article>;
}

function Overview({ onOpen }: { onOpen: (session: Session) => void }) {
  return <aside className="prototype-overview" aria-label="Bot 概览">
    <div className="overview-tools"><ArrowUpRight size={18} /><X size={18} /></div>
    <div className="overview-identity"><BotAvatar bot={bot} size={70} animated={false} motion="none" label="" /><h1>{bot.name}</h1><p>研发协作与任务跟进</p></div>
    <div className="overview-tabs"><span className="selected">概览</span><span>资料库</span><span>电脑</span></div>
    <section className="overview-section"><div className="section-heading"><h2>例行任务</h2><Plus size={16} /></div>
      <div className="overview-group routine-group"><div><Clock3 size={18} /><div><strong>任务进度巡检</strong><p>每 30 分钟</p></div><span className="mock-switch" /></div></div>
    </section>
    <section className="overview-section"><div className="section-heading"><h2>应用会话</h2><span>4</span></div>
      <div className="overview-group session-index">{sessions.map(session => <button key={session.id} data-session-row={session.id} onClick={() => onOpen(session)}>
        <AppMark id={session.id} size={24} /><div className="session-row-text"><strong>{session.title}</strong><p>{session.app}<span>·</span><Status state={session.state} compact /></p></div><ChevronRight size={14} aria-hidden="true" />
      </button>)}</div>
    </section>
    <section className="overview-section"><div className="section-heading"><h2>机器人设置</h2></div><div className="overview-group settings-group"><div><FileText size={17} /><span>角色设定</span><ChevronRight size={14} /></div><div><ShieldCheck size={17} /><span>权限</span><small>每次确认</small><ChevronRight size={14} /></div></div></section>
    <section className="overview-section"><div className="section-heading"><h2>更多</h2></div><div className="overview-group settings-group"><div><History size={17} /><span>执行记录</span><ChevronRight size={14} /></div></div></section>
  </aside>;
}

function SessionDetail({ session, onClose, onNotice }: { session: Session; onClose: () => void; onNotice: (value: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [drafting, setDrafting] = useState(false);
  useEffect(() => {
    const restore = document.activeElement as HTMLElement | null;
    const node = dialog.current!;
    node.showModal();
    return () => { node.close(); restore?.focus(); };
  }, []);
  const content = session.state === "done"
    ? "已核对项目构建配置与脚本入口，未发现需要调整的项目。本次没有修改文件。"
    : session.state === "waiting"
      ? "验收清单已整理到确认范围这一步。请先确认是否包含升级安装与历史数据检查，再继续本次任务。"
      : session.state === "accepted"
        ? "请求已受理。应用尚未返回本次任务的执行进度，当前没有可展示的会话正文。"
        : "我正在对照连接器回执检查会话状态，重点核对受理、执行中和完成的判定。完成只读核对后会整理需要你确认的项目。";
  return <dialog ref={dialog} className="session-detail-dialog" aria-labelledby="session-detail-title" onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="session-detail-content">
      <header className="detail-header"><div><AppMark id={session.id} size={28} /><div><h2 id="session-detail-title">{session.title}</h2><p>{session.app}{session.engine && ` · ${session.engine}`}<span>·</span>{session.project}</p></div></div><button className="icon-button" aria-label="关闭会话详情" onClick={onClose} autoFocus><X size={20} /></button></header>
      <div className="detail-body"><section className="conversation-preview"><div className="conversation-heading"><h3>{session.state === "accepted" ? "本次请求" : "会话内容"}</h3><span>只读预览</span></div>
        <div className="conversation-date">2026 年 12 月 16 日</div>
        <div className="external-message user"><div className="message-byline">{session.state === "accepted" ? "AI Bot 已提交" : "AI Bot 发送"}<span>{session.started}</span></div><p>{session.id === "coding" ? "检查最近的会话接入改动。先核对状态来源，列出需要我确认的项目。" : session.title + "，完成后告诉我结果。"}</p></div>
        {session.state === "accepted" ? <div className="empty-session"><Clock3 size={24} /><strong>应用已受理</strong><p>{content}</p></div> : <><div className="external-message assistant"><div className="message-byline"><AppMark id={session.id} size={18} />{session.engine ?? session.app}<span>{session.replyTime}</span></div><p>{content}</p></div>
        <div className={`native-progress ${session.state}`}><Status state={session.state} /><div><strong>{session.summary}</strong><p>{session.state === "running" ? "本次任务仍在进行，后续状态将继续更新。" : session.state === "waiting" ? "需要在原应用中处理确认；这里不代替原授权。" : "本次执行已结束，可以在同一会话继续。"}</p></div></div></>}
        {drafting && <div className="followup-draft"><textarea autoFocus aria-label="继续对话内容" placeholder="在此输入后续任务…" /><span>设计预览，不会发送到外部应用</span></div>}
      </section>
      <aside className="execution-summary"><h3>本次任务</h3><Status state={session.state} /><dl><dt>目标应用</dt><dd>{session.app}</dd>{session.engine && <><dt>执行引擎</dt><dd>{session.engine}</dd></>}<dt>项目</dt><dd><Folder size={14} />{session.project}</dd><dt>{session.state === "accepted" ? "提交时间" : "开始时间"}</dt><dd>今天 {session.started}</dd><dt>最近更新</dt><dd>今天 {session.time}</dd></dl><div className="summary-divider" /><p className="execution-note">{session.state === "accepted" ? "已受理尚不表示开始执行。" : session.state === "waiting" ? "完成原应用的确认后，任务才能继续。" : session.state === "running" ? "执行中，尚未返回最终结果。" : "本次结果已返回；会话仍可继续使用。"}</p></aside></div>
      <footer className="detail-footer"><button className="quiet-button" onClick={() => onNotice("设计预览：此入口将定位到本次派发对应的执行记录。") }><History size={15} />查看执行记录</button><div>{session.id === "coding" && <button className="secondary-button" onClick={() => onNotice("设计预览：真实停止需由连接器核对当前任务并确认结果。")}>停止任务</button>}<button className="primary-button" disabled={session.state !== "done"} title={session.state === "done" ? "继续当前会话" : "本次任务结束后可继续"} onClick={() => setDrafting(true)}>继续对话<ArrowUpRight size={14} /></button></div></footer>
    </div>
  </dialog>;
}

function Prototype() {
  const [selected, setSelected] = useState<Session | null>(null);
  const [notice, setNotice] = useState("");
  useEffect(() => { if (notice) { const timer = window.setTimeout(() => setNotice(""), 4500); return () => window.clearTimeout(timer); } }, [notice]);
  const decorative = (node: ReactNode) => <span aria-hidden="true">{node}</span>;
  return <div className="session-plan" data-design-ready>
    <header className="prototype-titlebar"><img src="/app-icon.svg" alt="" width={17} /><span>AI Bot</span><div className="design-sample">设计预览 · 示例数据</div><div className="window-actions">{decorative(<Minus size={14} />)}{decorative(<Square size={12} />)}{decorative(<X size={15} />)}</div></header>
    <div className="prototype-layout"><Sidebar /><main className="prototype-chat"><header className="chat-topbar"><div className="chat-bot-chip"><BotAvatar bot={bot} size={29} animated={false} motion="none" label="" />{bot.name}</div><div className="chat-utility"><span><Sparkles size={16} />deepseek-flash<ChevronDown size={14} /></span><Monitor size={19} /></div></header>
      <div className="prototype-thread"><div className="thread-date">今天 10:20</div><div className="bot-bubble">构建配置已经核对完成，结果在这里。</div>
        <TaskCard session={sessions[2]} onOpen={setSelected} onNotice={setNotice} small />
        <div className="user-bubble">继续检查最近的会话接入改动，列出需要我确认的地方。</div><div className="bubble-time">10:24</div>
        <div className="bot-bubble">已交给 Coding Agent。我会在这里同步本次任务的状态。</div>
        <TaskCard session={sessions[0]} onOpen={setSelected} onNotice={setNotice} />
      </div>
      <div className="prototype-composer"><Plus size={21} /><span>给 {bot.name} 发消息</span><Mic size={19} /><span className="send-mark"><ArrowUp size={18} /></span></div>
    </main><Overview onOpen={setSelected} /></div>
    {selected && <SessionDetail key={selected.id} session={selected} onClose={() => setSelected(null)} onNotice={setNotice} />}
    {notice && <div className="prototype-notice" role="status">{notice}</div>}
  </div>;
}

createRoot(document.getElementById("root")!).render(<Prototype />);
