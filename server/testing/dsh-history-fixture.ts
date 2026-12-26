import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function dshHistoryFixture() {
  const home = mkdtempSync(join(tmpdir(), "dsh-history-")), modules = join(home, "node_modules", "@deepseek-ai");
  mkdirSync(join(home, "sessions"), { recursive: true });
  const library = (name: string, code: string) => {
    const directory = join(modules, name); mkdirSync(join(directory, "lib"), { recursive: true });
    writeFileSync(join(directory, "package.json"), JSON.stringify({ type: "module", version: "0.3.0-rc.1", exports: "./lib/index.js" }));
    writeFileSync(join(directory, "lib", "index.js"), code);
    return directory;
  };
  const cliDir = library("dsh", "export {};");
  const cli = join(cliDir, "lib", "bin.js");
  writeFileSync(cli, '#!/usr/bin/env node\nif(process.argv.includes("--dump-config"))console.log(`- name: "@deepseek-ai/dsh-session-persistence-jsonl"\n  config:\n    root: !!js dshHomePath(\'sessions\')\n`);else if(process.argv.includes("--version"))console.log("dsh 0.3.0-rc.1-fixture");else if(process.env.FAKE_NATIVE_STORE)await import(' + JSON.stringify(new URL("./fake-native-conversations.ts", import.meta.url).href) + ');else process.exit(2);');
  chmodSync(cli, 0o755);
  const folder=join(home,"sessions","project","dsh-original");
  mkdirSync(folder,{recursive:true});
  const file=join(folder,"session.v4.jsonl");
  const state: { revision: string; outside?: string; threads: Array<{ header: Record<string, unknown>; events: any[] }> } = { revision: "original", threads: [{
    header: { version: 4, id: "dsh-original", cwd: home, createdAt: 1 }, events: [
      { type: "model/selection", data: { provider: "original-provider", model: "original-model" }, seq: 0, time: 1 },
      { type: "session/title", data: { title: "Renamed DSH chat" }, seq: 1, time: 2 },
      { type: "user/message", data: { role: "user", content: [{ type: "text", text: "Read this original prompt" }] }, seq: 2, time: 3 },
      { type: "assistant/message", data: { message: { role: "assistant", content: [{ type: "reasoning", text: "PRIVATE REASONING" }, { type: "text", text: "Original reply" }] } }, seq: 3, time: 4 },
    ],
  }] };
  const save=()=>{
    const thread=state.threads[0];
    const header={type:"session",...thread.header,revision:state.revision};
    writeFileSync(file,[header,...thread.events].map(row=>JSON.stringify(row)).join("\n")+"\n");
  };
  save();
  return {home,cli,file,state,save,environment:{HOME:home,USERPROFILE:home,DSH_HOME:home}};
}
