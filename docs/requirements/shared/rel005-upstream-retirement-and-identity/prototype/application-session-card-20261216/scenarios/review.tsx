import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { CursorAvatar } from "@/components/CursorAvatar";
import { MASCOT_BODIES } from "../../../../../../../shared/mascot-bodies";
import { CodexMark } from "@/components/ProviderIcons";
import { ArrowLeft, ArrowUpRight, AudioLines, BriefcaseBusiness, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, CircleDashed, CircleHelp, CirclePause, CircleStop, Clock3, FileCode2, FileText, Folder, GitPullRequest, History, Layers3, ListFilter, LoaderCircle, LockKeyhole, MessageCircle, Mic, Monitor, Moon, PanelRight, Plus, RefreshCw, Search, ShieldCheck, Smartphone, Sun, X } from "lucide-react";
import workbuddy from "../../../../../../../public/app-logos/workbuddy.png";
import trae from "../../../../../../../public/app-logos/trae-cn.png";
import { apps, groups, scene, scenes, type App, type Scene, type View } from "./cases";

const menu = Object.keys(apps) as App[];
const params = new URLSearchParams(location.search);
const codes = (ids: string, id: string) => ids.split(" ").includes(id);
const bot = { name: "CODEX监管员", color: "red" as const };
function Portrait({size=26}: {size?: number}) {
  return <CursorAvatar title={null} silhouette={MASCOT_BODIES.circle} size={size} gradient={["#ffaaaa","#f06462","#d9444c"]} resting pointerGaze={0} lookAround={0} autoBlink={false} />;
}
function Mark({app,size=30}: {app:App;size?:number}) {
  if (app === "C") return <CodexMark size={size} className="codex"/>;
  if (app === "E") return <BriefcaseBusiness size={size-2}/>;
  return <img width={size} height={size} alt="" className="mark" src={app === "W" ? workbuddy : trae}/>;
}
function Status({text}: {text:string}) {
  const [tone,Icon] = text === "已完成" ? ["green",CircleCheck] as const
    : /执行中|发送中|创建中|核实中|读取中|停止中/.test(text) ? ["blue",LoaderCircle] as const
    : /待你确认|待审批|待补充|需重新|待选择|待选项目/.test(text) ? ["amber",CirclePause] as const
    : /失败|不可用|无法访问|权限不足|未发送/.test(text) ? ["red",CircleAlert] as const
    : /未知|待核实|未核实/.test(text) ? ["amber",CircleHelp] as const
    : /已停止|已取消|已拒绝/.test(text) ? ["muted",CircleStop] as const
    : /等待|排队|待登记|受理/.test(text) ? ["muted",Clock3] as const : ["muted",CircleDashed] as const;
  return <span className={"status "+tone}><Icon size={14}/>{text}</span>;
}
function model(s: Scene, app: App) {
  const {id,status}=s;
  const is=(ids:string) => codes(ids,id);
  const a=apps[app];
  const report=is("E02 E07 E08"), focus=is("E03 E04 E05 E09"), temp=is("C10 E10");
  const title = params.has("long")?"修复搜索弹窗关闭后键盘焦点丢失的问题，补充鼠标与键盘两种关闭方式的回归测试并检查侧栏折叠状态":id === "J01" ? "跨区域发布窗口评审与客户端版本追踪 · Desktop App / Release / 2026-12-16 / 仅核对 لا تعدّل · 最终版"
    : report ? "整理本周发布清单" : focus ? apps.C.task : temp ? "临时检查构建脚本" : a.task;
  const project = id==="B03" ? "待选项目" : id === "J01" ? "desktop-client-international/release/2026-12-16/验收材料/跨区域发布" : report ? apps.W.project : a.project;
  const task = is("I02 C02 C01 C03 C04 H09") ? "帮我在 "+a.name+" 新建一个会话。"
    : id==="F05" ? "沿用上次的范围，补一段给评审人的结论。"
    : id==="A08" ? "再检查一下是否还有遗漏，继续刚才的会话。"
    : id==="D06" ? "只核对这次改动，不修改其他文件。"
    : report ? "整理本周发布清单，生成一份表格。" : focus ? apps.C.request : temp ? "临时检查构建入口，不保存会话。" : a.request;
  const summary=s.summary.replace("$app",a.name).replace("$project",project).replace("$progress",a.progress).replace("$result",a.result);
  const receiptOnly = temp || is("C03 C04 C06 C07 C08 C09 D07 D08 E10 G05 G07 G09 H05 H07 H09 I05");
  const hasSession = is("D07 D08 G05 G07 G09 H05 F05") || !receiptOnly && !id.startsWith("B") && !is("A07 C01 C05 H06");
  const canStop = is("A01 A08 D01 D02 D09 F06 G01 G08 J01 J02 J04 J05 J07 J08");
  const canContinue = is("C02 E01 E02 E03 E04 E05 E06 E07 E08 E09 F01 G03 G06 H08 I02 I04 I06 I07 I08 J03");
  return {s,app,id,a,title,project,task,summary,status,is,report,focus,temp,hasSession,canStop,canContinue,receiptOnly};
}
type Item=ReturnType<typeof model>;
type Navigate=(id:string,app?:App)=>void;
type Actions={open:(view:View)=>void; go:Navigate; mock:(message:string)=>void; choose:(project:string,view:View)=>void; select:(picked:Item)=>void; confirm:(value:string)=>void; draft:string};
type Piece={m:Item;act:Actions};

function Identity({m,small=false}:{m:Item;small?:boolean}) {
  return <div className="identity"><Mark app={m.app} size={small?24:32}/><div className="names">
    <strong title={m.title} dir="auto">{m.title}</strong>
    <p title={m.project}>{m.a.name}{m.a.engine && " · "+m.a.engine} · {m.temp?"临时执行":m.project}</p></div></div>;
}
function Results({m,act}:Piece) {
  if(!m.report&&!m.focus) return null;
  const {is}=m;
  return <div className="outputs">
    {(m.report||is("E05"))&&<button className="asset" onClick={()=>act.open("file")}><FileText size={17}/><b>{m.report?"本周发布清单.csv":"键盘回归报告.csv"}</b><span>{is("E07")?"已失效":m.report?"2.4 KB":"1.6 KB"}</span><ChevronRight size={14}/></button>}
    {is("E03 E05 E09")&&<button className="asset" onClick={()=>act.open("changes")}><FileCode2 size={17}/><b>2 个文件有改动</b><span className="green">+12</span><span className="red">−3</span><ChevronRight size={14}/></button>}
    {is("E04 E05")&&<button className="asset" onClick={()=>act.mock("合并请求 #128 · 设计预览中不访问外部地址")}><GitPullRequest size={17}/><b>#128　修复搜索弹窗焦点</b><span>待评审</span><ArrowUpRight size={15}/></button>}
  </div>;
}
function Controls({m,act}:Piece){
  const {id,app,is}=m;
  function next(target:string){act.go(target,scene(target).apps.includes(app)?app:undefined)}
  if(is("A07 B03 B04")){
    const choices=id==="B03"?[m.a.project,"website"]:id==="B04"?["新建会话","继续上次会话"]:[m.title,m.title];
    return <div className="choices">{choices.map((label,i)=><button key={i} onClick={()=>act.choose(id==="B03"?label:id==="A07"&&i?"website":m.project,id==="A07"||id==="B04"&&!!i?"draft":"chat")}>
      {id==="B03"?<Folder size={17}/>:id==="B04"&&!i?<Plus size={17}/>:<MessageCircle size={17}/>}<span>{label}<small>{id==="B03"?"D:/Projects/"+label:id==="B04"&&!i?m.project:(i&&id==="A07"?"website":m.project)+" · "+(i?"昨天 16:35":"今天 10:12")}</small></span><ChevronRight size={16}/></button>)}</div>;
  }
  if(is("B06 D06 F02"))return <><div className="request"><ShieldCheck size={17}/><p>{id==="B06"?m.task:id==="F02"?act.draft||"请沿用上次的范围，再补一段给评审人的结论。":"只核对这次改动，不修改其他文件。"}</p></div>
    <div className="buttons"><button className="link" onClick={()=>next("B08")}>取消本轮</button><span className="spacer"/><button className="soft" onClick={()=>next("B07")}>拒绝</button><button className="solid" onClick={()=>next("C05")}>确认发送</button></div></>;
  if(is("B01 B02 B05 B07 B08 C01 C05 C08"))return <div className="buttons">
    {is("B01 B05")&&<button className="solid" onClick={()=>act.mock(id==="B01"?"在「应用」中连接 "+m.a.name:"请在 Bot 权限设置中核对访问范围")}>{id==="B01"?"连接应用":"查看权限"}<ChevronRight size={14}/></button>}
    {id==="B02"&&<button className="soft" onClick={()=>act.mock("示例检测结束，应用服务仍不可用")}><RefreshCw size={14}/>重新检测</button>}
    {id==="C08"&&<button className="solid" onClick={()=>next("B06")}>重新确认</button>}
    {is("C01 C05")&&<button className="soft" disabled><LoaderCircle size={14}/>{m.status}</button>}
    {is("B07 B08")&&<span className="hint">未发送到原应用</span>}
    </div>;
  const refresh=is("C03 C04 C06 C07 C09 G04 G05 G07 H02 H09");
  return <div className="buttons"><button className={m.status==="已完成"?"outline":"solid"} onClick={()=>act.open(m.receiptOnly?"record":"detail")}>
      {m.receiptOnly?"查看本次执行":m.status==="已完成"?"查看结果":is("H06")?"查看原因":"查看会话"}<ChevronRight size={14}/></button>
    {refresh&&<button className="link" onClick={()=>id==="H02"?next("H04"):act.mock("原应用暂无新回执，保留当前状态。")}><RefreshCw size={14}/>核实状态</button>}
    {m.canContinue&&<button className="link" onClick={()=>act.open("draft")}>{is("C02 I02")?"发送消息":"继续对话"}</button>}
    {m.canStop&&<button className="link" onClick={()=>act.open("stop")}>{app==="E"?"停止会话":"停止任务"}</button>}
    {is("G02 H04")&&<button className="link" disabled>等待回执</button>}
  </div>;
}
function TaskCard({m,act}:Piece){
  const time=m.is("F08")?"10:25 完成":m.is("H02 H03 H05")?"上次确认 · 10:24":m.status==="已完成"?"10:28 完成":"今天 10:28";
  return <article className="task" data-card={m.id}>
    <header><Identity m={m}/><Status text={m.status}/></header>
    <p className="body-copy">{m.summary}</p>
    {m.is("H02 H04")&&<div className="last"><Clock3 size={14}/>10:24 的状态为「执行中」</div>}
    {m.is("D04 D05 J06")&&<div className="last"><LockKeyhole size={14}/>此处仅显示进度</div>}
    <Results m={m} act={act}/>
    <footer><Controls m={m} act={act}/>{!m.is("A07 B03 B04 B06 F02 D06")&&<small>{time}</small>}</footer>
  </article>;
}


function recent(m:Item) {
  const examples:Record<App,string>={C:"D01",W:"D05",T:"E01",E:"D09"};
  const others=menu.filter(key=>key!==m.app).map(key=>model(scene(examples[key]),key));
  return m.hasSession ? [m,...others] : others;
}
function SessionRow({m,select,sub}:{m:Item;select:()=>void;sub?:string}) {
  return <button className="session-row" onClick={select} data-row={m.app}>
    <Mark app={m.app} size={25}/><span className="names"><strong dir="auto" title={m.title}>{m.title}</strong><span>{m.a.name} · {sub||<Status text={m.status}/>}</span></span><ChevronRight size={15}/>
  </button>;
}
function Recent({m,act,back}:{back?:()=>void}&Piece) {
  const {id}=m;
  return <aside className="recent">
    <div className="profile"><div className="profile-icons">{back?<button className="icon" aria-label="返回聊天" onClick={back}><ArrowLeft size={18}/></button>:<ArrowUpRight size={17}/>}<span className="spacer"/><button className="icon" aria-label="收起概览" onClick={()=>act.open("chat")}><X size={18}/></button></div>
      <Portrait size={61}/><b>{bot.name}</b><p>研发协作与任务跟进</p>
      <div className="seg"><b>概览</b><span>资料库</span><span>电脑</span></div>
    </div>
    <div className="caption">例行任务<Plus size={16}/></div>
    <div className="group"><div className="session-row routine"><Clock3 size={18}/><span className="names"><strong>任务进度巡检</strong><span>每 30 分钟</span></span><i/></div></div>
    <div className="caption">应用会话{!m.is("A02 A03 A04")&&<button onClick={()=>act.open("list")}>查看全部<ChevronRight size={12}/></button>}</div>
    <div className="group" data-index>
      {id==="A02"?<div className="empty"><MessageCircle size={20}/>暂无应用会话</div>:id==="A03"?<div className="skeleton" aria-label="读取会话中">{[1,2,3].map(k=><div key={k}><i/><span/></div>)}</div>:id==="A04"?<div className="empty"><CircleAlert size={18}/>{m.summary}<button className="soft" onClick={()=>act.go("A03",m.app)}><RefreshCw size={14}/>重新读取</button></div>:
        <>{id==="A05"&&<div className="strip"><CircleAlert size={14}/>{m.summary}</div>}
        {recent(m).map((r,i)=><SessionRow key={r.app} m={id==="A05"&&!i?model(scene("H03"),r.app):r} sub={id==="A05"&&!i?"离线 · 10:24 保存":undefined} select={()=>id==="A05"&&!i?act.go("H03",r.app):act.select(r)}/>)}</>}
    </div>
    <div className="caption">机器人设置</div><div className="group"><div className="session-row"><FileText size={16}/><span className="spacer">角色设定</span><ChevronRight size={14}/></div>
    <div className="session-row"><ShieldCheck size={16}/><span className="spacer">权限</span><small>每次确认</small><ChevronRight size={14}/></div></div>
  </aside>;
}
function SessionList({m,act}:Piece) {
  const [query,setQuery]=useState(m.id==="I09"?"海外预算":"");
  const [filter,setFilter]=useState("");
  const more=[
    ["检查表格复制","核对表格复制到文档后的格式。","表头和两列正文都能完整复制。"],
    ["整理用户访谈","请归纳用户访谈中的共性问题。","整理了 3 条高频反馈。"],
    ["配置本地调试","确认本地调试入口能正常启动。","已确认调试环境可用。"],
    ["准备下周例会","整理下周例会议程。","议程已按负责人分为 4 项。"],
  ];
  const all=[...recent(model(scene("D01"),m.app)),...menu.map((k,i)=>({...model(scene("E01"),k),title:more[i][0],task:more[i][1],summary:more[i][2]}))];
  const shown=all.filter(r=>(!filter||r.app===filter)&&(r.title+r.a.name+r.project).toLowerCase().includes(query.toLowerCase().trim()));
  return <div className="catalog"><label className="find"><Search size={16}/><input aria-label="搜索应用会话" placeholder="搜索会话名称、应用或项目" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    <div className="filters">{["",...menu].map(k=><button key={k} aria-pressed={k===filter} onClick={()=>setFilter(k)}>{k?apps[k as App].name:"全部"}</button>)}</div>
    {shown.length?<div className="group">{shown.map((r,i)=><SessionRow key={i} m={r} select={()=>act.select(r)}/>)}</div>:<div className="empty"><Search size={23}/><strong>没有匹配的会话</strong><p>换个关键词，或清除当前筛选。</p><button className="soft" onClick={()=>{setQuery("");setFilter("")}}>清除筛选</button></div>}
  </div>;
}


function RecordBody({m}: {m:Item}){
  const {is,id,status,hasSession}=m;
  const steps = [
    ["10:22",is("C03 C04 H09")?"收到建会话请求":id==="F05"?"收到下一轮任务":"收到任务",m.task],
    ...(!is("H06 H07 C03 C04 C07 C08 C09 C10 H09")?[[ "10:23",m.temp?"开始临时执行":hasSession?"已关联原会话":"已向应用提交请求",m.a.name+" · "+m.project]]:[]),
    ...(id==="F05"?[["10:24","当前轮仍在执行","正在验证搜索弹窗的键盘操作。"]]:is("G05 G09")?[["10:25","发出停止请求","正在等待原应用确认。"]]:is("H02 H04")?[["10:24","上次确认","执行中"]]:is("I08 E10")?[["10:24","开始执行","已核实本次任务的运行状态。"]]:[]),
    ["10:28",status,m.summary],
  ];
  return <div className="record"><div className="subhead">本次执行<span>今天</span></div>{steps.map(([when,label,text])=><div className="step" key={label}><time>{when}</time><i/><div><b>{label}</b><p>{text}</p></div></div>)}
    {id==="C06"&&m.app==="E"&&<div className="receipt"><span>受理编号</span><code>TR-20261216-0021</code></div>}
    {is("C03 C04 C06 C07 C09 D07 D08 G05 G07 G09 H05 H09 F05")&&<div className="callout"><CircleHelp size={16}/>{is("C06 C07 F05")?"有新的执行回执后，这里会更新。":is("C03 C04 H09")?"请先核对原应用中的会话，避免重复创建。":"请先核对原应用中的记录，无需重新派发。"}</div>}</div>;
}
function ThreadDetail({m,act}:Piece) {
  const {id,is,a}=m;
  const [earlier,setEarlier]=useState(false);
  if(id==="I01")return <div className="empty tall"><LoaderCircle size={23}/>正在读取会话…</div>;
  if(is("I02 C02 I03 H06"))return <div className="empty tall">{id==="H06"?<LockKeyhole size={24}/>:id==="I03"?<CircleAlert size={24}/>:<MessageCircle size={24}/>}<strong>{id==="I03"?"暂时无法读取正文":id==="H06"?"当前连接无权查看":"这个会话还没有消息"}</strong><p>{m.summary}</p>{id==="I03"&&<button className="soft" onClick={()=>act.go("I01",m.app)}>重新读取</button>}</div>;
  const old = is("H03 F07");
  const externalPrompt = is("D04 D05 J06");
  const lastKnown = old || is("G02 G03 G04 H01 H02 H04 D10 F04 F06 D03");
  const noAnswer = is("D02 D09 E06 D06 F02 F03");
  const reply = externalPrompt
    ? (id==="D05"?"这次只处理当前项目，还是也要包含关联项目？":"需要读取当前项目目录，是否允许？")
    : lastKnown ? a.progress : is("F08 H08 G06") ? a.result : id==="A08"&&m.app==="C"?"正在检查点击遮罩和关闭按钮时，焦点是否也能回到搜索按钮。":m.summary;
  return <div className="history">
    <div className="subhead">会话内容<span>{old?"已保存的历史 · 10:24":"只读预览"}</span></div>
    {id==="I04"&&(earlier?<p className="older">09:52　AI Bot 发送　先确定本次检查的范围。<br/>09:56　{a.name}　已确认，只处理当前项目。</p>:<button className="older" onClick={()=>setEarlier(true)}>查看更早的消息</button>)}
    {id==="A08"&&<>
     <div className="line"><b>AI Bot 发送</b><time>10:22</time></div>
     <p className="sent">{a.request}</p>
     <div className="line"><Mark app={m.app} size={19}/><b>{a.engine||a.name}</b><time>10:25</time></div>
     <p className="answer">{m.app==="C"?"已修复。按 Esc 关闭弹窗后，焦点会回到搜索按钮。新增的键盘测试已通过。":a.result}</p>
     <div className="round">第 2 轮</div>
  </>}
    {id==="F08"&&<div className="callout"><History size={15}/>正在查看第 1 轮 · 第 2 轮仍在运行</div>}
    <div className="line"><b>{is("D06 F02 F03")?"尚未发送":"AI Bot 发送"}</b><time>{id==="A08"?"10:26":"10:22"}</time></div><p className="sent">{id==="F02"?act.draft||"请沿用上次的范围，再补一段给评审人的结论。":m.task}</p>
    {noAnswer?<div className="empty">{is("D02 D09")?<><LoaderCircle size={18}/>等待第一条回复</>:<><CircleDashed size={18}/>{m.summary}</>}</div>:
      <><div className="line"><Mark app={m.app} size={19}/><b>{a.engine||a.name}</b><time>{id==="A08"||m.status==="已完成"&&id!=="F08"?"10:28":id==="F08"?"10:25":"10:24"}</time></div>
      <p className="answer">{reply}</p></>}
    {is("F06")&&<><div className="line"><b>AI Bot 补充</b><time>10:26</time></div><p className="sent">请把键盘操作和鼠标操作分开验证。</p></>}
    <Results m={m} act={act}/>
    {(externalPrompt||lastKnown||is("F08 H08 G06"))&&<div className="callout"><CircleAlert size={16}/>{is("D04 D05 J06")?"请在 "+a.name+" 的原窗口处理，完成后可回来查看进度。":m.summary}</div>}

  </div>;
}
function Asset({m,act,view}:Piece&{view:View}){
  if(view==="changes")return <div className="diff">
    <p><FileCode2 size={16}/>src/components/SearchDialog.tsx <b className="green">+3</b><b className="red">−2</b></p>
    <pre>  const close = () =&gt; &#123;{"\n"}<del>−   setOpen(false);{"\n"}−   input.current?.blur();</del><ins>+   const button = trigger.current;{"\n"}+   setOpen(false);{"\n"}+   button?.focus();</ins>  &#125;;</pre>
    <p><FileCode2 size={16}/>src/components/SearchDialog.test.tsx <b className="green">+9</b><b className="red">−1</b></p>
    <pre><del>− expect(dialog).not.toBeVisible();</del><ins>+ expect(trigger).toHaveFocus();</ins>  …</pre></div>;
  if(m.id==="E07") return <div className="empty tall"><CircleAlert size={26}/><strong>这份文件已失效</strong><p>请在原应用中核对文件是否仍然存在。</p><button className="soft" onClick={()=>act.open("detail")}>返回会话</button></div>;
  const rows=m.report?[["搜索框","恢复键盘焦点","已核对"],["升级安装","检查旧版本升级","待复核"],["聊天记录","确认原有消息可读","已核对"],["应用连接","验证授权状态","待复核"]]:[["Tab","聚焦搜索按钮","通过"],["Enter","打开搜索弹窗","通过"],["Esc","关闭并返回焦点","通过"]];
  return <div className="table-preview"><div className="subhead"><span>预览前 {rows.length} 行</span><span>100%</span></div><table><thead><tr><th>{m.report?"模块":"按键"}</th><th>检查内容</th><th>结果</th></tr></thead><tbody>{rows.map(([name,desc,state])=><tr key={name}><td>{name}</td><td>{desc}</td><td>{state}</td></tr>)}</tbody></table></div>;
}


function Detail({m,act,view,close,notice}:{view:View;close:()=>void;notice:string}&Piece){
  const {id,is,app,a}=m;
  const [draft,setDraft]=useState(is("F03 F04 F01")?"沿用上次的范围，补一段给评审人的结论。":"");
  const node=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const previous = document.activeElement as HTMLElement;
    const modal = node.current!;
    const start = modal.querySelector<HTMLElement>("[data-start]") || modal;
    start.focus({preventScroll:true});
    return ()=>{if(previous?.isConnected)previous.focus({preventScroll:true})};
  },[view]);
  const stopping=view==="stop", follow=view==="draft", record=view==="record";
  const standalone=stopping||follow||view==="file"||view==="changes"||view==="list";
  const heading = stopping?(app==="E"?"停止这个会话？":"停止本次任务？"):follow?(is("I02 C02")?"发送首条消息":"继续对话"):view==="list"?"应用会话":view==="changes"?"本次代码改动":view==="file"?(m.report?"本周发布清单.csv":"键盘回归报告.csv"):record?"本次执行":"会话详情";
  const openLabel="在 "+(a.engine||a.name)+" 中打开";
  const stopLabel=app==="E"?"停止会话":"停止任务";
  const validRecord = is("C03 C04 C06 C07 C09 D07 D08 F05 G04 G05 G07 G09 H02 H05 H09");
  return <div className="scrim" onClick={e=>{if(e.target===e.currentTarget)close()}}><div className={"modal "+view} ref={node} role="dialog" tabIndex={-1} aria-label={heading} aria-modal="true" onKeyDown={e=>{
    if(e.key==="Tab"){
      const nodes=Array.from(node.current!.querySelectorAll<HTMLElement>("button:not(:disabled),input,textarea")).filter(el=>!!el.offsetWidth);
      const first=nodes[0],last=nodes.at(-1)!;
      if(e.shiftKey&&(document.activeElement===first||document.activeElement===node.current)){e.preventDefault();last.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
    }
    if(e.key==="Escape"){e.stopPropagation();close()}
  }}>
    <header>{standalone?<h3>{heading}</h3>:<Identity m={m}/>}
  {view==="detail"&&(id==="I06"||app==="C"&&is("A08 F08"))&&!params.has("hidden")&&<div className="handoff">
    <button type="button" className="outline jump-link" aria-label={openLabel} title={openLabel} onClick={()=>act.mock("设计预览 · 仅模拟定位原会话")}><span>{openLabel}</span><ArrowUpRight size={16}/></button>
  </div>}
  <button className="icon" aria-label="关闭" onClick={close}><X size={19}/></button></header>
    {view==="list"?<SessionList m={m} act={act}/>:view==="file"||view==="changes"?<Asset m={m} act={act} view={view}/>:stopping?<div className="body"><Identity m={m}/><p>{app==="E"?"这会中断「"+m.title+"」会话中正在进行的工作，包括从员工助手桌面发起的任务。":"只停止 "+(a.engine||a.name)+" 当前执行的这一轮。已生成的文件和已保存的改动会保留。"}</p></div>:
    follow?<div className="body"><Identity m={m}/><textarea aria-label="后续任务" data-start rows={4} value={draft} onChange={e=>setDraft(e.target.value)} placeholder="输入想交给这个会话的任务…" />
      <p className="hint">{is("F03 F04")?m.summary:"内容会交给上方会话，发送前请核对目标。"}</p></div>:
    <div className="split"><section>{record?<RecordBody m={m}/>:<ThreadDetail m={m} act={act}/>}</section>
      <aside><h4>{record?"执行信息":"本次任务"}</h4><Status text={m.status}/><dl><dt>应用</dt><dd>{a.name}</dd>
      {a.engine&&<><dt>执行引擎</dt><dd>{a.engine}</dd></>}<dt>项目</dt><dd dir="auto">{m.project}</dd>
      <dt>{m.hasSession?"会话":"记录范围"}</dt><dd>{m.temp?"临时执行":is("F08")?"第 1 轮，共 2 轮":m.hasSession?"已关联原会话":"仅本次请求"}</dd>
      {id==="A08"&&<><dt>当前轮次</dt><dd>第 2 轮</dd></>}<dt>最近更新</dt><dd>{is("H02 H03 H05 F07")?"上次确认 10:24":id==="F08"?"今天 10:25":"今天 10:28"}</dd></dl></aside></div>}
    {notice&&<p role="status" className="tip">{notice}</p>}
    {stopping?<footer><span className="spacer"/><button className="soft" data-start onClick={close}>取消</button><button className="danger" onClick={()=>act.go(app==="E"?"G09":"G02",app)}>{stopLabel}</button></footer>:
    follow?<footer><button className="link" onClick={close}>取消</button><span className="spacer"/>{id==="F03"?<button className="soft" onClick={()=>act.mock("项目已改变，请在原应用核实后再继续。")}>核对目标</button>:<button className="solid" disabled={!draft.trim()||id==="F04"} onClick={()=>act.confirm(draft)}>下一步<ChevronRight size={14}/></button>}</footer>:
    !standalone&&<footer>{!record&&id!=="H06"&&<button className="link" onClick={()=>act.open("record")}><History size={15}/>执行记录</button>}<span className="spacer"/>
      {record&&validRecord&&<button className="outline" onClick={()=>id==="H02"?act.go("H04",app):act.mock("原应用暂无新回执，保留当前状态。")}><RefreshCw size={15}/>核实状态</button>}
      {m.canStop&&!record&&<button className="outline" onClick={()=>act.open("stop")}>{stopLabel}</button>}
      {m.canContinue&&!record&&id!=="I03"?<button className="solid" onClick={()=>act.open("draft")}>{is("I02")?"发送消息":"继续对话"}</button>:<button className="soft" onClick={close}>关闭</button>}</footer>}
  </div></div>;

}

function Desk({m,go,draft,onConfirm}:{m:Item;go:Navigate;draft:string;onConfirm:(value:string,app:App,project:string)=>void}){
  const base=m.s.view;
  const [view,setView]=useState<View>(base);
  const [panel,setPanel]=useState(true);
  const [returnPage,setReturnPage]=useState<View>(base==="overview"?"overview":"chat");
  const [picked,setPicked]=useState<Item|null>(null);
  const [notice,setNotice]=useState("");
  const root=useRef<HTMLDivElement>(null);
  const target=picked||m;
  const modal=view!=="chat"&&view!=="overview";
  const general=m.is("A02 A03 A04 A05 A06 I09");
  const dual=m.is("A08 F08");
  const latest=m.id==="F08"?model(scene("A08"),m.app):m;
  const first=model(scene("F08"),m.app);
  useEffect(()=>{
    if(m.id==="J07")root.current?.querySelector<HTMLElement>(".buttons button")?.focus({preventScroll:true});
  },[m.id]);
  function open(v:View){
    setNotice("");
    if(v==="overview"||v==="chat"){setPicked(null);setPanel(v==="overview")}
    if(!modal)setReturnPage(view);
    setView(v);
  }
  function close(){
    setPicked(null);setNotice("");
    setView(returnPage==="overview"&&panel?"overview":"chat");
  }
  const act:Actions={open,go,mock:setNotice,choose:(project,where)=>{if(where==="draft"){setPicked({...model(scene("F01"),m.app),project});open("draft")}else{onConfirm("",m.app,project)}},select(r){setPicked(r);open(r.receiptOnly?"record":"detail")},confirm:value=>onConfirm(value,target.app,target.project),draft};
  const input = general?"最近有哪些应用会话？":m.is("F02 F03 F04 F05")?(draft||"沿用上次的范围，补一段给评审人的结论。"):m.task;
  return <div ref={root} className="desk" data-scene={m.id} data-app={m.app} data-view={view}>
    <div className={"layout"+(view==="overview"?" overview":"")+(panel?"":" collapsed")}>
      <main className="chat">
        <div className="bar"><button className="bot" onClick={()=>open("overview")}><Portrait/>{bot.name}</button><div className="bar-tools">
          <div className="model"><b>P</b>deepseek-flash<ChevronDown size={13}/></div><div className="pc"><Monitor size={16}/></div>
          {!panel&&<button className="icon" aria-label="展开概览" onClick={()=>open("overview")}><PanelRight size={17}/></button>}
        </div></div>
        <div className="flow">
          <div className="thread"><div className="today">今天 10:22</div>
            {dual&&<TaskCard m={{...first,summary:m.a.result}} act={{...act,open:()=>act.select(first)}}/>}
            <div className="bubble user">{dual?latest.task:input}</div>
            {general?<div className="bubble bot-text">{m.id==="A02"?"还没有关联的应用会话。发起任务后，可以在概览里查看。":"我会在概览里列出这个 Bot 关联的应用会话。"}</div>:
              <>{m.is("A01 J05 J07 J02")&&<div className="bubble bot-text">已交给 {m.a.engine||m.a.name}，有进展我会在这里更新。</div>}
                <TaskCard m={latest} act={act}/>
                {m.is("A01 J05 J07")&&<><div className="today">10:28</div><div className="bubble bot-text">{m.app==="C"?"目前已复现问题。接下来会检查鼠标点击和键盘关闭这两条路径。":m.app==="T"?"我会把需要你确认的改动单独列出来。":m.app==="W"?"清单会分成已完成和待复核两部分。":"我会把负责人和待办放在一起，方便你分派。"}</div></>}
              </>}
          </div>
        </div>
        {notice&&!modal&&<p role="status" className="tip">{notice}</p>}
        <div className="compose"><span><Plus size={18}/></span><span className="spacer">给 {bot.name} 发消息</span><span><Mic size={15}/></span><span><AudioLines size={16}/></span></div>
      </main>
      {panel&&<Recent m={latest} act={act} back={view==="overview"?()=>open("chat"):undefined}/>}
    </div>
    {modal&&<Detail key={target.id+"-"+view} m={target} act={act} view={view} close={close} notice={notice}/>}
  </div>;
}
function readLocation(){
  const [key,code]=location.hash.slice(1).split("-");
  const s=scene(key)||scenes[0];
  const app=(code?.length===1&&s.apps.includes(code)?code:s.apps[0]) as App;
  return model(s,app);
}
function Review(){
  const [current,setM]=useState(readLocation);
  const [project,setProject]=useState("");
  const m=project&&current.is("B06 F02 C05")?{...current,project}:current;
  const [query,setQuery]=useState("");
  const [app,setApp]=useState("");
  const [draft,setDraft]=useState("");
  const [night,setNight]=useState<boolean|null>(null);
  const [narrow,setNarrow]=useState<boolean|null>(null);
  const dark=night??m.is("J05 J06");
  const phone=narrow??m.is("J02 J03 J04 J08");
  const [reset,setReset]=useState(0);
  useEffect(()=>{
    const sync=()=>{setM(readLocation());setNight(null);setNarrow(null)};
    window.addEventListener("hashchange",sync);
    return ()=>window.removeEventListener("hashchange",sync);
  },[]);
  useEffect(()=>{document.querySelector(".library [aria-current=page]")?.scrollIntoView({block:"nearest"})},[m.id,app,query]);
  const go:Navigate=(id,code)=>{
    const s=scene(id);
    if(id!=="F02")setDraft("");
    if(!codes("B06 F02 C05",id))setProject("");
    const desired=code||app;
    const next=desired&&s.apps.includes(desired)?desired:s.apps[0];
    if((app&&next!==app)||query){setApp("");setQuery("")}
    location.hash=id+"-"+next;
    setReset(x=>x+1);
  };
  const stage=<div className={"screen"+(dark?" dark":"")+(phone?" phone":"")}><Desk m={m} key={m.id+m.app+reset} go={go} draft={draft} onConfirm={(value,origin,project)=>{setDraft(value);setProject(project);go(value?"F02":"B06",origin)}}/></div>;
  if(params.has("single"))return <div className="single">{stage}</div>;
  const filtered=scenes.filter(s=>(!app||s.apps.includes(app))&&(s.id+s.name+s.status+groups[s.id[0]]).toLowerCase().includes(query.toLowerCase().trim()));
  const index=filtered.indexOf(m.s);
  function move(by:number){const target=filtered[index+by];if(target){location.hash=target.id+"-"+(app||target.apps[0])}}
  function navigate(s:Scene){location.hash=s.id+"-"+(app||s.apps[0]);setReset(r=>r+1)}
  return <div className="review">
    <nav className="library">
      <div className="libtop"><h2><Layers3 size={20}/>应用会话<span>{filtered.length} / {scenes.length}</span></h2>
        <label className="find"><Search size={15}/><input placeholder="查找编号、状态、场景" aria-label="搜索场景" value={query} onChange={e=>setQuery(e.target.value)}/>{query&&<button onClick={()=>setQuery("")} aria-label="清除"><X size={15}/></button>}</label>
        <label className="filter"><ListFilter size={15}/><select aria-label="按应用筛选" value={app} onChange={e=>{const val=e.target.value;setApp(val);setQuery("");if(val){const first=m.s.apps.includes(val)?m.s:scenes[0];location.hash=first.id+"-"+val}}}><option value="">全部应用</option>{menu.map(k=><option key={k} value={k}>{apps[k].name} · {scenes.filter(s=>s.apps.includes(k)).length}</option>)}</select></label>
      </div>
      <div className="libscroll">{Object.entries(groups).map(([id,name])=>{
        const list=filtered.filter(s=>s.id[0]===id);
        return list.length?<section key={id}><h4>{name}<span>{list.length}</span></h4>
          {list.map(s=><button key={s.id} aria-current={s===m.s?"page":undefined} onClick={()=>navigate(s)}><small>{s.id}</small>{s.name}</button>)}</section>:null;
      })}{!filtered.length&&<div className="empty">没有匹配的场景<button className="soft" onClick={()=>{setQuery("");setApp("")}}>重置筛选</button></div>}</div>
    </nav>
    <section className="workspace">
      <div className="review-top">
        <div className="page-nav"><button className="icon" disabled={index<=0} aria-label="上一场景" onClick={()=>move(-1)}><ChevronLeft size={17}/></button>
          <button className="icon" disabled={index>=filtered.length-1} aria-label="下一场景" onClick={()=>move(1)}><ChevronRight size={17}/></button></div>
        <h1><span>{m.id}</span> {m.s.name}</h1>
        <select className="mobile-nav" aria-label="切换场景" value={m.id} onChange={e=>navigate(scene(e.target.value))}>{scenes.map(s=><option key={s.id} value={s.id}>{s.id}　{s.name}</option>)}</select>
        <div className="spacer"/>
        <button className="icon" title="重置画面" aria-label="重置画面" onClick={()=>{setDraft("");setReset(x=>x+1);setNight(null);setNarrow(null)}}><RefreshCw size={16}/></button>
        <button className="icon" aria-pressed={phone} title="切换窄窗" aria-label="切换窄窗" onClick={()=>setNarrow(!phone)}><Smartphone size={17}/></button>
        <button className="icon" aria-pressed={dark} title="切换深浅色" aria-label="切换深浅色" onClick={()=>setNight(!dark)}>{dark?<Sun size={17}/>:<Moon size={17}/>}</button>
      </div>
      <div className="scope"><div className="switch-app">{Array.from(m.s.apps).map(k=><button key={k} aria-pressed={k===m.app} onClick={()=>go(m.id,k as App)}><Mark app={k as App} size={16}/>{apps[k as App].name}</button>)}</div><span className="spacer"/><span>交互样稿 · 模拟数据</span></div>
      <div className="preview">{stage}</div>
      <p className="review-note"><b>{groups[m.id[0]]}</b><span>{m.s.note}</span></p>
    </section>
  </div>;
}

function Board(){
  const example=["A01","C06","D04","B06","E05","B03","C09","H02"];
  const noop=()=>{};
  const act:Actions={go:noop,open:noop,select:noop,choose:noop,confirm:noop,mock:noop,draft:""};
  return <div className="board screen">
    <header><div><p>AI Bot　/　应用会话</p><h1>从派发到结果，任务卡如何变化</h1></div><span>场景选览　·　8 / {scenes.length}</span></header>
    <div className="matrix">{example.map(id=>{const s=scene(id);return <section key={id}><h4><span>{id}</span>{s.name}</h4><TaskCard m={model(s,s.apps[0] as App)} act={act}/></section>})}</div>
  </div>;
}
createRoot(document.getElementById("root")!).render(params.has("board")?<Board/>:<Review/>);
