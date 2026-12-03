import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { waitForExit } from "../../server/testing/cleanup.ts";

export function spawnUi(args: string[] = [], env: NodeJS.ProcessEnv = process.env, fixture: { scripted?: boolean } = {}): ChildProcess {
  const launcher = new URL("./control-ai-bot-ui.ts", import.meta.url).href;
  const bootstrap = `import { launchUi } from ${JSON.stringify(launcher)};
    process.on('message', message => { if (message === 'stop') process.emit('SIGINT'); });
    try { await launchUi(${JSON.stringify(args)}, process.env, process, ${JSON.stringify(fixture)}); } finally { process.disconnect(); }`;
  return spawn(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", bootstrap], {
    cwd: fileURLToPath(new URL("../..", import.meta.url)), env, stdio: ["ignore", "pipe", "pipe", "ipc"], windowsHide: true, detached: process.platform !== "win32",
  });
}

export async function stopUi(child: ChildProcess | undefined): Promise<void> {
  if (child?.connected) child.send("stop");
  await waitForExit(child, { graceMs: 30_000 });
}
