import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { build as bundle } from "esbuild";
import { launchVerificationServer } from "../../../../../scripts/control-ai-bot.ts";
import { desktopPlan } from "./desktop-cases.ts";
import { examples } from "./samples.ts";
import { model, ready } from "./live.ts";
import { desktopSession, generateLive } from "./desktop-live.ts";

const live = process.argv.includes("--live");
if (live && (process.env.AI_BOT_EVAL_LIVE !== "1" || !ready)) {
  throw Error("真实试用需要 AI_BOT_EVAL_LIVE=1 和 OPENROUTER_API_KEY。离线回放请打开 start-desktop.cmd。");
}
const root = fileURLToPath(new URL("../../../../../", import.meta.url));
const outDir = join(root, ".aibot-scratch/build", live ? "rel029-desktop-live" : "rel029-desktop");
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
if (!process.argv.includes("--reuse-build")) {
  await build({ root, build:{outDir,reportCompressedSize:false}, plugins:[{
    name: "rel029-desktop-preview",
    transformIndexHtml: {order:"pre",handler(html,ctx) {
      if (ctx.path !== "/index.html") return html;
      return html.replace('<script type="module" src="/src/main.tsx">',
        '<script type="module" src="/docs/requirements/shared/rel029-intelligent-ui/prototype/desktop-ui.tsx"></script>\n<script type="module" src="/src/main.tsx">');
    }},
  }]});
  await bundle({absWorkingDir:import.meta.dirname,entryPoints:["worker.ts"],bundle:true,platform:"browser",
    outfile:join(outDir,"worker.js"),minify:true,external:["fs"],define:{GUEST:JSON.stringify(read("guest.txt"))}});
}
if (process.argv.includes("--build-only")) process.exit(0);

const session = live ? desktopSession(generateLive,20) : undefined;
const fixture = await launchVerificationServer({...process.env,AI_BOT_TEST_INTELLIGENT_UI:"1"},undefined,undefined,
  undefined,undefined,{scripted:true,...(session ? {models:[model],generatePlan:session.generatePlan} : {})},[],undefined,outDir);
const {url,dataDir} = fixture.info;
try {
  const headers = {origin:url,"content-type":"application/json"};
  const {bots} = await (await fetch(url+"/api/bots?messages=0",{headers})).json();
  const bot = bots[0];
  const profile = await fetch(url+"/api/bots/"+bot.id+"/profile",{method:"PATCH",headers,
    body:JSON.stringify({name:session ? "智能 UI · 实时试用（计费）" : "智能 UI · 离线回放"})});
  if (!profile.ok) throw Error("Cannot label the isolated bot");
  if (session) {
    session.bind({url,botId:bot.id,threadId:bot.threadId});
    console.log("实时单聊已就绪，请打开 " + url + "。每次提问将通过 OpenRouter 发送本轮文字、近期试用对话和指定的样例，按用量计费。请勿发送隐私或密钥。");
    console.log("可在问题里写「订单样例」「周报样例」「条款样例」「启动步骤样例」或「时区样例」。最多 20 次请求，1 小时后自动关闭，按 Ctrl+C 可提前退出。");
  } else {
    const evidence = JSON.parse(read("../evidence/p0b-binding-20261226.json"));
    const rows = evidence.rows as Array<{id:string;answer:string}>;
    const hours = examples().find(t=>t.id==="work-3")!.standard;
    const plans = { [bot.id]:desktopPlan(rows,hours.raw) };
    writeFileSync(join(dataDir,"room-plan.json"),JSON.stringify(plans));
    console.log("离线单聊已就绪，请打开 " + url + " 并发送「工时计算」。1 小时后自动关闭，按 Ctrl+C 可提前退出。");
  }
  console.log(JSON.stringify({url,botId:bot.id,threadId:bot.threadId,log:fixture.info.logPath}));
  await new Promise<void>(resolve=>{
    const end=()=>{clearTimeout(timer);resolve();};
    const timer=setTimeout(end,3600000);
    process.once("SIGINT",end);
    process.once("SIGTERM",end);
    fixture.child.once("exit",end);
  });
} finally { await fixture.close(); }
