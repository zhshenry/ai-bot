import { useState } from "react";
import { createRoot } from "react-dom/client";
import { OverviewRoutines } from "@/components/bot-panel/OverviewRoutines";
import { BotAvatar } from "@/components/Avatar";
import { loadLocale } from "@/lib/i18n";
import type { Routine } from "@/lib/routines";
import { BotEditorStore, initialState, type Action, type AppState, type Bot } from "@/state/store";
import "@/styles.css";

const parameters = new URLSearchParams(location.search);
await loadLocale(parameters.get("lang") ?? "zh");
document.documentElement.dataset.skin = parameters.get("skin") ?? "daylight";
const config: AppState["config"] = await fetch("/api/config").then(response=>response.json());
const bot: Bot = { id:"watch",name:"WB打卡鸡",title:"WorkBuddy 打卡看守",description:"",color:"orange",threadId:"fixture-main",notifications:false,unread:false,messages:[],modelSelection:{instanceId:"fixture",model:"fixture"} };
const routines: Routine[] = [{ id:"daily",botId:bot.id,name:parameters.get("lang")==="en"?"Daily 10:00 WorkBuddy check-in":"每天 10:00 WorkBuddy 签到并记录结果",prompt:"Check the fixture task",target:"bot",runOn:"maus",durationMinutes:30,enabled:true,schedule:{type:"daily",time:"10:00",weekdays:[0,1,2,3,4,5,6],timeZone:"Asia/Shanghai"},nextRunAt:Date.now()+86400000,createdAt:Date.now(),updatedAt:Date.now() }];
if(parameters.has("finished"))routines[0]={...routines[0],schedule:{type:"once",at:Date.now()-86400000},nextRunAt:null};
function Preview(){
  const [items,setItems]=useState(routines),[actions,setActions]=useState<Action[]>([]);
  const state:AppState={...initialState,bots:[bot],routines:items,routinesLoadState:"ready",connected:true,config:parameters.has("unreadable")?{...config!,routinesUnreadable:true}:config};
  const dispatch=(action:Action)=>{setActions(current=>[...current,action]);if(action.type==="updateRoutine"){const enabled=action.patch.enabled;if(enabled!==undefined)setItems(current=>current.map(r=>r.id===action.routineId?{...r,enabled}:r));}if(action.type==="deleteRoutine")setItems(current=>current.filter(r=>r.id!==action.routineId));};
  return <BotEditorStore value={{state,dispatch,flushBotPatches:async()=>null,refreshInstances:async()=>{},refreshModels:async()=>{}}}>
    <main className="flex min-h-dvh justify-end bg-app text-ink">
      <section className="w-full max-w-[320px] border-l border-hairline/40 bg-panel px-4 pb-5 pt-6" aria-label="Routine menu isolated preview">
        <header className="mb-6 flex flex-col items-center gap-2"><BotAvatar bot={bot} size={56} animated={false}/><h1 className="text-lg font-medium">{bot.name}</h1><p className="text-sm text-ink-secondary">{bot.title}</p></header>
        <OverviewRoutines bot={bot} routines={items}/>
        <button type="button" data-outside="" className="mt-10 text-sm text-ink-secondary">{parameters.get("lang")==="en"?"Computer":"电脑"}</button>
        <output data-actions="" className="sr-only">{JSON.stringify(actions)}</output>
      </section>
    </main>
  </BotEditorStore>;
}
createRoot(document.getElementById("root")!).render(<Preview/>);
