import type { WelinkMailOwner } from "../../shared/welink-mail.ts";
import type { ServerText } from "../../shared/server-text.ts";
import type { McpElicitation } from "../gmail-mcp.ts";

/** `startupMs` replaces every command server's startup budget (mcpStartupMs, agentsStartupMs), `hostComputerMs` hostComputerStartupMs. `notice` hears, for the person,
 * that this computer's tools did not start, worded once per `conversation`. With `background` and the agents server, setup
 * waits only for the built-ins a turn acts through (agents, a computer, the browser); the rest are listed by `join` once
 * started. `onSettled` hears each server's name once it has listed its tools or failed. */
export interface ChatToolMountOptions {
  automaticCheckin?: (server: string, tool: string) => boolean;
  readingHeadroom?: () => number;
  nativeOfficeInteractive?: boolean;
  nativeOfficeOwner?: WelinkMailOwner;
  elicit?: McpElicitation;
  startupMs?: number;
  hostComputerMs?: number;
  conversation?: string;
  notice?: (line: { message: string; text: ServerText }) => void;
  background?: boolean;
  quickRemoteDirectory?: boolean;
  onSettled?: (server: string) => void;
}
