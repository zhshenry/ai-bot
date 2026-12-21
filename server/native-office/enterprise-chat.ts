import { nativeOfficeApp } from "../../shared/native-office.ts";
import type { WelinkMailOwner } from "../../shared/welink-mail.ts";
import { activeConnector, onConnectorChange } from "../connector-packages/runtime.ts";
import { enterpriseOfficeArgs, officeToolAllowed } from "./enterprise.ts";
import { withWelinkTool } from "./welink-auth.ts";

export function bindOfficeChat(server: { command: string; args: string[] }, owner?: WelinkMailOwner) {
  const id = nativeOfficeApp(server);
  if (id !== "welink" && id !== "weclaw") return;
  const args = enterpriseOfficeArgs(id, server);
  if (!args) throw new Error("Office connector unavailable");
  const instance = activeConnector(id)?.instance;
  const binding = id === "welink" ? { executable: args[2]!, account: args[3]! } : undefined;
  return {
    args, binding,
    watch(signal: AbortSignal, close: () => Promise<void>) {
      const release = onConnectorChange(id, () => { void close().catch(() => {}); });
      signal.addEventListener("abort", release, { once: true });
    },
    call(method: string, params: unknown, signal: AbortSignal, invoke: () => Promise<unknown>, requestId?: string) {
      const current = activeConnector(id);
      const tool = params as { name?: string; arguments?: unknown } | undefined;
      if (current === null || current?.instance !== instance ||
          method === "tools/call" && (!tool?.name || !officeToolAllowed(id, tool.name, tool.arguments)))
        throw new Error("Office connector changed or disabled");
      return withWelinkTool(binding, method, params, signal, invoke, owner, requestId);
    },
  };
}
