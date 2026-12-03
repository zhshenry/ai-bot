import { isNativeConnection, NATIVE_APPS } from "../shared/native-cli.ts";
import type { AnyProviderDriver, DriverCreateInput, InstanceConfigMap, RuntimeEvent, SendTurnInput } from "./contracts.ts";
import type { ChatToolResult } from "./drivers/chat-mcp-tools.ts";
import { withNativeCli } from "./native-cli-provider.ts";
import { nativeAppPrograms } from "./native-apps.ts";

type Request = Extract<RuntimeEvent, { type: "request.opened" }>;
export type NativeCliActivity = (Extract<RuntimeEvent, { type: "item.started" | "item.completed" }> & { itemType: "tool"; itemId: string }) | Extract<RuntimeEvent, { type: "runtime.notice" | "runtime.error" }>;
export interface NativeCliApps {
  list(): Array<{ id: string; name: string }>;
  run(id: string, task: string, parent: SendTurnInput, signal: AbortSignal,
    answer: (request: Request) => Promise<{ behavior: "allow" | "deny" | "answer"; message?: string }>,
    settled?: (request: Extract<RuntimeEvent, { type: "request.resolved" }>) => void,
    activity?: (event: NativeCliActivity) => void): Promise<ChatToolResult>;
}

export function createNativeCliApps(configs: () => InstanceConfigMap, driverFor: (kind: string) => AnyProviderDriver | undefined): NativeCliApps {
  return {
    list: () => NATIVE_APPS.filter((cli) => {
      const entry = configs()[cli.instanceId];
      return entry?.cliConnected === true && entry.enabled !== false && entry.driver === cli.driverKind && isNativeConnection(entry.driver, entry.config) && driverFor(entry.driver);
    }).map(({ instanceId, name }) => ({ id: instanceId, name })),
    async run(id, task, parent, signal, answer, settled, activity) {
      if (parent.guestConfined) throw new Error("CLI applications cannot run in a confined guest turn.");
      const definition = NATIVE_APPS.find((cli) => cli.instanceId === id);
      if (!definition || !task.trim()) throw new Error("Choose a registered CLI application and provide its task.");
      const entry = configs()[id], driver = entry && driverFor(entry.driver);
      if (!entry || entry.cliConnected !== true || entry.enabled === false || !driver || entry.driver !== definition.driverKind || !isNativeConnection(entry.driver, entry.config)) throw new Error("This CLI application is not connected. Connect it in Apps before delegating work.");
      signal.throwIfAborted();
      const input = { instanceId: id, displayName: definition.name, environment: entry.environment ?? {}, enabled: true,
        nativeConfig: true, config: driver.decodeConfig(entry.config) } as DriverCreateInput<{ cli: string }>;
      input.config = { ...input.config, cli: nativeAppPrograms(definition, input.config.cli, input.environment)[0] ?? "" };
      const created = await driver.create(input), instance = withNativeCli(created, input, driver);
      const threadId = crypto.randomUUID();
      let unsubscribe = () => {}, output = "", notice = "";
      let cancelled!: () => void;
      const cancellation = new Promise<null>((resolve) => { cancelled = () => resolve(null); });
      const abort = () => { cancelled();void instance.adapter.interruptTurn(threadId).catch(() => {}); };
      try {
        const state = await instance.snapshot();
        if (state.state !== "available") return { ok: false, text: state.reason ?? `${definition.name} is unavailable. Check its installation and local configuration.` };
        signal.throwIfAborted();
        let resolve!: (event: Extract<RuntimeEvent, { type: "turn.completed" }>) => void;
        const done = new Promise<Extract<RuntimeEvent, { type: "turn.completed" }>>((settle) => { resolve = settle; });
        unsubscribe = instance.adapter.onEvent((event) => {
          if (event.threadId !== threadId) return;
          if ((event.type === "item.started" || event.type === "item.completed") && event.itemType === "tool" && event.itemId) activity?.(event as NativeCliActivity);
          if (event.type === "content.delta" && event.streamKind === "assistant_text") output = `${output}${event.delta}`.slice(-64_000);
          if (event.type === "runtime.notice" || event.type === "runtime.error") { notice = event.message;activity?.(event); }
          if (event.type === "request.resolved") settled?.(event);
          if (event.type === "request.opened" && event.requestId) {
            const requestId = event.requestId;
            void answer({ ...event, ...(event.command ? { command: { ...event.command, providerInstanceId: id } } : {}) }).then((decision) => instance.adapter.respondToRequest(threadId, requestId, decision)).catch(() => { abort(); });
          }
          if (event.type === "turn.completed") resolve(event);
        });
        signal.addEventListener("abort", abort, { once: true });
        await instance.adapter.sendTurn({ ...parent, threadId, text: task, model: undefined, effort: undefined, variant: undefined,
          resumeCursor: undefined, sessionReset: true, ephemeral: true, startupRecovery: false, engineAdmission: undefined,
          transcript: undefined, recoveryText: undefined, botSettingsFile: undefined,
          integrations: { ...parent.integrations, agents: undefined, hooks: undefined },
          system: `You are the ${definition.name} application called by a Pi Agent. Complete only this delegated task and report actual changes, results, and any unfinished work. The calling Pi Agent owns the conversation and memory.`,
          systemStable: undefined, systemVolatile: undefined, systemRoster: undefined,
        });
        if (signal.aborted) await instance.adapter.interruptTurn(threadId);
        const completed = await Promise.race([done, cancellation]);
        if (!completed) return { ok: false, text: [output, "The CLI task was interrupted. Check its state before retrying."].filter(Boolean).join("\n\n") };
        return { ok: completed.ok && !signal.aborted, text: [output, notice].filter(Boolean).join("\n\n") || (completed.ok ? "The CLI task completed without text output." : notice || "The CLI task stopped without a successful result. Check its state before retrying.") };
      } finally { signal.removeEventListener("abort", abort);unsubscribe();await instance.dispose(); }
    },
  };
}
