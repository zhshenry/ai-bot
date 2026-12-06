import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { mergeConfig } from "vite";
import config from "../../../vite.config.ts";
const target = resolve("server/drivers/chat-mcp-tools.ts").replaceAll("\\", "/");
export default mergeConfig(config, { plugins: [{
  name: "welink-before-snapshot", enforce: "pre" as const,
  load(id: string) {
    if (id.split("?")[0].replaceAll("\\", "/") !== target) return;
    const source = readFileSync(".aibot-scratch/verify-tools/welink-recovery-20261206/before/server__drivers__chat-mcp-tools.ts", "utf8");
    writeFileSync(".aibot-scratch/verify-evidence/welink-recovery-20261206/baseline-loaded.json", JSON.stringify({ target, sha256: createHash("sha256").update(source).digest("hex") }));
    return source;
  },
}] });
