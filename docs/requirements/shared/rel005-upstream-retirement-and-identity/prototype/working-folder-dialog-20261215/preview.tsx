import {useEffect} from "react";
import {createRoot} from "react-dom/client";
import {BotSettingsDialog} from "@/components/BotSettingsDialog";
import {loadLocale} from "@/lib/i18n";
import {StoreProvider,useStore} from "@/state/store";
import "@/styles.css";
const parameters=new URLSearchParams(location.search);
await loadLocale(parameters.get("lang")??"zh");
document.documentElement.dataset.skin=parameters.get("skin")??"daylight";
const fixture=await fetch('/__working-folder-fixture.json').then(response=>response.json());
function Preview(){
  const {state,dispatch}=useStore();
  const bot=state.bots.find(candidate=>candidate.id===fixture.botId);
  useEffect(()=>{if(bot){dispatch({type:'select',id:fixture.chatId});dispatch({type:'toggleSettings',open:true,botId:bot.id});}},[bot?.id,dispatch]);
  return <main className="flex h-dvh overflow-hidden bg-app text-ink">
    <section className="min-w-0 flex-1 p-6"><h1 className="text-base font-medium">工作文件夹弹窗隔离验证</h1><button type="button" data-reopen="" className="ui-button mt-4" onClick={()=>dispatch({type:'toggleSettings',open:true,botId:bot?.id})}>打开概览</button></section>
    {bot&&state.settingsOpen&&<BotSettingsDialog bot={parameters.has('busy')?{...bot,busy:true}:bot}/>}
    <output data-working-folder-state="" className="sr-only">{JSON.stringify({selectedId:state.selectedId,settingsOpen:state.settingsOpen,computerOpen:state.computerOpen})}</output>
  </main>;
}
createRoot(document.getElementById('root')!).render(<StoreProvider><Preview/></StoreProvider>);
