import { homedir } from "node:os";
import { sentinelCommand } from "./service-unit.ts";
import { defaultSentinelOut } from "./sentinel/paths.ts";

export interface ServiceInstallInput {
  action: "install" | "uninstall";
  dataDir: string;
  port: number;
  domain?: string;
  tunnel?: boolean;
  publicUrl?: string;
  lan?: boolean;
  relay?: boolean;
  label?: string;
  sentinel?: boolean;
  /** Defaults to the platform's Sentinel folder. */
  sentinelOut?: string;
  env?: NodeJS.ProcessEnv;
  exists?: (path: string) => boolean;
  /** Whether a bundled CLI knows the sentinel command. */
  hasSentinel?: (script: string) => boolean;
  script: string;
  node: string;
  platform?: NodeJS.Platform;
  home?: string;
  user?: string;
}

export interface ServiceIo {
  log(line: string): void;
  error(line: string): void;
}

export function runServiceCommand(input: ServiceInstallInput, io: ServiceIo): number {
  if ((input.platform ?? process.platform) === "linux") {
    io.error("Linux host support has been retired. Use the Windows version of AI Bot.");
    return 1;
  }
  if (!input.sentinel) {
    io.error("Use Windows Task Scheduler to run ai-bot serve at startup.");
    return 1;
  }
  if (input.action === "uninstall") {
    io.error('To remove the Sentinel schedule, run: schtasks /Delete /TN "AI Bot Sentinel" /F');
    return 1;
  }
  const out = input.sentinelOut ?? defaultSentinelOut(input.dataDir, input.platform ?? process.platform, input.home ?? homedir(), input.env ?? process.env);
  const command = sentinelCommand({ ...input, out }).map((arg) => '\\"' + arg + '\\"').join(" ");
  io.error("Use Windows Task Scheduler to run Sentinel every two minutes:");
  io.error(`  schtasks /Create /SC MINUTE /MO 2 /TN "AI Bot Sentinel" /TR "${command}"`);
  return 1;
}
