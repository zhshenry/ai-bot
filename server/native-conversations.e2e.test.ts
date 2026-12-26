import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { nativeAppFixture } from "./testing/native-app-fixture.ts";

const cli = fileURLToPath(new URL("./testing/fake-native-conversations.ts", import.meta.url));
it.each(["claude", "cursor", "grok", "deepseek", "hermes", "pi", "trae-cn", "qoder-cn", "workbuddy-code"] as const)("a custom Bot manages its %s native conversation across a server restart", async application => {
  let threadId = "chosen-native-chat", file = "";
  const fixture = await nativeAppFixture(application, dataDir => {
    const home = join(dataDir, "native-home"), project = join(home, "project"); mkdirSync(project, { recursive: true });
    const folders = { "trae-cn": ".trae", "qoder-cn": ".qoder-cn", "workbuddy-code": ".codebuddy", claude: ".claude", cursor: ".cursor", grok: ".grok", deepseek: ".dsh", hermes: ".hermes", pi: ".pi/agent" };
    const nativeHome = join(home, folders[application]); mkdirSync(nativeHome, { recursive: true });
    const model = application === "pi" || application === "deepseek" ? "fixture/native-model" : "native-model";
    let transcript: string | undefined;
    if (application === "claude") {
      const directory = join(nativeHome, "projects", "encoded-project"); mkdirSync(directory, { recursive: true }); transcript = join(directory, `${threadId}.jsonl`);
      writeFileSync(transcript, [
        { type: "user", sessionId: threadId, cwd: project, uuid: "u1", message: { content: "original blue orchid" } },
        { type: "assistant", sessionId: threadId, cwd: project, uuid: "a1", message: { model, content: "original reply" } },
      ].map(value => JSON.stringify(value)).join("\n") + "\n");
    }
    if (application === "pi") {
      const directory = join(nativeHome, "sessions", "encoded-project"); mkdirSync(directory, { recursive: true }); threadId = join(directory, `${threadId}.jsonl`);
      writeFileSync(threadId, [
        { type: "session", id: "original-session", cwd: project }, { type: "model_change", id: "m1", parentId: null, provider: "fixture", modelId: "native-model" },
        { type: "message", id: "u1", parentId: "m1", message: { role: "user", content: "original blue orchid" } },
      ].map(value => JSON.stringify(value)).join("\n") + "\n");
      writeFileSync(join(nativeHome, "settings.json"), JSON.stringify({ defaultProvider: "fixture", defaultModel: "changed-default" }));
    } else writeFileSync(join(nativeHome, application === "claude" ? "settings.json" : application === "cursor" ? "cli-config.json" : application === "grok" ? "config.toml" : "config.yaml"),
      application === "claude" || application === "cursor" ? JSON.stringify({ model: "changed-default" }) : application === "grok" ? 'model = "changed-default"\n' : 'model: changed-default\n');
    file = join(dataDir, "native-history.json");
    writeFileSync(file, JSON.stringify({ id: "chosen-native-chat", model, defaultModel: "changed-default", cwd: project, transcript, instructions: "original native persona", turns: [] }));
    return { HOME: home, USERPROFILE: home, FAKE_NATIVE_KIND: application, FAKE_NATIVE_STORE: file, FAKE_NATIVE_LOG: join(dataDir, "native-calls.jsonl") };
  }, { cli });
  try {
    const { bot } = await fixture.request("POST", "/api/bots", { name: `Manager-${application}` }, 201);
    await fixture.request("PATCH", `/api/bots/${bot.id}`, { approvalMode: "full" });
    fixture.plan(bot.id, { steps: [
      { tool: "coding_threads", arguments: { application, action: "list" } },
      ...(application === "deepseek" ? [] : [{ tool: "coding_threads", arguments: { application, action: "read", threadId } }]),
      { tool: "coding_threads", arguments: { application, action: "bind", threadId } },
      { tool: "run_cli", arguments: { application, threadId, task: "first continuation" } },
    ], reply: "The original native conversation continued." });
    await fixture.turn(bot, "Read and continue the native conversation I chose.").catch(async error => {
      console.error(JSON.stringify(await fixture.request("GET", `/api/threads/${bot.threadId}/messages`)));
      console.error(readFileSync(fixture.logPath, "utf8"));
      throw error;
    });
    const first = await fixture.request("GET", `/api/threads/${bot.threadId}/messages`);
    expect(first.messages.some((message: any) => message.tool?.name === "run_cli" && message.tool.ok && message.tool.output.includes("original blue orchid")), JSON.stringify(first.messages.filter((message: any) => message.tool))).toBe(true);
    await fixture.stop(); await fixture.start();
    fixture.plan(bot.id, { steps: [
      { tool: "coding_threads", arguments: { application, action: "bindings" } },
      { tool: "run_cli", arguments: { application, threadId, task: "second continuation" } },
      { tool: "coding_threads", arguments: { application, action: "unbind", threadId } },
    ], reply: "The same native conversation continued after restart." });
    await fixture.turn(bot, "Continue that same native session after restart, then unbind.");
    const native = JSON.parse(readFileSync(file, "utf8"));
    expect(native.turns.map((turn: any) => turn.text)).toEqual(["first continuation", "second continuation"]);
    expect(native.turns.every((turn: any) => turn.model === native.model && turn.cwd === native.cwd)).toBe(true);
    expect(native.instructions).toBe("original native persona");
    if (["trae-cn", "qoder-cn", "workbuddy-code"].includes(application)) {
      for (const turn of native.turns) expect(turn.args).toEqual(application === "trae-cn" ? ["--permission-mode","auto","-c",'model="native-model"',"acp","serve"] : ["--acp"]);
    }
    const calls = readFileSync(join(fixture.dataDir, "native-calls.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
    expect(calls.some(call => call.method === "session/new" || call.method === "new_session")).toBe(false);
  } finally { await fixture.close(); }
}, 90_000);
