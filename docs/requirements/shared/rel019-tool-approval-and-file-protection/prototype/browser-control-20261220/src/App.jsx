import React, {useState, useEffect, useRef} from "react";
import {Monitor, X, Globe, Database, Hand, Undo2, Plus, Maximize, Minimize, ArrowLeft, ArrowRight, RotateCw, LockKeyhole, ChevronDown, ChevronUp, RefreshCw, Ellipsis, CirclePlus, ChevronRight, LogOut, CircleAlert, LoaderCircle, PanelTop, ShieldCheck} from "lucide-react";
import Chart from "chart.js/auto";
import github from "./logos/github.png";
import feishu from "./logos/feishu.png";
import codeai from "./logos/codeai.svg";

const examples=[["GitHub","github.com",github],["飞书","feishu.cn",feishu],["CodeAI","codeai.internal",codeai],["设计文档","docs.example.org"],["项目管理","projects.example.org"],["测试平台","qa.example.org"],["团队知识库","wiki.example.org"]];
const sections=[["屏幕",Monitor],["浏览器",Globe],["数据",Database]];
const scenario=location.hash.slice(1);
const sampleUrl="https://codeai.internal/dashboard/models";

function Button({label,icon:Icon, onClick, ...rest}){
  return <button type="button" className="icon" aria-label={label} title={label} onClick={onClick} {...rest}><Icon size={17}/></button>
}

function Plot({today}){
  const canvas=useRef();
  useEffect(()=>{
    const chart=new Chart(canvas.current,{type:"line",data:{
      labels:Array.from({length:12},(_,i)=>String(i*2).padStart(2,"0")+"时"),
      datasets:[{data:today?[6,10,22,14,25,31,37,32,36,47,50,66]:[3,17,14,20,16,24,32,27,37,43,39,51],
        borderColor:"#0876ed",borderWidth:2,tension:.36,pointRadius:0,pointHoverRadius:4,fill:true,backgroundColor:"rgba(37,135,252,.13)"}]},
      options:{animation:false,maintainAspectRatio:false,responsive:true,interaction:{intersect:false,mode:"index"},
        plugins:{legend:{display:false},tooltip:{displayColors:false,callbacks:{label:i=>i.parsed.y+"万"}}},
        scales:{y:{min:0,max:80,border:{display:false},grid:{color:"#e1e6ef",drawTicks:false},ticks:{stepSize:20,padding:6,callback:n=>n?n+"万":"0",font:{size:11}}},
          x:{border:{display:false},grid:{display:false},ticks:{autoSkip:true,maxRotation:0,font:{size:10},color:"#59606c"}}}}});
    return ()=>chart.destroy()
  },[today]);
  return <div className="plot"><canvas ref={canvas} aria-label="模型用量示例折线图"/></div>
}

function Browser({full,setFull}){

  const idle=scenario==="idle";
  const [phase,setPhase]=useState(scenario==="reminder"?"reminder":scenario==="control"?"manual":"watch");
  const manual=phase==="manual"||phase==="reminder", waiting=phase==="pending";
  const reminder=useRef(),grant=useRef(),page=useRef();
  const extend=()=>{
    clearTimeout(reminder.current);
    setPhase("manual");
    reminder.current=setTimeout(()=>setPhase("reminder"),300000);
  };
  useEffect(()=>{
    if(scenario==="control")extend();
    return ()=>{clearTimeout(reminder.current);clearTimeout(grant.current)};
  },[]);
  const request=action=>{
    if(waiting||grant.current)return;
    if(manual||idle){extend();action?.();return}
    setPhase("pending");
    grant.current=setTimeout(()=>{
      grant.current=null;
      extend();
      action?.()
    },950)
  };
  const handBack=()=>{clearTimeout(reminder.current);setPhase("watch")};

  const [blank,setBlank]=useState(false),[today,setToday]=useState(true),[loading,setLoading]=useState(false);
  const refresh=()=>{setLoading(true);setTimeout(()=>setLoading(false),600)};
  return <section className="browser" aria-label="浏览器预览" onKeyDown={()=>{if(manual)extend()}}>
    <div className="tabline">
      <div className="activeTab">{blank?<Globe size={15}/>:<img src={codeai}/>}<span>{blank?"新建标签页":"模型用量"}</span>
        <Button label="关闭标签页" icon={X} onClick={()=>request(()=>setBlank(!blank))}/></div>
      <Button label="新建标签页" icon={Plus} onClick={()=>request(()=>setBlank(true))}/>
      <Button label={full?"退出全屏":"全屏"} icon={full?Minimize:Maximize} onClick={()=>setFull(!full)}/>
    </div>
    <div className="address">
      <Button label="后退" icon={ArrowLeft} disabled={!blank} onClick={()=>request(()=>setBlank(false))}/>
      <Button label="前进" icon={ArrowRight} disabled={blank} onClick={()=>request(()=>setBlank(true))}/>
      <Button label="重新加载" icon={RotateCw} onClick={()=>request(refresh)}/>
      <div><LockKeyhole size={13}/><span>{blank?"新建标签页":sampleUrl}</span></div>
    </div>
    <div className="viewport">
      <div className="webPage" ref={page} tabIndex={0} data-control={manual}
        title={!manual&&!waiting?"点击或滚动网页即可接管":undefined}
        onClick={()=>request()}
        onKeyDown={event=>{if(["PageDown","PageUp","ArrowDown","ArrowUp"].includes(event.key)&&!manual){
          event.preventDefault();const dy=["PageDown","ArrowDown"].includes(event.key)?140:-140;
          request(()=>page.current?.scrollBy(0,dy))
        }}}
        onWheel={event=>{const dy=event.deltaY;if(!event.ctrlKey&&dy)request(manual?undefined:()=>page.current?.scrollBy(0,dy))}}
        onTouchStart={()=>request()} onScroll={()=>{if(manual)extend()}}>
        {loading?<div className="center"><LoaderCircle className="spin"/>正在加载</div>:blank?
          <div className="center"><button className="action" onClick={e=>{e.stopPropagation();request(()=>setBlank(false))}}><img src={codeai}/>打开模型用量</button></div>:
          <>
            <div className="web">
              <div className="chartTitle"><img src={codeai}/>模型用量
                <button disabled={waiting} onClick={e=>{e.stopPropagation();request(()=>setToday(!today))}}>{today?"今日":"昨日"}<ChevronDown size={13}/></button>
              </div>
              <Plot today={today}/>
            </div>
            <div className="details">
              <strong>用量明细</strong>
              {(today?[["16时",36],["18时",47],["20时",50],["22时",66]]:[["16时",32],["18时",37],["20时",43],["22时",51]]).map(([time,value])=><div key={time}>{time}<span>{value} 万</span></div>)}
            </div>
          </>}
      </div>
      {phase==="reminder"&&<div className="remind" role="status">还需要继续控制浏览器吗？<button onClick={extend}>继续接管</button></div>}
    </div>
    <div className="status">
      <span role="status" className={manual?"manual":waiting?"pending":idle?"idle":"bot"}>
        {manual?"你正在控制":waiting?"正在暂停 Bot 操作…":idle?"浏览器空闲":"Bot 正在操作"}
      </span>
      <button disabled={waiting} onClick={manual?handBack:()=>request()}>
        {manual?<Undo2 size={15}/>:waiting?<LoaderCircle className="spin" size={15}/>:<Hand size={15}/>}
        {manual?"交还控制权":waiting?"接管中…":"接管控制"}
      </button>
    </div>
  </section>
}

function Sites({setOpen,open}){
  const [sites,setSites]=useState(examples.slice(0,scenario==="many"?7:2));
  const [status,setStatus]=useState(["busy","error"].includes(scenario)?scenario:"ready");
  const [menu,setMenu]=useState(""),[adding,setAdding]=useState(false),[domain,setDomain]=useState("");
  const anchor=useRef(), layer=useRef(), timer=useRef();
  const collapse=()=>{setAdding(false);setMenu("");setOpen(false);anchor.current?.focus({preventScroll:true})};
  useEffect(()=>{
    if(scenario==="busy")timer.current=setTimeout(()=>setStatus("ready"),6000);
    return ()=>clearTimeout(timer.current)
  },[]);
  useEffect(()=>{
    if(!open)return;
    function key(e){
      if(e.key==="Escape"){e.preventDefault(); if(menu)setMenu("");else if(adding)setAdding(false);else collapse()}
      if(e.key==="Tab"){
        const nodes=layer.current.querySelectorAll("button:not(:disabled),input");
        const first=nodes[0],last=nodes[nodes.length-1];
        if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}
        else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
      }
    }
    document.addEventListener("keydown",key);
    return ()=>document.removeEventListener("keydown",key)
  },[open,adding,menu]);
  function refresh(){
    clearTimeout(timer.current);setMenu("");setStatus("loading");
    timer.current=setTimeout(()=>setStatus("ready"),750)
  }
  function add(e){
    e.preventDefault();
    const value=domain.toLowerCase().trim();
    if(!sites.some(s=>s[1]===value))setSites([examples.find(s=>s[1]===value)||[value.split(".")[0],value],...sites]);
    setDomain("");setAdding(false);setStatus("ready")
  }
  return <>
    {open&&<div className="outside" onClick={collapse}/>}
    <aside ref={layer} className={open?"sheet open":"sheet"} aria-label="登录管理">
      <div className="summary">
        <button className="toggle" ref={anchor} aria-expanded={open} aria-controls="sites" onClick={()=>open?collapse():setOpen(true)}>
          {open?<ChevronDown/>:<ChevronUp/>}已登录的站点 <span>{status==="ready"?sites.length:status==="busy"?"浏览器使用中":status==="loading"?"刷新中":"暂时无法读取"}</span>
        </button>
        {open?<Button label="刷新站点" icon={RefreshCw} disabled={status==="loading"||status==="busy"} onClick={refresh}/>:
          <div className="smallLogos" aria-hidden="true">{status==="ready"&&sites.filter(s=>s[2]).slice(0,2).map(s=><img key={s[1]} src={s[2]}/>)}</div>}
      </div>
      {open&&<div id="sites" className="contents">
        {status!=="ready"?<div className="notice" role="status">
          {status==="error"?<CircleAlert color="#b36a09"/>:<LoaderCircle className="spin"/>}
          <span>{status==="busy"?"浏览器使用中，任务结束后自动刷新":status==="loading"?"正在刷新站点…":"暂时无法读取登录状态"}</span>
          {status==="error"&&<button onClick={refresh}>重试</button>}</div>:
        <div className="list" onScroll={()=>setMenu("")}>
          {sites.length===0&&<div className="notice">暂无已登录的站点</div>}
          {sites.map(([name,host,icon])=><div className="site" key={host}>
            {icon?<img src={icon}/>:<Globe size={26}/>}
            <div className="identity"><strong>{name}</strong><small>{host}</small></div>
            {menu===host?<button className="logout" onClick={()=>{setSites(sites.filter(s=>s[1]!==host));setMenu("")}}><LogOut size={14}/>退出登录</button>:<span className="ok">已登录</span>}
            <Button label={name+" 更多操作"} icon={menu===host?X:Ellipsis} onClick={()=>setMenu(menu===host?"":host)}/>
          </div>)}
        </div>}
        {adding?<form onSubmit={add}>
          <input autoFocus required aria-label="模拟站点域名" pattern="[a-zA-Z0-9.\-]+\.[a-zA-Z]+" placeholder="输入示例域名" value={domain} onChange={e=>setDomain(e.target.value)}/>
          <button>模拟添加</button><Button label="取消" icon={X} onClick={()=>setAdding(false)}/>
        </form>:<button className="add" onClick={()=>{setAdding(true);setMenu("")}}><CirclePlus size={18}/>添加登录信息<ChevronRight size={17}/></button>}
      </div>}
    </aside>
  </>
}

export function App(){
  const [open,setOpen]=useState(["open","many","busy","error"].includes(scenario)),[tab,setTab]=useState("浏览器");
  const [enabled,setEnabled]=useState(true),[full,setFull]=useState(false),[closed,setClosed]=useState(false);
  if(closed)return <button className="reopen" onClick={()=>setClosed(false)}><Monitor/>打开电脑面板</button>;
  return <main className={full?"full":""} onKeyDown={e=>{if(e.key==="Escape"&&!open)setFull(false)}}>
    <header><Monitor size={19}/><h1>电脑 · CODEAI测试员</h1><Button label="关闭" icon={X} onClick={()=>setClosed(true)}/></header>
    <nav>{sections.map(([text,Icon])=><button aria-pressed={text===tab} key={text} onClick={()=>setTab(text)}><Icon size={18}/>{text}</button>)}</nav>
    <div className="stage" hidden={tab!=="浏览器"}>
      <div className="permission"><label>允许使用浏览器<button role="switch" aria-label="允许使用浏览器" aria-checked={enabled} onClick={()=>{setEnabled(!enabled)}}/></label>
      </div>
      {enabled?<><Browser full={full} setFull={setFull}/><Sites open={open} setOpen={setOpen}/></>:
        <div className="center"><Globe/>浏览器权限已关闭</div>}
    </div>
    {tab!=="浏览器"&&<div className="center">{tab==="屏幕"?<PanelTop/>:<ShieldCheck/>}{tab==="屏幕"?"当前未共享屏幕":"原型不读取本机数据"}<button className="action" onClick={()=>setTab("浏览器")}>返回浏览器</button></div>}
  </main>
}


