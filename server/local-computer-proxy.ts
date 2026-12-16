// The descriptor and turn token travel in environment variables, never argv or logs.
import { homedir } from "node:os";
import { runMcpBridge } from "./mcp-bridge.ts";
import { augmentedPath } from "./env-path.ts";
import { HOST_FILE_TOOLS, hostFileRefusal, hostFileRelay } from "./host-file-tools.ts";
import { localComputerCallQuery, localComputerRelay, localComputerResultLine } from "./local-computer-guidance.ts";
import { journalUrl } from "./saved-steps/journal-tap.ts";
import { COMPUTER_HELPER_STOPPED } from "../shared/your-computer.ts";
import { stripComputerCredentialEnv } from "./credential-env.ts";
import { hostFileAccessClient } from "./host-file-access-client.ts";

const {
  AI_BOT_CUA_COMMAND: command,
  AI_BOT_CUA_ARGS: encodedArgs,
  AI_BOT_CUA_PLATFORM: platform,
  AI_BOT_CONTROL_URL: url,
  AI_BOT_CONTROL_TOKEN: token,
  AI_BOT_COMPUTER_JOURNAL: journal,
  AI_BOT_HOST_FILES: hostFiles,
  AI_BOT_PROTECTED_DATA_DIR: protectedDataDir,
  ...childEnv
} = process.env;
stripComputerCredentialEnv(childEnv);

let args: string[];
try {
  const parsed: unknown = JSON.parse(encodedArgs ?? "");
  const endpoint = new URL(url ?? "");
  if (!command?.trim() || command.includes("\0") ||
      !Array.isArray(parsed) || !parsed.every((arg) => typeof arg === "string" && !arg.includes("\0")) ||
      !token || !["http:", "https:"].includes(endpoint.protocol) ||
      !["127.0.0.1", "localhost", "[::1]"].includes(endpoint.hostname) || endpoint.username || endpoint.password) {
    throw new Error("invalid connection");
  }
  args = parsed;
} catch {
  process.stderr.write("invalid local computer proxy connection\n");
  process.exit(2);
}

const screenRelay = localComputerRelay(platform ?? process.platform);
const dataDirs = protectedDataDir ? [protectedDataDir] : [];
const fileRelay = hostFiles === "1" ? hostFileRelay(homedir(), dataDirs, hostFileAccessClient(url!, token!)) : null;

runMcpBridge({
  command: command!,
  args,
  env: { ...childEnv, PATH: augmentedPath() },
  label: "Local Cua Driver",
  gate: { url: url!, token: token!, describe: localComputerCallQuery,
    refuse: fileRelay ? call => hostFileRefusal(homedir(), dataDirs, call.name, call.arguments) : undefined },
  ...(journal === "1" ? { journal: { url: journalUrl(url!), token: token! } } : {}),
  rewriteResponse: localComputerResultLine,
  relay: fileRelay ? (call, child) => fileRelay(call) ?? screenRelay(call, child) : screenRelay,
  ...(fileRelay ? { ownTools: HOST_FILE_TOOLS } : {}),
  respawn: { stopped: COMPUTER_HELPER_STOPPED },
});
