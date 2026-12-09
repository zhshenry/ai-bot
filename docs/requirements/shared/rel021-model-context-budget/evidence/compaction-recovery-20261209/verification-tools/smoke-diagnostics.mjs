import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";

const spawn = childProcess.spawn;
childProcess.spawn = function (...args) {
  const child = spawn.apply(this, args);
  if (args[2]?.env?.AI_BOT_LOOPBACK_TRUST === "service") {
    console.log("isolated service-trust process", child.pid);
    child.stdout?.on("data", data => process.stdout.write(data));
    child.stderr?.on("data", data => process.stderr.write(data));
    child.on("error", error => console.error("service-trust spawn error", error));
    child.on("exit", (code, signal) => console.log("service-trust exit", code, signal));
  }
  return child;
};
syncBuiltinESMExports();
