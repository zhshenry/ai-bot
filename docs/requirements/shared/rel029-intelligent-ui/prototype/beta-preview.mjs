import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { launchVerificationServer } from "../../../../../scripts/control-ai-bot.ts";
import { ownTurnText } from "../../../../../server/testing/room-handoff-agent.ts";

const root = join(import.meta.dirname, "../../../../..");
const assets = join(root, ".aibot-scratch/build/rel029-next");
if (!existsSync(join(assets, "index.html"))) {
  const { build } = await import("vite");
  await build({ root, build: { outDir: assets, reportCompressedSize: false } });
}
const read = file => JSON.parse(readFileSync(new URL("../evidence/" + file, import.meta.url), "utf8")).rows;
const rows = read("beta-live-20261227.json");
const example = name => rows.find(row => row.name === name && row.stop === "stop");
const hours = example("hours").text;
const staffing = read("p1-live-20261227.json")[0].answer;
const diff = example("diff");
const incomplete = "420 张工单，每小时 35 张。按每天 5 小时算，需要 **3 天**。\n```aibot-ui title=\"工时试算\"\nfunction Incomplete() { return <Box>";
const help = "这是本机离线体验，使用固定示例。发送 **装配效率**、**工时计算**、**人数试算** 或 **重试演示**。文稿对比请发送下面三行。\n\n```text\n" + diff.question + "\n```";

const room = {
  scripted: true,
  async generateText(prompt) {
    if (!prompt.includes("Regenerate only the failed card")) return "智能 UI 体验";
    await pause(700);
    return hours;
  },
  async generatePlan(turn, delta) {
    const q = ownTurnText(turn.prompt);
    let reply = q.includes(diff.question) ? diff.text
      : /重试演示|重新生成卡片|失败演示/.test(q) ? incomplete
      : /装配|效率提升/.test(q) ? example("assembly").text
      : /人数|人天|排班/.test(q) ? staffing
      : /工时|每天工作|420/.test(q) ? hours : help;
    if (!turn.systemPrompt.includes("aibot-ui")) reply = reply.split("```aibot-ui")[0];
    for (const piece of reply.match(/[\s\S]{1,48}/g)) {
      delta(piece);
      await pause(20);
    }
    return { reply: "" };
  },
};
const fixture = await launchVerificationServer({
  ...process.env, AI_BOT_TEST_INTELLIGENT_UI: "0", AI_BOT_TEST_PORTS: "23760-23789",
}, undefined, undefined, undefined, undefined, room, [], undefined, assets);
const { url } = fixture.info;
async function request(path, body) {
  const response = await fetch(url + path, {
    method: body ? "PATCH" : "GET", headers: { origin: url, "content-type": "application/json" },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) throw Error(path + " " + response.status);
  return response.json();
}
try {
  const { bots: [bot] } = await request("/api/bots?messages=0");
  await request("/api/bots/" + bot.id + "/profile", { name: "智能 UI · 离线体验" });
  await request("/api/config", { features: { intelligentUi: true } });
  console.log("智能 UI · 离线体验", url, "\n" + help + "\n两小时后自动停止。按 Ctrl+C 提前结束。");
  await new Promise(resolve => {
    const timer = setTimeout(resolve, 2 * 60 * 60 * 1000);
    process.once("SIGINT", () => { clearTimeout(timer); resolve(); });
  });
} finally {
  await fixture.close();
}
