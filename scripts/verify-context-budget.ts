import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { launchVerificationServer, runControlAiBot } from "./control-ai-bot.ts";

const ordinary = process.argv.includes("--ordinary");
const maxSkills = process.argv.includes("--max-skills");
const baseline = process.argv.includes("--baseline");
const outputArg = process.argv.indexOf("--output");
const output = resolve(outputArg < 0 ? `.aibot-scratch/verify-evidence/context-budget/${ordinary ? "ordinary" : "main"}${maxSkills ? "-max-skills" : ""}` : process.argv[outputArg + 1]!);
const bytes = (value: string) => Buffer.byteLength(value, "utf8");
const save = (name: string, value: unknown) => writeFileSync(join(output, name), JSON.stringify(value, null, 2) + "\n");
type Message = { role: string; content: string | Array<{ type: string; text?: string }> };
type Request = { model: string; messages: Message[]; tools?: unknown[] };
const textOf = (message: Message) => typeof message.content === "string" ? message.content : message.content.map(part => part.text ?? "").join("\n");
const rows = <T>(file: string): T[] => readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line) as T);

mkdirSync(output, { recursive: true });
const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
try {
  const api = async (method: string, path: string, body?: unknown): Promise<any> => {
    const response = await fetch(fixture.info.url + path, {
      method, headers: { origin: fixture.info.url, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30_000),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${JSON.stringify(result)}`);
    return result;
  };
  if (ordinary) await runControlAiBot(["new-bot", "--url", fixture.info.url, "--name", "Prompt Audit"]);
  const bots = (await api("GET", "/api/bots")).bots;
  const bot = ordinary ? bots.find((bot: { name: string }) => bot.name === "Prompt Audit") : bots[0];
  if (!bot) throw new Error("No fixture Bot");
  if (maxSkills) {
    for (let index = 0; index < 30; index++) {
      const name = `budget-fixture-${index.toString().padStart(2, "0")}`;
      const description = "A fixture skill for a distinct specialist task. ".repeat(5);
      await api("POST", `/api/bots/${bot.id}/skill-template`, { name, description, source: "context-budget-fixture", enabled: true,
        text: `---\nname: ${name}\ndescription: ${description}\n---\n\nOnly read this procedure when this skill is selected.\n` });
    }
  }
  const input = "你好，请只回复一句问候。";
  const turn = await runControlAiBot(["run", "--url", fixture.info.url, "--bot", bot.id, "--text", input, "--wait", "turn", "--timeout", "45s"]);
  const requests = rows<Request>(join(fixture.info.dataDir, "fake-pi-requests.jsonl"));
  const request = requests.find(request => request.messages.some(message => message.role === "system" && textOf(message).includes("You are " + bot.name)));
  if (!request) throw new Error("No matching actual model request");
  const preview = await api("GET", `/api/bots/${bot.id}/system-prompt`);
  const systemText = request.messages.filter(message => message.role === "system" || message.role === "developer").map(textOf).join("\n");
  const userText = request.messages.filter(message => message.role === "user").map(textOf).join("\n");
  const sections = preview.sections.map((section: { id: string; bytes: number; text: string }) => ({
    id: section.id, bytes: section.bytes,
    location: systemText.includes(section.text) ? "system" : userText.includes(section.text) ? "user" : "not matched in dispatch",
  }));
  const messagesBytes = bytes(JSON.stringify(request.messages));
  const toolSchemaBytes = bytes(JSON.stringify(request.tools ?? []));
  const requestContentBytes = messagesBytes + toolSchemaBytes;
  const summary = {
    at: new Date().toISOString(), model: request.model, scenario: { ordinary, maxSkills },
    method: "UTF-8 bytes / 4, rounded up; not provider tokenization or the fixture's synthetic usage",
    coverage: "Fresh actual request: all message roles plus tool schemas. Includes greeting, clock, volatile instructions, paths and JSON framing as a conservative fixed-overhead estimate. No personal data, prior user history, images or triggered skill body; the ordinary Bot includes its product welcome message. Preview is separate and can include unmounted capabilities.",
    dispatched: { systemBytes: bytes(systemText), userTextBytes: bytes(userText), messagesBytes, tools: request.tools?.length ?? 0, toolSchemaBytes,
      requestContentBytes, approxTokens: Math.ceil(requestContentBytes / 4), budgetBytes: 48_000, budgetPassed: requestContentBytes <= 48_000,
      phoneTools: (request.tools ?? []).filter(tool => JSON.stringify(tool).includes('"phone_')).length },
    sections,
    historyMessages: request.messages.filter(message => !["system", "developer", "user"].includes(message.role)).length,
  };
  save("summary.json", summary);
  save("actual-request.json", request);
  save("preview.json", preview);
  save("turn-result.json", turn);
  writeFileSync(join(output, "actual-system.txt"), systemText, "utf8");
  console.log(JSON.stringify({ output, ...summary.dispatched }));
  if (!baseline && !summary.dispatched.budgetPassed) throw new Error("Fresh fixed context exceeds 12K estimated tokens");
  if (summary.dispatched.phoneTools !== 0 && !baseline) throw new Error("Retired phone tools were mounted");
} finally {
  await fixture.close();
}
