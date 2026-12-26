import type { AnyProviderDriver } from "../contracts.ts";
import { ClaudeDriver } from "./claude.ts";
import { CodexDriver } from "./codex.ts";
import { GrokAgentDriver } from "./acp/grok.ts";
import { CursorAgentDriver } from "./acp/cursor.ts";
import { PiDriver } from "./pi.ts";
import { DeepSeekAgentDriver } from "./acp/deepseek.ts";
import { HermesAgentDriver } from "./acp/hermes.ts";
import { TraeCnDriver } from "./acp/trae-cn.ts";
import { QoderCnDriver } from "./acp/qoder-cn.ts";
import { CodeBuddyDriver } from "./acp/codebuddy.ts";
import { OpenAICompatDriver } from "./openai-compat.ts";
import { PiAgentDriver } from "./pi-agent.ts";

export const BUILT_IN_DRIVERS: readonly AnyProviderDriver[] = [
  ClaudeDriver, CodexDriver, GrokAgentDriver, CursorAgentDriver,
  PiDriver, DeepSeekAgentDriver, HermesAgentDriver, TraeCnDriver, QoderCnDriver, CodeBuddyDriver,
];

export const PROVIDER_DRIVERS: readonly AnyProviderDriver[] = [...BUILT_IN_DRIVERS, OpenAICompatDriver, PiAgentDriver];
