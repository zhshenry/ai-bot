import {createRoot} from 'react-dom/client'
import {useState as state, useEffect, useRef} from 'react'
import {OnoAvatar} from '@/components/OnoAvatar'
import {Search, Plus, Crown, ListChecks, ArrowLeft, Inbox, ChevronRight, ChevronLeft, ChevronDown, Check, X, CalendarDays, CalendarClock, Zap, History, CircleCheck, CircleAlert, CircleHelp, LoaderCircle, ShieldCheck, Shield, MessageSquare, ArrowUp, ArrowUpRight, RotateCcw, PanelLeft, Sun, Moon, Play, Pause, Ellipsis, Trash2, Pencil, UsersRound, Terminal, RefreshCw, Bell, CirclePause, Maximize2, Minimize2, Info} from 'lucide-react'
import '@/components/answer-card.css'
import '../theme.css'
import './style.css'

const teams=['通用','每日打卡','开发团队','测试团队']
const bots=[
 ['大总管','blue',0,'今天的任务已经安排好了。','#4277ed'],
 ['Grok探针鸡','coral',0,'接口响应正常。','#de5451'],
 ['飞书遥控鸡','pink',0,'群消息摘要已整理好。','#de5084'],
 ['QQ遥控鸡','cyan',0,'已同步今天的群聊。','#039cc4'],
 ['母鸡BOT','coral',0,'本周的开发进度已汇总。','#df4f50','bear'],
 ['打卡鸡','orange',1,'明天的打卡提醒改到几点？','#de780e'],
 ['仓库看守鸡','purple',2,'有 3 个文件等待你确认。','#7955ce'],
 ['CODEX监管员','blue',2,'本周用量报告已生成。','#4277ed'],
 ['三端探针鸡','teal',3,'Windows 端连接超时。','#009482'],
 ['CODEAI测试员','yellow',3,'回归测试已完成。','#b38400']
]
const allBots=bots.map((_,i)=>i)
const tabs=[['待我处理',Inbox],['自动化',Zap],['日历',CalendarDays],['执行记录',History]]
const today=20
const date=n=>new Date(2026,11,n)
const dayName=n=>'日一二三四五六'[date(n).getDay()]
const dayText=n=>(date(n).getMonth()+1)+'月'+date(n).getDate()+'日'
const stamp=n=>date(n).getFullYear()+'/'+String(date(n).getMonth()+1).padStart(2,'0')+'/'+String(date(n).getDate()).padStart(2,'0')
const names=i=>bots[i][0]
const initial=[
 [6,'freefall 更新值守','每天','18:00','检查 freefall 仓库的版本变化，更新本地记录并整理变更摘要。'],
 [5,'工作日打卡提醒','工作日','08:30','在工作日上午提醒我打卡，遇到节假日顺延。'],
 [8,'三端可用性巡检','每天','15:30','检查 Windows、macOS 和网页端的服务状态，汇总异常和响应时间。'],
 [7,'每周用量报告','每周日','17:00','汇总本周各机器人消耗的 Token，并与上周对比。'],
 [2,'飞书群消息摘要','每天','16:15','整理开发群中值得关注的消息，标记需要我跟进的事项。'],
 [9,'版本回归测试','工作日','14:00','执行核心交互回归测试，按平台汇总结果。'],
 [5,'WorkBuddy 自动打卡','每天','10:30','打开 WorkBuddy，完成每日打卡并记录结果。'],
 [1,'Grok 接口监测','工作日','11:30','查看接口响应时间和可用性，异常时通知我。'],
 [3,'群消息转发','收到事件','','收到指定群消息后发送一份摘要。']
].map(([bot,name,cycle,time,desc],id)=>({bot,name,cycle,time,desc,id,enabled:id!==8}))
const requests=[
 {id:0,title:'允许提交 3 个文件吗？',desc:'ai_bot · dev 分支 · 仅本地提交',label:'查看请求',type:'等待授权',time:'2 分钟前',icon:ShieldCheck},
 {id:1,title:'明天的打卡提醒改到几点？',desc:'仅调整明天的提醒，其他日期保持不变',label:'回答',type:'等待回答',time:'5 分钟前',icon:MessageSquare},
 {id:2,title:'Windows 端连接超时，要重试吗？',desc:'其余两端运行正常，仅需重新检查 Windows 端',label:'处理异常',type:'运行异常',time:'2 小时前',icon:CircleAlert}
]
const reports=[
 {id:3,title:'本周用量报告已生成',desc:'本周使用 128 万 Token，比上周减少 16%。',time:'1 小时前'},
 {id:4,title:'开发群消息摘要已整理',desc:'共整理 36 条消息，提取了 3 项进展。',time:'2 小时前'}
]
const previous=[
 {id:5,title:'查看自动化回归结果',outcome:'已读',time:'周五 14:23'},
 {id:0,title:'允许更新本地版本记录吗？',outcome:'已允许',time:'周五 18:01'},
 {id:1,title:'周五的提醒仍在 08:30 吗？',outcome:'已回答 · 是',time:'周四 16:20'}
]
const firstRuns=[
 [0,20,'18:00','等待授权','—'],[2,20,'15:30','失败','32 秒'],[3,20,'17:00','成功','1 分 12 秒'],[4,20,'16:15','成功','18 秒'],[6,20,'10:30','成功','8 秒'],
 [0,19,'18:00','成功','24 秒'],[2,19,'15:30','成功','45 秒'],[4,19,'16:15','成功','17 秒'],[6,19,'10:30','成功','9 秒'],
 [0,18,'18:00','成功','22 秒'],[5,18,'14:00','成功','3 分 15 秒'],[1,18,'08:30','成功','6 秒']
].map(([id,day,time,status,took],i)=>({id,day,time,status,took,key:'r'+i})).sort((a,b)=>b.day-a.day||b.time.localeCompare(a.time))
const colors={成功:'green',已启用:'green',运行中:'blue',失败:'red',运行异常:'red',等待授权:'amber',等待回答:'blue',已暂停:'gray',已取消:'gray',已拒绝:'gray'}
function Status({value}) {
 const Icon=({成功:CircleCheck,失败:CircleAlert,运行异常:CircleAlert,等待回答:CircleHelp,等待授权:ShieldCheck,运行中:LoaderCircle,已暂停:CirclePause,已取消:CirclePause,已拒绝:Shield})[value]||CircleCheck
 return <span className={'status '+colors[value]}><Icon size={15} className={value==='运行中'?'spin':''}/>{value}</span>
}
function Avatar({id,size=30}){
 const b=bots[id]
 return <OnoAvatar bodyId={'ono-'+(b[5]||'ring')} size={size} color={b[1]} animated={false} trackPointer={false} kind="bot"/>
}
const Person=({id,size=22})=><span className="person"><Avatar id={id} size={size}/><span className="cut">{names(id)}</span></span>
function IconBtn({icon:Icon,title,click,cls='',size=18}){
 return <button className={'icon '+cls} title={title} aria-label={title} onClick={click}><Icon size={size}/></button>
}
function Menu({children,trigger,align='',label,cls=''}){
 const [show,set]=state(false), ref=useRef()
 useEffect(()=>{if(!show)return
 const hide=e=>{if(!ref.current.contains(e.target))set(false)}
 const key=e=>{if(e.key==='Escape'){e.stopPropagation();set(false)}}
 document.addEventListener('pointerdown',hide)
 document.addEventListener('keydown',key,true)
 return ()=>{document.removeEventListener('pointerdown',hide);document.removeEventListener('keydown',key,true)}
 },[show])
 return <div className={'menu '+align} ref={ref}><button className={cls||'control'} aria-label={label} title={label} aria-expanded={show} onClick={()=>set(!show)}>{trigger}</button>
 {show&&<div className="popover" onClick={e=>{if(e.target.closest('button'))set(false)}}>{children}</div>}</div>
}
const option=(name,value,picked,choose,icon=null)=><button className="opt" key={value} onClick={()=>choose(value)}>{icon}{name}{value===picked&&<Check className="push blue" size={16}/>}</button>
function BotMenu({ids,bot,choose}){
 const [q,set]=state('')
 const found=ids.filter(i=>names(i).toLowerCase().includes(q.trim().toLowerCase()))
 const groups=[1,2,3,0].map(t=>({t,ids:ids.filter(i=>bots[i][2]===t)})).filter(g=>g.ids.length)
 return <><label className="field"><Search size={16}/><input autoFocus type="search" placeholder="搜索机器人" value={q} onChange={e=>set(e.target.value)}/></label>
 <div className="choices">{!q&&option('所有机器人',-1,bot,choose,<UsersRound size={17}/>)}
 {groups.map(g=>g.ids.some(i=>found.includes(i))&&<div key={g.t}>{groups.length>1&&<div className="teamLabel">{teams[g.t]}</div>}{g.ids.filter(i=>found.includes(i)).map(i=>option(names(i),i,bot,choose,<Avatar id={i} size={23}/>))}</div>)}
 {!found.length&&<p className="empty">没有匹配的机器人</p>}</div></>
}
function Filter({team,setTeam,bot,setBot}){
 const ids=allBots.filter(i=>team===-1||bots[i][2]===team)
 return <div className="filters"><Menu label="筛选团队" trigger={<>{teams[team]||'所有团队'}<ChevronDown size={15}/></>}>
 {[-1,1,2,3,0].map(t=>option(teams[t]||'所有团队',t,team,v=>{setTeam(v);setBot(-1)}))}</Menu>
 <Menu label="筛选机器人" align="wide" trigger={<>{bot>=0&&<Avatar id={bot} size={19}/>}<span className="cut">{bots[bot]?.[0]||'所有机器人'}</span><ChevronDown size={15}/></>}>
 <BotMenu ids={ids} bot={bot} choose={setBot}/></Menu></div>
}
function Rail({preview,chat,go,count,unread,quick,home,theme,setTheme,reset,close}){
 const [search,set]=state(false),[term,filter]=state('')
 return <nav><div className="railhead"><IconBtn title="搜索机器人" icon={Search} click={()=>{set(!search);filter('')}}/><IconBtn icon={PanelLeft} title="收起侧栏" click={close}/></div>
 {search?<label className="field"><Search size={16}/><input autoFocus value={term} placeholder="搜索机器人" onChange={e=>filter(e.target.value)}/><IconBtn title="关闭搜索" icon={X} click={()=>{set(false);filter('')}}/></label>:
 <button className="boss" onClick={()=>go(0)}><span><Avatar id={0} size={53}/><i><Crown size={12} fill="currentColor"/></i></span>大总管</button>}
 <div className="roster">{teams.map((t,j)=>{
 const members=allBots.filter(i=>(i||search)&&bots[i][2]===j&&names(i).toLowerCase().includes(term.toLowerCase()))
 return members.length?<div key={t}>{j>0&&<div className="railteam">{t}</div>}{members.map(i=><button className={'botrow '+(chat===i?'active':'')} key={i} onClick={()=>go(i)}><Avatar id={i} size={36}/><span><strong>{names(i)}</strong><small className="cut">{preview(i)}</small></span></button>)}</div>:null
 })}</div>
 <div className={'tasklink '+(chat<0?'active':'')}><button onClick={home}><ListChecks size={20}/>任务</button>
 {count>0?<button className="badge" title="快速处理待办" aria-label="快速处理待办" onClick={quick}>{count}</button>:unread?<span className="dot"/>:null}</div>
 <footer><span className="user">O</span>OnOSaN<span className="push"/><IconBtn title="还原演示" icon={RotateCcw} click={reset} size={16}/><IconBtn icon={theme==='daylight'?Moon:Sun} title="切换外观" click={setTheme} size={17}/></footer></nav>
}

const empty=text=><div className="empty"><CircleCheck size={30}/>{text}</div>
function Todo({items,news,history,open,current,read,small=false}){
 const [expanded,toggle]=state(false)
 const row=(r,info)=><button key={r.id} className={'notice '+(current===r.id?'selected':'')} onClick={()=>open(info?'report':'request',r.id)}>
  <Avatar id={r.bot} size={small?32:38}/>
  <div className="noticeText"><div className="byline"><b>{names(r.bot)}</b><span className="cut">{r.name}</span><time>{r.time}</time></div>
  <strong>{r.title}</strong><div className="sub">{r.desc}</div></div>
  {info?<span className="reportLink">查看{r.id===3?'报告':'摘要'}<ArrowUpRight size={15}/></span>:<span className={'outline '+(r.id===2?'warn':'')}><r.icon size={16}/>{r.label}</span>}
 </button>
 return <div className={'todo '+(small?'compact':'')}>
 {items.length?<><div className="sectionTitle">需要你处理 <span>{items.length}</span></div>{items.map(r=>row(r,false))}</>:empty('暂无需要你处理的事项')}
 {news.length>0&&<><div className="sectionTitle"><Bell size={16}/>任务通知 <span>{news.length}</span><button className="textLink push" onClick={read}>全部已读</button></div>{news.map(r=>row(r,true))}</>}
 {history.length>0&&<><button className="fold" aria-expanded={expanded} onClick={()=>toggle(!expanded)}><CircleCheck size={17}/> 已处理 <span>{history.length}</span><ChevronDown className={'push '+(expanded?'reverse':'')} size={16}/></button>
 {expanded&&history.map((r,i)=><button className="historyRow" key={i} onClick={()=>open(r.title===reports.find(v=>v.id===r.id)?.title?'report':'past',r.id,r)}>
 <Avatar id={r.bot} size={24}/><span className="cut">{r.title}</span><span className="push cut">{r.outcome}</span><time>{r.time}</time></button>)}</>}
 </div>
}
const when=t=>t.cycle+' '+(t.time||t.event||'群消息')
function Automation({tasks,pending,open,current,flip,edit,run,remove}){
 return <div className="table automations"><div className="tr th"><span>任务名称</span><span>执行机器人</span><span>触发条件</span><span>当前状态</span><span>启用</span></div>
 {tasks.map(t=>{
 const req=pending.find(p=>p.id===t.id)
 return <div key={t.id} className={'tr '+(current===t.id?'selected':'')}>
 <button className="trmain" onClick={()=>open('task',t.id)}><span className="taskname"><span className="square">{t.cycle==='收到事件'?<Zap size={18}/>:<CalendarClock size={18}/>}</span><span className="cut">{t.name}</span></span>
 <Person id={t.bot}/><span className="sub">{when(t)}</span><Status value={req?.type||(!t.enabled?'已暂停':t.running?'运行中':'已启用')}/></button>
 <button role="switch" aria-label={'启用'+t.name} aria-checked={t.enabled} className="switch" onClick={()=>flip(t)}/>
 <Menu trigger={<Ellipsis size={18}/>} label={t.name+'的更多操作'} cls="icon">
 {option('编辑',1,0,()=>edit(t),<Pencil size={15}/>)}{!req&&!t.running&&option('立即运行',2,0,()=>run(t),<Play size={15}/>)}{option('删除',3,0,()=>remove(t),<Trash2 size={15}/>)}</Menu>
 </div>})}
 {!tasks.length&&empty('没有符合筛选条件的自动化')}
 </div>
}
function Runs({rows,open,current,filter,setFilter}){
 const relevant=rows.filter(r=>filter==='全部状态'||r.status===filter)
 return <div className="table runs"><div className="tr th"><span>任务名称</span><span>执行机器人</span><span>开始时间</span><span>耗时</span>
 <Menu label="筛选执行状态" cls="statusFilter" trigger={<>{filter}<ChevronDown size={14}/></>}>
 {['全部状态','成功','失败','运行中','等待授权','已取消','已拒绝'].map(s=>option(s,s,filter,setFilter))}</Menu></div>
 {relevant.map(r=><button key={r.key} className={'tr '+(current===r.key?'selected':'')} onClick={()=>open('run',r.id,r)}>
 <span className="taskname cut">{r.name}</span><Person id={r.bot}/><span>{r.day===20?'今天':r.day===19?'昨天':dayText(r.day)}　{r.time}</span><span className="sub">{r.took}</span><Status value={r.status}/><ChevronRight size={16}/></button>)}
 {!relevant.length&&empty('没有符合筛选条件的执行记录')}</div>
}
function Calendar({tasks,items,open,day,change,single,mode,override,chosen}){
 const start=day-(date(day).getDay()+6)%7
 const days=single?[day]:Array.from({length:7},(_,i)=>start+i)
 const slotsHours=tasks.filter(t=>t.enabled&&t.time).map(t=>Number(t.time.slice(0,2)))
 const first=Math.min(8,...slotsHours),last=Math.max(21,...slotsHours)
 const hours=Array.from({length:last-first+1},(_,i)=>i+first)
 const eligible=(t,n)=>t.enabled&&t.time&&(t.cycle==='每天'||t.cycle==='工作日'&&![0,6].includes(date(n).getDay())||t.cycle==='每周'+dayName(n))
 const step=single?1:7
 return <div className={'calendar '+(single?'single':'')}><div className="period">
 <IconBtn title="上一期" icon={ChevronLeft} click={()=>change(day-step)}/><IconBtn title="下一期" icon={ChevronRight} click={()=>change(day+step)}/>
 <b>{single?stamp(day):stamp(start)+' – '+stamp(start+6)}</b><button className="control today" onClick={()=>change(20)}>今天</button>
 <div className="segment push">{['日','周'].map((s,i)=><button key={s} aria-pressed={single===(i===0)} onClick={()=>mode(!i)}>{s}</button>)}</div></div>
 <div className="calScroll"><div className="calGrid" style={{'--n':days.length}}>
 <div className="calHead"><span>GMT+8</span>{days.map(n=><button key={n} onClick={()=>{change(n);mode(true)}} className={n===20?'now':''}>周{dayName(n)}<b>{date(n).getDate()}</b></button>)}</div>
 <div className="calBody"><div>{hours.map(h=><div className="hour" key={h}>{h}时</div>)}</div>
 {days.map(n=>{
 const scheduled=tasks.filter(t=>eligible(t,n)).map(t=>({...t,time:t.id===1&&n===21&&override?override:t.time})).sort((a,b)=>a.time.localeCompare(b.time))
 const at=t=>Number(t.time.slice(0,2))*60+Number(t.time.slice(3))
 let group=[]
 for(const t of scheduled){
 if(group.length&&at(t)-at(group.at(-1))>=45)group=[]
 t.lane=group.length;group.push(t)
 for(const slot of group)slot.columns=group.length
 }
 return <div key={n} className={'day '+(n===today?'currentDay':'')}>{hours.map(h=><div className="cell" key={h}/>)}
 {scheduled.map(t=>{
 const req=n===20&&items.find(v=>v.id===t.id)
 const pos=at(t)/60-first
 return <button key={t.id} className={'event '+(chosen?.id===t.id&&chosen?.n===n?'focus':'')} title={t.name+' · '+names(t.bot)+' · '+t.time}
 style={{'--tint':bots[t.bot][4],top:'calc(var(--hour) * '+pos+' + 2px)',left:`calc(${t.lane*100/t.columns}% + 3px)`,width:`calc(${100/t.columns}% - 6px)`}} onClick={()=>open('event',t.id,{n,time:t.time})}>
 <span className="eventName"><b className="cut">{t.name}</b>{req&&<CircleAlert size={13} className="amber"/>}</span><span><Avatar id={t.bot} size={16}/><span className="cut">{names(t.bot)}</span><time>{t.time}</time></span>
 </button>})}
 {n===20&&<div className="nowline" style={{top:"calc(var(--hour)*"+(18.47-first)+")"}}/>}</div>
 })}</div></div></div></div>
}
function Approval({done}){
 const [details,more]=state(false)
 return <div className="ask approval"><div className="askTop"><Shield size={18}/>等待授权<span className="push"/><Person id={6} size={20}/></div>
 <div className="tool"><span className="square"><Terminal size={22}/></span><div><b>终端 · 执行命令</b><small>ai_bot · dev 分支</small></div></div>
 <div className="purpose">允许提交 3 个文件吗？<small>仅提交到本地，不推送到远端。</small></div>
 <button className="disclose" aria-expanded={details} onClick={()=>more(!details)}>查看详情<ChevronDown size={14} className={details?'reverse':''}/></button>
 {details&&<div className="fileList">CHANGELOG.md<br/>release/version.json<br/>docs/updates.md<code>git commit -m "更新 freefall 版本记录"</code></div>}
 <div className="decision"><button className="minor" onClick={()=>done('已取消')}>取消本轮</button><button onClick={()=>done('已拒绝')}>拒绝</button><button className="allow" onClick={()=>done('已允许')}>允许一次</button></div>
 </div>
}
const times=['08:30','09:00','09:30']
function Question({draft,set,done}){
 const choose=time=>set({...draft,time:draft.time===time?'':time})
 useEffect(()=>{const on=e=>{if(!e.isComposing&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.target.matches('input,textarea')&&times[e.key-1])choose(times[e.key-1])}
 document.addEventListener('keydown',on);return()=>document.removeEventListener('keydown',on)})
 return <div className="ask" data-answer-card="question" data-answer-fit="" style={{'--bot-button':'#af6100','--bot-button-ink':'white'}}>
 <Person id={5} size={18}/><h3>明天的打卡提醒改到几点？</h3><div data-answer-body="">
 <div className="answer-choices" role="radiogroup" aria-label="提醒时间">{times.map((t,i)=><button role="radio" key={t} aria-checked={draft.time===t} className="answer-choice" onClick={()=>choose(t)}><span className="answer-letter" data-selected={draft.time===t?'':undefined}>{'ABC'[i]}</span>{t}<kbd className="push">{i+1}</kbd></button>)}</div>
 <textarea className="answer-text-input answer-textarea" placeholder="添加笔记" aria-label="添加笔记" rows={1} value={draft.note} onChange={e=>set({...draft,note:e.target.value})}/></div>
 <div data-answer-footer="" className="decision"><button onClick={()=>done('已跳过')}>跳过</button><button className="dark" disabled={!draft.time&&!draft.note.trim()} onClick={()=>done('已回答 · '+[draft.time,draft.note.trim()].filter(Boolean).join('，'))}>完成</button></div></div>
}

const dataLine=(k,v)=><div className="fact"><span>{k}</span><span>{v}</span></div>
function Report({id}){
 return id===3?<div className="summary"><h3>本周用量报告</h3><div className="sub">12 月 14 日 – 12 月 20 日</div><strong>128 万 <small>Token</small></strong><span className="green">比上周减少 16%</span>
 <div className="distribution"><span/><span/><span/></div>
 {dataLine('输入','46 万')}{dataLine('缓存读取','64 万')}{dataLine('输出','18 万')}</div>:
 <div className="summary"><h3>开发群消息摘要</h3><div className="sub">今天 16:15 · 共 36 条消息</div><p>• 自动化日历已接入团队筛选。</p><p>• 例行任务的测试报告已归档。</p><p>• 明天上午 10 点一起评审任务中心。</p></div>
}
function Editor({task,save,cancel}){
 const [form,set]=state(task)
 const field=k=>({value:form[k],onChange:e=>set({...form,[k]:e.target.value})})
 const event=form.cycle==='收到事件'
 return <form className="editor" onSubmit={e=>{e.preventDefault();if(form.name.trim()&&form.desc.trim())save({...form,name:form.name.trim(),time:event?'':form.time})}}>
 <label>任务名称<input autoFocus required maxLength={60} placeholder="例如，每天整理开发进度" {...field('name')}/></label>
 <label>执行机器人<select value={form.bot} onChange={e=>set({...form,bot:Number(e.target.value)})}>{allBots.map(i=><option key={i} value={i}>{teams[bots[i][2]]} · {names(i)}</option>)}</select></label>
 <div className="formrow"><label>触发条件<select {...field('cycle')}>{['每天','工作日',...'一二三四五六日'.split('').map(n=>'每周'+n),'收到事件'].map(s=><option key={s}>{s}</option>)}</select></label>
 {!event&&<label>执行时间<input required type="time" {...field('time')}/></label>}</div>
 {event&&<label>事件名称<input required placeholder="如，收到群消息" {...field('event')}/></label>}
 <label>任务内容<textarea required rows={5} placeholder="告诉机器人需要做什么…" {...field('desc')}/></label>
 <div className="sub"><Info size={14}/> 本地演示，保存后不会触发真实任务。</div>
 <div className="end"><button className="control" type="button" onClick={cancel}>取消</button><button disabled={!form.name.trim()||!form.desc.trim()} className="primary">{task.id===undefined?'创建任务':'保存修改'}</button></div>
 </form>
}
function Chat({preview,bot,open,items,chatDraft,change,messages,send}){
 const intro=bot===4?'仓库看守鸡已经整理好 freefall 的更新记录。'+(items.some(i=>i.id===0)?'请确认是否提交。':'提交请求已处理。')+(items.some(i=>i.id===1)?'打卡鸡还想确认明天的提醒时间。':''):preview(bot)
 return <div className="conversation"><div className="chatbody"><time>今天 18:02</time><div className="mine">{bot===4?'帮我汇总一下今天的开发进度。':'今天的任务怎么样了？'}</div>
 <div className="their"><Avatar id={bot} size={34}/><div><b>{names(bot)}</b><p>{intro}</p>{items.filter(i=>i.bot===bot||bot===4&&i.id===0).map(r=><button key={r.id} className="chatcard" onClick={()=>open('request',r.id)}><Person id={r.bot}/><strong>{r.title}</strong><span className="blue">{r.label} <ChevronRight size={14}/></span></button>)}</div></div>
 {messages.map((m,i)=><div className="mine" key={i}>{m}</div>)}</div>
 <form className="composer" onSubmit={e=>{e.preventDefault();send()}}><textarea placeholder="发消息" value={chatDraft} onChange={e=>change(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();send()}}}/>
 <div><span>DeepSeek V4 Flash</span><button className="send push" disabled={!chatDraft.trim()} aria-label="模拟发送"><ArrowUp size={19}/></button></div></form></div>
}
function App(){
 const hash=location.hash.slice(1)
 const [tab,select]=state(({auto:1,calendar:2,history:3})[hash]||0)
 const [chat,setChat]=state(hash==='chat'?4:-1)
 const [panel,panelTo]=state(hash==='approval'?{kind:'request',id:0}:hash==='question'?{kind:'request',id:1}:null)
 const [theme,skin]=state('daylight'),[wide,widen]=state(false),[rail,show]=state(false),[hidden,hide]=state(false)
 const [tasks,update]=state(initial),[items,pending]=state(requests),[news,notify]=state(reports),[history,archive]=state(previous)
 const [runs,record]=state(firstRuns),[filter,filterBy]=state('全部状态'),[team,setTeam]=state(-1),[bot,setBot]=state(-1)
 const [day,change]=state(20),[single,mode]=state(window.innerWidth<560),[draft,set]=state({time:'',note:''}),[override,adjust]=state('')
 const [search,find]=state(false),[q,query]=state(''),[tip,tell]=state(''),[messages,send]=state({}),[drafts,write]=state({4:'先帮我把周报里的重点列出来。'})
 const timer=useRef(), last=useRef(4), next=useRef(initial.length), runId=useRef(0)
 const toast=text=>{tell(text);clearTimeout(timer.current);timer.current=setTimeout(()=>tell(''),2200)}
 const close=()=>{panelTo(null);widen(false)}
 const open=(kind,id,data,back)=>{panelTo({kind,id,data,back});show(false)}
 const back=()=>panel?.back?panelTo(panel.back):close()
 const go=(i)=>{setChat(i);if(i>=0)last.current=i;close();show(false)}
 const to=(v)=>{go(-1);select(v);find(false);query('');filterBy('全部状态')}
 const clearFilters=()=>{setTeam(-1);setBot(-1);query('');filterBy('全部状态')}
 const addTask=()=>open('edit',undefined,{bot:bot>=0?bot:team>=0?allBots.find(i=>bots[i][2]===team):6,name:'',desc:'',cycle:'每天',event:'',time:'09:00',enabled:true})
 const preview=i=>history.find(h=>h.time==='刚刚'&&h.bot===i&&h.outcome!=='已读')?.outcome||bots[i][3]
 const task=id=>tasks.find(t=>t.id===id)
 const join=r=>({...task(r.id),...r})
 const match=t=>(team<0||bots[t.bot][2]===team)&&(bot<0||t.bot===bot)&&(!q||[t.name,t.title,t.desc,names(t.bot),t.outcome,t.status].join(' ').toLowerCase().includes(q.toLowerCase().trim()))
 const save=t=>{
 if(t.id===undefined)update(old=>[...old,{...t,id:next.current++}])
 else update(old=>old.map(r=>r.id===t.id?t:r))
 clearFilters();to(1);toast(t.id===undefined?'已创建演示任务':'已保存修改')
 }
 const flip=t=>{update(old=>old.map(x=>x.id===t.id?{...x,enabled:!x.enabled}:x));toast(t.enabled?'已暂停后续执行':'已启用自动化')}
 const run=(t,retry=false)=>{
 if(t.running)return
 const key='new'+ ++runId.current
 const row={id:t.id,bot:t.bot,name:t.name,day:20,time:'18:28',took:'—',key,status:'运行中'}
 record(old=>[row,...old])
 update(old=>old.map(x=>x.id===t.id?{...x,running:true}:x))
 toast(retry?'正在重新检查 Windows 端':'已开始模拟执行')
 setTimeout(()=>{
 record(old=>old.map(r=>r.key===key?{...r,status:'成功',took:'3 秒'}:r))
 update(old=>old.map(x=>x.id===t.id?{...x,running:false}:x))
 toast(t.name+' · 执行成功')
 },3000)
 return row
 }
 const done=(r,result)=>{
 pending(old=>old.filter(x=>x.id!==r.id))
 archive(old=>[{...r,time:'刚刚',outcome:result},...old])
 if(r.id===0)record(old=>old.map(x=>x.key==='r0'?{...x,status:result==='已允许'?'成功':result,took:'28 分钟'}:x))
 if(r.id===1&&result.startsWith('已回答')&&draft.time)adjust(draft.time)
 if(r.id===2&&result==='已重试')run(task(2),true)
 else toast(result)
 close()
 }
 const mark=list=>{
 notify(old=>old.filter(r=>!list.some(x=>r.id===x.id)))
 archive(old=>[...list.map(r=>({...join(r),time:'刚刚',outcome:'已读'})),...old])
 }
 const view=(kind,id,data)=>{
 const r=news.find(x=>x.id===id)
 if(kind==='report'&&r)mark([r])
 open(kind,id,data,panel?.kind==='quick'?panel:null)
 }
 const queue=(small=false)=>{
 const choose=arr=>small?arr:arr.filter(match)
 const notes=choose(news.map(join))
 return <Todo items={choose(items.map(join))} news={notes} history={choose(history.map(join))} open={view} small={small}
 current={small?null:panel?.id} read={()=>{mark(notes);toast('任务通知已读')}}/>
 }
 const narrow=()=>window.innerWidth<=860
 useEffect(()=>{
 const key=e=>{if(e.key!=='Escape'||e.isComposing)return
 if(rail)show(false);else if(panel)back();else if(search){query('');find(false)}}
 window.addEventListener('keydown',key)
 return()=>window.removeEventListener('keydown',key)})
 const filtered=tasks.filter(t=>!t.deleted&&match(t))
 const visible=items.map(join).filter(match)
 const details=()=>{
 const {kind,id,data}=panel
 const t=task(id), req=items.find(r=>r.id===id)
 const log=runs.filter(r=>r.id===id)
 const entry=kind==='run'?log.find(x=>x.key===data.key):null
 const context=kind==='event'?log.find(x=>x.day===data.n&&x.time===data.time):null
 const canAct=req&&(kind==='request'||kind==='task'||kind==='event'&&data.n===20||entry?.key==='r0'||entry?.key==='r1')
 const openRun=r=>open('run',r.id,r,panel)
 const header=({request:'处理待办',report:'任务通知',task:'任务详情',event:'任务详情',run:'执行详情',edit:id==null?'新建自动化':'编辑自动化',quick:'快速待办',past:'已处理',remove:'删除自动化'})[kind]
 return <aside className={wide?'wide':''}><div className="drawerHead">{panel.back&&<IconBtn title="返回上一级" icon={ArrowLeft} click={back}/>}<b>{header}</b><span className="push"/><IconBtn cls="round expand" icon={wide?Minimize2:Maximize2} title={wide?'缩窄':'展开'} click={()=>widen(!wide)} size={16}/><IconBtn cls="round" icon={X} title="关闭详情" click={close}/></div>
 <div key={kind+id+(entry?.key||'')} className="drawerBody">
 {kind==='quick'?queue(true):kind==='edit'?<Editor task={data} save={save} cancel={back}/>:kind==='remove'?<>
 <h3>删除「{t.name}」？</h3><p>{items.some(r=>r.id===id)?'请先处理与这项自动化关联的待办。':'后续将不再执行，已有记录会保留。'}</p><div className="end"><button className="control" onClick={back}>取消</button><button className="primary redBg" disabled={!!req} onClick={()=>{update(old=>old.map(x=>x.id===id?{...x,deleted:true,enabled:false}:x));close();toast('自动化已删除')}}>确认删除</button></div></>:
 <><div className="identity"><Avatar id={t.bot} size={39}/><div><strong>{t.name}</strong><small>{names(t.bot)} · {teams[bots[t.bot][2]]}</small></div></div>
 {kind==='report'?<Report id={id}/>:kind==='past'?<div className="summary"><h3>{data.title}</h3><p>{data.outcome}</p><small>{data.time}</small></div>:<>
 {kind!=='request'&&<><div className="facts">
 {dataLine('状态',<Status value={entry?.status||context?.status||(canAct?req.type:t.running?'运行中':t.enabled?'已启用':'已暂停')}/>)}
 {entry?dataLine('执行时间',dayText(entry.day)+' '+entry.time):kind==='event'?dataLine('计划时间',dayText(data.n)+' '+data.time):dataLine('触发条件',when(t))}
 {entry&&dataLine('耗时',entry.took)}
 </div></>}
 {canAct?(id===0?<Approval done={result=>done(join(req),result)}/>:id===1?<Question draft={draft} set={set} done={result=>done(join(req),result)}/>:<div className="ask"><div className="askTop red"><CircleAlert size={18}/>Windows 端连接超时</div><p>网页和 macOS 检查通过。要单独重试 Windows 端吗？</p><div className="decision"><button onClick={()=>done(join(req),'已忽略')}>忽略本次</button><button className="dark" onClick={()=>done(join(req),'已重试')}>重新检查</button></div></div>):
 entry?<><h4>执行结果</h4>
 {entry.status==='成功'&&[3,4].includes(id)?<Report id={id}/>:<p className="summary">{entry.status==='失败'?'连接 Windows 端超时，未取得响应。':entry.status==='运行中'?'机器人正在执行任务…':entry.status!=='成功'?'此次操作未执行。':id===2?'Windows 端已恢复连接。':id===0?'已检查版本变化并保存本地记录。':t.name+'已完成。'}</p>}
 {entry.status==='失败'&&!t.deleted&&<button className="primary" disabled={t.running} onClick={()=>openRun(run(t,true))}><RefreshCw size={15}/>重试</button>}</>:<><h4>任务内容</h4><p>{t.desc}</p></>}
 {['task','event'].includes(kind)&&!t.deleted&&<div className="inlineActions"><button className="control" onClick={()=>open('edit',id,{event:'群消息',...t},panel)}><Pencil size={14}/>编辑</button><button className="control" onClick={()=>flip(t)}>{t.enabled?<Pause size={14}/>:<Play size={14}/>}{t.enabled?'暂停':'启用'}</button>
 {!req&&<button className="control" disabled={t.running} onClick={()=>openRun(run(t))}><Play size={14}/>立即运行</button>}</div>}
 {!entry&&<><h4>最近执行</h4>{log.length?log.slice(0,3).map(r=><button className="recent" key={r.key} onClick={()=>openRun(r)}><span>{dayText(r.day)}　{r.time}</span><span className="push"/><Status value={r.status}/><ChevronRight size={15}/></button>):<p className="sub">暂无执行记录</p>}</>}
 </>}
 <button className="source" onClick={()=>go(t.bot)}><MessageSquare size={16}/>与{names(t.bot)}对话<ArrowUpRight size={15} className="push"/></button>
 </>}
 </div></aside>
 }
 const railButton=<IconBtn title="展开侧栏" icon={PanelLeft} cls={'showRail '+(hidden?'always':'')} click={()=>narrow()?show(true):hide(false)}/>
 return <div data-skin={theme} className={'app '+(rail?'railOn ':'')+(hidden?'railOff ':'')+(panel?'withPanel ':'')+(panel&&wide?'enlarged ':'')}>
 <Rail preview={preview} chat={chat} go={go} count={items.length} unread={!!news.length} quick={()=>open('quick')} home={()=>{clearFilters();to(0)}} theme={theme} setTheme={()=>skin(theme==='daylight'?'midnight':'daylight')} reset={()=>{location.hash='';location.reload()}} close={()=>narrow()?show(false):hide(true)}/>
 {rail&&<button className="scrim railShade" aria-label="收起侧栏" onClick={()=>show(false)}/>}
 <main>{chat>=0?<><header>{railButton}<Person id={chat} size={32}/><button className="control push" onClick={()=>to(0)}><ListChecks size={16}/>任务</button>{items.length>0&&<button className="badge" aria-label="快速查看" onClick={()=>open('quick')}>{items.length}</button>}</header>
 <Chat preview={preview} key={chat} bot={chat} items={items.map(join)} open={view} messages={messages[chat]||[]} chatDraft={drafts[chat]||''} change={v=>write({...drafts,[chat]:v})} send={()=>{if(drafts[chat]?.trim()){send({...messages,[chat]:[...messages[chat]||[],drafts[chat]]});write({...drafts,[chat]:''});toast('仅在本地演示')}}}/></>:<>
 <header>{railButton}<IconBtn title="返回聊天" icon={ArrowLeft} click={()=>go(last.current)} size={20}/><h1>任务</h1><span className="push"/>
 <Filter team={team} setTeam={v=>{setTeam(v);close()}} bot={bot} setBot={v=>{setBot(v);close()}}/>
 <button className="primary" onClick={addTask}><Plus size={17}/>新建</button></header>
 <div className="tabs">{tabs.map(([s,Icon],i)=><button key={s} aria-pressed={tab===i} onClick={()=>to(i)}><Icon size={17}/>{s}{i===0&&visible.length>0&&<span>{visible.length}</span>}</button>)}<span className="push"/><IconBtn title="搜索任务" icon={search?X:Search} click={()=>{find(!search);query('')}}/></div>
 {search&&<label className="field find"><Search size={15}/><input autoFocus type="search" placeholder="搜索任务或机器人" value={q} onChange={e=>{close();query(e.target.value)}}/></label>}
 <div className={'view tab'+tab} key={tab}>{tab===0?queue():tab===1?<Automation tasks={filtered} pending={items} open={open} current={panel?.id} flip={flip} edit={t=>open('edit',t.id,{event:'群消息',...t})} run={t=>open('run',t.id,run(t))} remove={t=>open('remove',t.id)}/>:
 tab===2?<Calendar tasks={filtered} items={items} open={open} day={day} change={change} single={single} mode={mode} override={override} chosen={{id:panel?.id,n:panel?.data?.n}}/>:
 <Runs rows={runs.map(join).filter(match)} open={open} current={panel?.data?.key} filter={filter} setFilter={filterBy}/>}</div></>}
 </main>
 {panel&&<><button className="scrim panelShade" onClick={close} aria-label="收起详情"/>{details()}</>}
 {tip&&<div className="toast" role="status">{tip}</div>}</div>
}
createRoot(document.getElementById('root')).render(<App/>)
