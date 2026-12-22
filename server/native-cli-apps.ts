import { localConnectorAllows, localConnectorGuard } from "./desktop-apps/connector.ts";
import { trackConnectorWork } from "./connector-packages/activity.ts";
import { isNativeConnection, NATIVE_APPS } from "../shared/native-cli.ts";
import { delegatedStorageRefusal } from "./internal-storage-guard.ts";
import { isAbsolute } from "node:path";
import { realpathSync, statSync } from "node:fs";
import type { AnyProviderDriver, DriverCreateInput, InstanceConfigMap, RuntimeEvent, SendTurnInput } from "./contracts.ts";
import type { ChatToolResult } from "./drivers/chat-mcp-tools.ts";
import { createNativeCliInstance } from "./native-cli-provider.ts";
import { nativeAppPrograms } from "./native-apps.ts";
import { sharedHome, renameCodexConversation, assertCodexConversationIdle, codexNativeModels, withCodexConversationRpc, codexBindings, codexConversationSource, lockCodexConversation, readCodexConversations, setCodexBinding, type CodexConversation, type CodexConversationQuery } from "./codex-conversations.ts";
import { assertNativeConversation, lockNativeConversation, nativeBindings, nativeConversationSource, setNativeBinding, type NativeConversation, type NativeConversationQuery } from "./native-conversations.ts";
import { readNativeFiles } from "./native-conversation-files.ts";
import { nativeCliConfig } from "./native-cli-config.ts";
import { nativeCliEnvironment } from "./native-cli-environment.ts";
import { controlGrokCli } from "./grok-cli-control.ts";
import { controlHermesCli } from "./hermes-cli-control.ts";
import { assertDshHostNotAttached, controlLiveCli } from "./native-live-control.ts";
import { assertPiSessionIdle } from "./pi-session-occupancy.ts";
import { readDshConversations } from "./dsh-conversations.ts";
import { claudeControlHome, controlClaudeCli, controlCodexCli, isCliSessionRead, permitsCliSessionAction, type CliControl, type CliControlApproval, type CodexTarget } from "./native-cli-control.ts";

type Request = Extract<RuntimeEvent, { type: "request.opened" }>;
export type NativeCliActivity = (Extract<RuntimeEvent, { type: "item.started" | "item.completed" }> & { itemType: "tool"; itemId: string }) | Extract<RuntimeEvent, { type: "runtime.notice" | "runtime.error" }>;
export interface NativeCliApps {
  captureSource?(id: string): (() => boolean) | undefined;
  list(): Array<{ id: string; name: string; canCreateConversation?: boolean }>;
  conversations?(query: CodexConversationQuery, parent: SendTurnInput, signal: AbortSignal, observe?: boolean): Promise<ChatToolResult & { boundCwd?: string }>;
  control?(query: CliControl, parent: SendTurnInput, signal: AbortSignal, approve: CliControlApproval, observe?: boolean, expected?: CodexTarget): Promise<ChatToolResult>;
  run(id: string, task: string, parent: SendTurnInput, signal: AbortSignal,
    answer: (request: Request) => Promise<{ behavior: "allow" | "deny" | "answer"; message?: string }>,
    settled?: (request: Extract<RuntimeEvent, { type: "request.resolved" }>) => void,
    activity?: (event: NativeCliActivity) => void, conversation?: { threadId?: string; boundCwd?: string; create?: true; projectPath?: string; model?: string; effort?: string }): Promise<ChatToolResult>;
}

function assertProject(thread: { id: string; cwd: string }, threadId?: string, cwd?: string) {
  if (thread.id !== threadId || cwd !== undefined && thread.cwd !== cwd) {
    throw new Error("The conversation or project changed. Verify the project, unbind the old conversation and bind it again before continuing.");
  }
}

export function createNativeCliApps(configs: () => InstanceConfigMap, driverFor: (kind: string) => AnyProviderDriver | undefined, desktopApps?: () => NativeCliApps | undefined): NativeCliApps {
  const connected = (id: string) => {
    const definition = NATIVE_APPS.find(cli => cli.instanceId === id);
    if (!definition) throw new Error("Choose a registered CLI application and provide its task.");
    const entry = configs()[id], driver = entry && driverFor(entry.driver);
    if (!localConnectorAllows(id, "session") || !entry || entry.cliConnected !== true || entry.enabled === false || !driver || entry.driver !== definition.driverKind || !isNativeConnection(entry.driver, entry.config)) throw new Error("This CLI application is not connected. Connect it in Apps before delegating work.");
    const input = { instanceId: id, displayName: definition.name, environment: entry.environment ?? {}, enabled: true,
      nativeConfig: true, config: driver.decodeConfig(entry.config) } as DriverCreateInput<{ cli: string }>;
    input.config = { ...input.config, cli: nativeAppPrograms(definition, input.config.cli, input.environment)[0] ?? "" };
    return { definition, driver, input };
  };
  const capture = (id: string, input: DriverCreateInput<{ cli: string }>) => {
    const valid = localConnectorGuard(id, "session");
    const environment = JSON.stringify(input.environment);
    const program = input.config.cli;
    let revoked = false;
    return (eventType?: RuntimeEvent["type"]) => {
      if (revoked || !valid()) return false;
      if (eventType === "content.delta") return true;
      try {
        const current = connected(id).input;
        revoked = current.config.cli !== program || JSON.stringify(current.environment) !== environment;
      } catch { revoked = true; }
      return !revoked;
    };
  };
  const codex = (id: string, parent: SendTurnInput) => {
    if (parent.guestConfined || !parent.botId) throw new Error("Codex conversations require a local Bot identity outside a confined guest turn.");
    const connection = connected(id);
    if (connection.definition.driverKind !== "codex") throw new Error("Existing conversation management is available for Codex CLI and Codex Desktop only.");
    return { ...connection, source: codexConversationSource(connection.input.environment), botId: parent.botId };
  };
  const native = async (id: string, parent: SendTurnInput, signal: AbortSignal, query?: NativeConversationQuery) => {
    if (parent.guestConfined || !parent.botId) throw new Error("Native conversations require a local Bot identity outside a confined guest turn.");
    const { definition, driver, input } = connected(id);
    const instance = await createNativeCliInstance(input, driver, driverFor);
    try {
      const home = instance.nativeConfig?.().directory;
      if (!home) throw new Error("This engine does not expose its native history directory.");
      const source = nativeConversationSource(home);
      const history = !query ? undefined : definition.driverKind === "claudeAgent" || definition.driverKind === "piAgent"
        ? readNativeFiles(definition.driverKind, home, query, signal)
        : definition.driverKind === "deepseekAgent" ? await readDshConversations(input.config.cli, input.environment, home, query, signal)
          ?? (instance.nativeConversations ? await instance.nativeConversations(query, signal) : undefined)
        : instance.nativeConversations ? await instance.nativeConversations(query, signal)
          : (() => { throw new Error("This engine does not expose native conversation queries."); })();
      return { source, history };
    } finally { await instance.dispose(); }
  };
  const apps: Required<NativeCliApps> = {
    captureSource: id => NATIVE_APPS.some(app => app.instanceId === id) ? capture(id, connected(id).input) : undefined,
    list: () => NATIVE_APPS.filter((cli) => {
      const entry = configs()[cli.instanceId];
      return localConnectorAllows(cli.instanceId, "session") && entry?.cliConnected === true && entry.enabled !== false && entry.driver === cli.driverKind && isNativeConnection(entry.driver, entry.config) && driverFor(entry.driver);
    }).map(({ instanceId, name }) => ({ id: instanceId, name })).concat(desktopApps?.()?.list() ?? []),
    async control(query, parent, signal, requestApproval, observe, expected) {
      const valid = localConnectorGuard(query.application, "session");
      const approve: CliControlApproval = async preview => valid() && await requestApproval(preview) && valid();
      if (parent.guestConfined || !parent.botId || !permitsCliSessionAction(parent.toolScope, query.application, query.action)) throw new Error("This Bot does not have permission for this session action.");
      const desktop = desktopApps?.();
      if (desktop?.list().some(app => app.id === query.application) && desktop.control) return desktop.control(query, parent, signal, approve);
      const { input } = connected(query.application);
      if (!input.config.cli) throw new Error("The connected CLI executable could not be found.");
      const current = () => {
        signal.throwIfAborted();
        if (!valid()) throw new Error("The selected connection changed before dispatch.");
        const connection = connected(query.application).input;
        if (input.config.cli !== connection.config.cli || JSON.stringify(input.environment) !== JSON.stringify(connection.environment)) throw new Error("The CLI connection changed. Select the target again.");
        return connection.environment;
      };
      const base = { cli: input.config.cli, environment: input.environment, signal };
      let result: Record<string, unknown>;
      if ((query.application === "codex" || query.application === "codex-desktop") && query.action === "rename") {
        const source = codexConversationSource(current()), botId = parent.botId;
        const assertCurrent = () => {
          if (codexConversationSource(current()) !== source) throw new Error("Codex source changed. Select the conversation again.");
        };
        const unlock = lockCodexConversation(source, query.threadId);
        try {
          const prior = await readCodexConversations(base.cli, base.environment, { action: "inspect", threadId: query.threadId }, signal) as CodexConversation;
          if (prior.ephemeral) throw new Error("Cannot rename a temporary Codex conversation.");
          assertCurrent();
          if (!await approve({ ...query, previousTitle: prior.title, projectPath: prior.cwd })) return { ok: false, text: "Rename declined." };
          assertCurrent();
          result = await renameCodexConversation(base.cli, base.environment, prior, query.title, signal, assertCurrent);
          if (result.status === "renamed" && codexBindings(botId, query.application, source).some(t => t.id === prior.id && t.cwd === prior.cwd)) {
            setCodexBinding(botId, query.application, source, { ...prior, title: query.title }, true);
          }
        } finally { unlock(); }
      } else if ((query.application === "codex-desktop" || query.application === "codex") && query.action === "status") {
        const source = codexConversationSource(input.environment);
        const assertCurrent = () => {
          if (codexConversationSource(current()) !== source) throw new Error("Codex source changed. Select the conversation again.");
        };
        const live = query.application === "codex" && sharedHome(input.environment)
          ? await controlCodexCli({ ...base, assertCurrent }, query, undefined, approve, observe) : undefined;
        assertCurrent();
        result = live && "activeTurnId" in live && live.status !== "notLoaded" ? live
          : await readCodexConversations(base.cli, base.environment, { action: "status", threadId: query.threadId }, signal, observe);
        assertCurrent();
      } else if (query.application === "codex" && query.action !== "rename") {
        const source = codexConversationSource(input.environment), botId = parent.botId;
        const existing = isCliSessionRead(query.action) ? undefined : codexBindings(botId, query.application, source).find(thread => thread.id === query.threadId);
        const bound = isCliSessionRead(query.action) ? undefined : existing
          ?? await readCodexConversations(input.config.cli, input.environment, { action: "inspect", threadId: query.threadId }, signal) as CodexConversation;
        const assertCurrent = () => {
          if (codexConversationSource(current()) !== source || existing && !codexBindings(botId, query.application, source).some(thread => thread.id === existing.id && thread.cwd === existing.cwd)) {
            throw new Error("The Codex source or selected conversation changed. Read the original conversation again.");
          }
        };
        result = await controlCodexCli({ ...base, assertCurrent }, query, bound, approve, observe, expected);
      } else if (query.application === "grok" || query.application === "cursor" || query.application === "hermes" || query.application === "pi" || query.application === "deepseek") {
        const instance = await createNativeCliInstance(input, driverFor(connected(query.application).definition.driverKind)!, driverFor);
        try {
          const home = instance.nativeConfig?.().directory;
          const kind = query.application === "hermes" ? "hermesAgent" : query.application === "pi" ? "piAgent" : query.application === "deepseek" ? "deepseekAgent" : "grokAgent";
          if (!home || nativeConversationSource(home) !== nativeConversationSource(nativeCliConfig(kind, nativeCliEnvironment(input.environment)).directory)) throw new Error("This source does not expose the selected shared-session profile. Check its CLI version.");
          const source = nativeConversationSource(home);
          const assertCurrent = () => {
            if (nativeConversationSource(nativeCliConfig(kind, nativeCliEnvironment(current())).directory) !== source
              || JSON.stringify(input.environment) !== JSON.stringify(connected(query.application).input.environment)) throw new Error("The CLI connection or profile changed. Read the original source again.");
          };
          result = await (query.application === "pi" || query.application === "deepseek" ? controlLiveCli({ ...base, home, assertCurrent }, query, approve)
            : query.application === "hermes" ? controlHermesCli({ ...base, home, assertCurrent }, query, approve)
            : controlGrokCli({ ...base, home, assertCurrent }, query, approve));
          if (result.status === "renamed" || result.status === "deleted") {
            const threadId = result.threadId;
            const bound = nativeBindings(parent.botId, query.application, source).find(thread => thread.id === threadId);
            if (bound) setNativeBinding(parent.botId, query.application, source, { ...bound,
              ...(result.status === "renamed" && typeof result.title === "string" ? { title: result.title } : {}) }, result.status !== "deleted");
          }
        } finally { await instance.dispose(); }
      } else if (query.application === "claude") {
        const home = claudeControlHome(input.environment), profile = nativeConversationSource(home);
        const assertCurrent = () => {
          if (nativeConversationSource(claudeControlHome(current())) !== profile) throw new Error("The Claude Code profile changed. List its background sessions again.");
        };
        result = await controlClaudeCli({ ...base, assertCurrent }, query, home, approve);
      } else throw new Error("Choose a supported CLI session control.");
      return { ok: !("status" in result) || result.status !== "unverified", text: JSON.stringify(result) };
    },
    async conversations(query, parent, signal, observe) {
      const desktop = desktopApps?.();
      if (query.action === "models") {
        if (query.application === "codeai-desktop" && desktop?.list().some(app => app.id === query.application)) return desktop.conversations!(query, parent, signal);
        const { input, source } = codex(query.application, parent);
        const models = await withCodexConversationRpc(input.config.cli, input.environment, signal, codexNativeModels);
        if (codex(query.application, parent).source !== source) throw new Error("Codex connection changed. Refresh the model catalog.");
        return { ok: true, text: JSON.stringify({ models, scope: "Connected Codex catalog. Account access and target provider support are not guaranteed." }) };
      }
      if (desktop?.list().some(app => app.id === query.application)) return desktop.conversations!(query, parent, signal);
      const valid = localConnectorGuard(query.application, "session");
      if (connected(query.application).definition.driverKind !== "codex") {
        const { source } = await native(query.application, parent, signal);
        const botId = parent.botId!;
        if (query.action === "bindings") return { ok: true, text: JSON.stringify({ threads: nativeBindings(botId, query.application, source) }) };
        if (query.action === "unbind") {
          const thread = nativeBindings(botId, query.application, source).find(thread => thread.id === query.threadId);
          if (!thread) throw new Error("This native conversation is not bound to this Bot.");
          setNativeBinding(botId, query.application, source, thread, false);
          return { ok: true, text: JSON.stringify({ unbound: thread.id }) };
        }
        const read = await native(query.application, parent, signal, { ...query, action: query.action === "bind" ? "inspect" : query.action });
        signal.throwIfAborted();
        if (read.source !== source) throw new Error("The native history source changed. List conversations again.");
        if (query.action === "bind") {
          const thread = read.history?.thread;
          if (!thread) throw new Error("The engine did not return the selected native conversation.");
          assertNativeConversation(thread);
          if (connected(query.application).definition.driverKind === "piAgent") {
            const input = connected(query.application).input;
            await assertPiSessionIdle(input.config.cli, nativeCliEnvironment(input.environment), signal);
          }
          if (!valid()) throw new Error("The selected source changed before binding.");
          assertProject(thread, query.threadId, nativeBindings(botId, query.application, source).find(entry => entry.id === query.threadId)?.cwd);
          setNativeBinding(botId, query.application, source, thread, true);
          return { ok: true, boundCwd: thread.cwd, text: JSON.stringify({ bound: thread }) };
        }
        return { ok: true, text: JSON.stringify(read.history) };
      }
      const { input, source, botId } = codex(query.application, parent);
      signal.throwIfAborted();
      let data: unknown;
      if (query.action === "bindings") data = { threads: codexBindings(botId, query.application, source) };
      else if (query.action === "unbind") {
        const bound = codexBindings(botId, query.application, source).find(thread => thread.id === query.threadId);
        if (!bound) throw new Error("This Codex conversation is not bound to this Bot.");
        setCodexBinding(botId, query.application, source, bound, false);
        data = { unbound: bound.id };
      } else {
        data = await readCodexConversations(input.config.cli, input.environment, { ...query, action: query.action === "bind" ? "inspect" : query.action }, signal, observe);
        signal.throwIfAborted();
        if (codex(query.application, parent).source !== source) throw new Error("The Codex history source changed. List conversations again.");
        if (query.action === "bind") {
          const thread = data as CodexConversation;
          assertCodexConversationIdle(thread, parent.onCodexDispatch);
          if (codex(query.application, parent).source !== source) throw new Error("The Codex history source changed. List conversations again before binding.");
          if (!valid()) throw new Error("The selected source changed before binding.");
          assertProject(thread, query.threadId, codexBindings(botId, query.application, source).find(entry => entry.id === query.threadId)?.cwd);
          setCodexBinding(botId, query.application, source, thread, true);
          return { ok: true, boundCwd: thread.cwd, text: JSON.stringify({ bound: thread }) };
        }
      }
      return { ok: true, text: JSON.stringify(data) };
    },
    async run(id, task, parent, signal, answer, settled, activity, conversation) {
      const selection = conversation && (conversation.model !== undefined || conversation.effort !== undefined)
        ? { model: conversation.model, effort: conversation.effort } : undefined;
      if (selection && (id !== "codex" && id !== "codex-desktop" && id !== "codeai-desktop" || !conversation?.create && !conversation?.threadId)) throw new Error("Choose a new or existing Codex or CodeAI conversation to specify model or effort.");
      const desktop = desktopApps?.();
      if (desktop?.list().some(app => app.id === id)) return desktop.run(id, task, parent, signal, answer, settled, activity, conversation);
      if (parent.guestConfined) throw new Error("CLI applications cannot run in a confined guest turn.");
      if (!task.trim()) throw new Error("Choose a registered CLI application and provide its task.");
      const { definition, driver, input } = connected(id);
      const valid = capture(id, input);
      const creating = conversation?.create === true;
      if (creating && conversation.threadId || conversation?.projectPath && !creating) throw new Error("Choose either a new native conversation or a bound existing conversation.");
      let project: string | undefined;
      if (creating) {
        if (!conversation.projectPath || !isAbsolute(conversation.projectPath) || !statSync(conversation.projectPath).isDirectory()) throw new Error("Choose an existing absolute project directory for the new native conversation.");
        project = realpathSync(conversation.projectPath);
      }
      const environmentBefore = JSON.stringify(input.environment);
      signal.throwIfAborted();
      let nativeThread: CodexConversation | undefined, otherThread: NativeConversation | undefined, nativeSource: string | undefined, unlock = () => {};
      const boundProject = (source: string, threadId: string, cwd?: string) => {
        const isCodex = definition.driverKind === "codex";
        const bound = (isCodex ? codexBindings : nativeBindings)(parent.botId!, id, source).find(thread => thread.id === threadId);
        if (!bound) throw new Error(`Bind this exact ${isCodex ? "Codex" : "native"} conversation to this Bot before continuing it.`);
        assertProject(bound, threadId, cwd);
        return bound.cwd;
      };
      if (conversation?.threadId && definition.driverKind !== "codex") {
        const { source } = await native(id, parent, signal);
        const cwd = boundProject(source, conversation.threadId, conversation.boundCwd);
        unlock = lockNativeConversation(source, conversation.threadId);
        try {
          const read = await native(id, parent, signal, { application: id, action: "inspect", threadId: conversation.threadId });
          signal.throwIfAborted();
          if (read.source !== source || !read.history?.thread) throw new Error("The native source or binding changed before continuation.");
          assertProject(read.history.thread, conversation.threadId, cwd);
          otherThread = read.history.thread; assertNativeConversation(otherThread); nativeSource = source;
          if (definition.driverKind === "deepseekAgent") await assertDshHostNotAttached({ cli: input.config.cli, environment: input.environment, signal,
            home: nativeCliConfig("deepseekAgent", nativeCliEnvironment(input.environment)).directory,
            assertCurrent() {
              const current = connected(id).input;
              if (current.config.cli !== input.config.cli || JSON.stringify(current.environment) !== environmentBefore) throw new Error("The DSH connection changed before continuation.");
            } }, otherThread.id);
        } catch (error) { unlock(); throw error; }
      } else if (conversation?.threadId) {
        const { source } = codex(id, parent);
        nativeSource = source;
        const cwd = boundProject(source, conversation.threadId, conversation.boundCwd);
        unlock = lockCodexConversation(source, conversation.threadId, parent.onCodexDispatch);
        try {
          nativeThread = await readCodexConversations(input.config.cli, input.environment, { action: "inspect", threadId: conversation.threadId }, signal);
          signal.throwIfAborted();
          assertCodexConversationIdle(nativeThread!, parent.onCodexDispatch);
          assertProject(nativeThread!, conversation.threadId, cwd);
          if (codex(id, parent).source !== source) throw new Error("The Codex source or binding changed before continuation. Bind the conversation again.");
        } catch (error) { unlock(); throw error; }
      }
      const instance = await createNativeCliInstance(input, driver, driverFor).catch(error => { unlock(); throw error; });
      const threadId = crypto.randomUUID();
      let unsubscribe = () => {}, output = "", notice = "", invalidNativeSession = false, createdSession: string | undefined;
      let selectedModel: string | undefined;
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
          if (event.threadId !== threadId || invalidNativeSession) return;
          if (event.type === "turn.completed") { resolve(event); return; }
          if (!valid(event.type)) {
            if (event.type === "request.opened" && event.requestId) {
              void instance.adapter.respondToRequest(threadId, event.requestId, { behavior: "deny" }).catch(abort);
            }
            return;
          }
          if (selection && event.type === "session.started") selectedModel = event.model ?? undefined;
          if (creating && event.type === "session.started") {
            if (!event.sessionId || createdSession && createdSession !== event.sessionId) { invalidNativeSession = true; notice = "The engine did not confirm one persistent native session. Check native history; no replacement will be created."; abort(); return; }
            createdSession = event.sessionId;
          }
          const expectedSession = nativeThread?.id ?? otherThread?.id;
          if (event.type === "session.started" && expectedSession && event.sessionId !== expectedSession) {
            invalidNativeSession = true;
            notice = "The engine opened a different native conversation. The task was stopped; check the original history before retrying.";
            abort(); return;
          }
          if (event.type === "session.started" && event.sessionId && parent.onNativeExecution) {
            const steer = instance.adapter.steer?.bind(instance.adapter);
            parent.onNativeExecution(event.sessionId, steer ? text => valid() && !signal.aborted ? steer(threadId, text) : Promise.resolve("refused") : undefined);
          }
          if ((event.type === "item.started" || event.type === "item.completed") && event.itemType === "tool" && event.itemId) activity?.(event as NativeCliActivity);
          if (event.type === "content.delta" && event.streamKind === "assistant_text") output = `${output}${event.delta}`.slice(-64_000);
          if (event.type === "runtime.notice" || event.type === "runtime.error") { notice = event.message;activity?.(event); }
          if (event.type === "request.resolved") settled?.(event);
          if (event.type === "request.opened" && event.requestId) {
            const requestId = event.requestId;
            void answer({ ...event, ...(event.command ? { command: { ...event.command, providerInstanceId: id } } : {}) })
              .then(decision => instance.adapter.respondToRequest(threadId, requestId, valid() ? decision : { behavior: "deny" })).catch(() => { abort(); });
          }
        });
        signal.addEventListener("abort", abort, { once: true });
        const current = connected(id);
        if (current.input.config.cli !== input.config.cli || (nativeThread && codexConversationSource(current.input.environment) !== nativeSource)) throw new Error("The CLI connection changed before dispatch. Check the selected source and try again.");
        if ((otherThread || creating) && JSON.stringify(current.input.environment) !== environmentBefore) throw new Error("The native connection environment changed before continuation.");
        if (otherThread && (!instance.nativeConfig || nativeConversationSource(instance.nativeConfig().directory) !== nativeSource)) throw new Error("The native history source changed before continuation.");
        const refusal = await delegatedStorageRefusal(task, nativeThread?.cwd ?? otherThread?.cwd ?? project ?? parent.cwd);
        if (refusal) return { ok: false, text: refusal };
        signal.throwIfAborted();
        if (!valid()) throw new Error("This CLI connector is unavailable.");
        if (conversation?.threadId && nativeSource) boundProject(nativeSource, conversation.threadId, nativeThread?.cwd ?? otherThread?.cwd);
        await instance.adapter.sendTurn({ ...parent, codingWatch: undefined, codingJobs: undefined, onNativeExecution: undefined, threadId, text: task, model: undefined, effort: undefined, variant: undefined,
          resumeCursor: undefined, codexNativeSelection: selection, codexExistingThread: undefined, nativeExistingThread: undefined, sessionReset: true, ephemeral: true, startupRecovery: false, engineAdmission: undefined,
          transcript: undefined, recoveryText: undefined, botSettingsFile: undefined,
          integrations: { ...parent.integrations, agents: undefined, hooks: undefined, localComputer: undefined },
          system: `You are the ${definition.name} application called by a Pi Agent. Complete only this delegated task and report actual changes, results, and any unfinished work. The calling Pi Agent owns the conversation and memory. Never access AI Bot memory or routine state via files or commands. Report blocked steps without changing storage.`,
          systemStable: undefined, systemVolatile: undefined, systemRoster: undefined,
          ...(creating ? { ephemeral: false, cwd: project, system: undefined, integrations: undefined, systemStable: undefined, systemVolatile: undefined, systemRoster: undefined } : {}),
          ...(nativeThread ? { resumeCursor: nativeThread.id, sessionReset: false, ephemeral: false, cwd: nativeThread.cwd,
            codexExistingThread: { modelProvider: nativeThread.modelProvider, model: nativeThread.model! }, system: undefined, integrations: undefined } : {}),
          ...(otherThread ? { resumeCursor: otherThread.id, sessionReset: false, ephemeral: false, cwd: otherThread.cwd, model: otherThread.model,
            nativeExistingThread: { id: otherThread.id }, system: undefined, integrations: undefined, toolScope: undefined, mcpFromUserConfig: undefined } : {}),
        });
        if (signal.aborted) await instance.adapter.interruptTurn(threadId);
        const completed = await Promise.race([done, cancellation]);
        const uncertain = () => ({ ok: false, text: JSON.stringify({ application: id, threadId: createdSession ?? conversation?.threadId,
          status: "unverified", instruction: "Source changed after dispatch. Check only the original history. Never resend or switch applications." }) });
        if (!valid()) return uncertain();
        if (completed?.stopReason === "writer_busy") return { ok: false, text: "Codex reported an active writer. No task was sent. Continue in the original client or wait for release. Do not retry or create a replacement." };
        if (!completed) return { ok: false, text: [output, notice, ...(creating && createdSession ? [JSON.stringify({ createdConversation: { id: createdSession, projectPath: project, scope: "native-engine" } })] : []), "The CLI task was interrupted. Check its state before retrying."].filter(Boolean).join("\n\n") };
        const selected = selection && selectedModel ? { configuredModel: selectedModel, requestedEffort: selection.effort } : undefined;
        if (creating) {
          if (!createdSession) return { ok: false, text: [notice, "Native conversation creation or source is unverified. Read native history before retrying; no replacement was created."].filter(Boolean).join("\n") };
          const created = { id: createdSession, application: id, projectPath: project, scope: "native-engine", ...selected };
          let visibility;
          if (definition.driverKind === "codex") {
            const saved = await readCodexConversations(input.config.cli, input.environment, { action: "inspect", threadId: createdSession },
              AbortSignal.any([signal, AbortSignal.timeout(5000)])).catch(() => undefined);
            if (!valid()) return uncertain();
            visibility = { history: saved && !saved.ephemeral && saved.cwd === project ? "verified" : "unverified", desktopSync: "unverified" };
          }
          return { ok: completed.ok && !signal.aborted && !invalidNativeSession, text: JSON.stringify({ createdConversation: { ...created, ...visibility }, result: [output, notice].filter(Boolean).join("\n\n"),
            instruction: visibility ? "Reuse the exact native ID. Execution, saved history and Desktop visibility are independent. Do not claim sidebar refresh or create a replacement." : "This is the engine native session ID. Reuse this ID for continuation. Desktop window visibility depends on that app; no window control is implied." }) };
        }
        return { ok: completed.ok && !signal.aborted, text: [selected && JSON.stringify(selected), output, notice].filter(Boolean).join("\n\n") };
      } finally { signal.removeEventListener("abort", abort);unsubscribe();try { await instance.dispose(); } finally { unlock(); } }
    },
  };
  return {
    ...apps,
    run: (...args) => trackConnectorWork(args[0], apps.run(...args)),
    conversations: (...args) => trackConnectorWork(args[0].application, apps.conversations(...args)),
    control: (...args) => trackConnectorWork(args[0].application, apps.control(...args)),
  };
}
