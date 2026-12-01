import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";

const browser = process.env.AI_BOT_AGENT_BROWSER_PATH;
const spawn = childProcess.spawn;
childProcess.spawn = (command, args, options) => command === browser
  ? spawn(process.execPath, [browser, ...args], options)
  : spawn(command, args, options);
syncBuiltinESMExports();
