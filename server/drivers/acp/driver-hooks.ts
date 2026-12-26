import type { ServerText } from "../../../shared/server-text.ts";
import type { DeviceSignIn } from "../device-auth.ts";
import type { AcpBrowserSignInSpec } from "./browser-auth.ts";
import type { AcpBackgroundWork } from "./background-work.ts";
import type { LogSignal } from "./quiet-status.ts";
import type { AppliedConfig } from "./applied-config.ts";
import type { StderrFailure } from "./harness-failure.ts";
import type { AcpSteerSupport } from "./steer.ts";
import type { AcpModelSelection } from "./session-model-controls.ts";
import type { AcpSessionModes } from "./session-modes.ts";
import type { EffortLevel, EngineInstall, ProviderSnapshot, ModelCatalog, ProviderErrorCode, RuntimeEvent } from "../../contracts.ts";
import type { AcpQuestionRequest } from "./question-requests.ts";
import type { AcpSession, AcpTurn } from "./turn-state.ts";
import type { ColdStartCost } from "../session-idle.ts";
import type { AcpMcpServer } from "../turn-mcp.ts";
// What a driver may ask of the shared ACP runtime beyond its protocol answers. Only a driver that sets one of these
// changes behaviour.
import type { ChildProcess } from "node:child_process";

import type { SendTurnInput } from "../../contracts.ts";
import type { AcpHost } from "./host.ts";

export interface AcpDriverHooks {
  /** Local video, image, audio and PDF files named in the turn text go to the model as `resource_link` blocks
   * the agent reads itself, for an agent whose own file tool returns media as raw bytes (Antigravity). */
  mediaLinks?: boolean;
  /** An agent that asks for a sign-in no turn can give. Its turns fail at once with `loginNote`, its process is closed
   * and `required` is told, instead of the turn waiting on a sign-in nobody sees. Only these say the account is signed
   * out: any other `authenticate` failure fails the turn as an ordinary startup error. */
  signInRequest?: {
    /** Whether a whole stderr line announces the request. */
    stderrLine(line: string): boolean;
    /** Whether a request's error means the same. */
    rpcError(error: unknown, instanceId: string): boolean;
    required(instanceId: string): void;
  };
  /** Whether this instance's agent is never sent `authenticate`, because it answers by opening a browser nobody sees: its
   * turns, background text and model discovery start the session directly, and a session it refuses for want of a sign-in
   * fails as a sign-in request. */
  skipsAuthenticate?(instanceId: string): boolean;
  /** Every agent process the driver starts for turns and background text. */
  processStarted?(child: ChildProcess, instanceId: string): void;
  /** Extra session/new, session/load and session/resume parameters, from the agent's initialize answer. `system` is the
   * session's system prompt when sessionSystemPrompt holds. */
  sessionSetupParams?(initializeResult: unknown, system?: string): Record<string, unknown>;
  /** Whether this instance's agent takes the system prompt through sessionSetupParams instead of in the prompt text, where
   * it would read words of it as the person's commands. A changed system prompt then loads the live session again. */
  sessionSystemPrompt?(initializeResult: unknown, instanceId: string): boolean;
  /** The `clientInfo` of initialize, for an agent that reads it; the app's own name when unset or undefined. */
  clientInfo?(instanceId: string): { name: string; version: string } | undefined;
  /** Whether the driver answers this permission request with "allow" itself, with no card: for an agent that asks
   * about actions the turn's approval level already covers. Never consulted for a question or a never-list command. */
  allowsAlone?(instanceId: string, turn: Pick<SendTurnInput, "approvalMode" | "approvalModeNow" | "cwd" | "ephemeral">,
    toolCall: { kind?: unknown; rawInput?: unknown; locations?: unknown }, nativeConfig?: boolean): boolean;
  /** Called before each session/prompt. The check it returns gets that prompt's result and names the failure the agent
   * reported as an ordinary reply, which then fails the turn. Neither may throw. */
  promptOutcome?(instanceId: string, sessionId: string): Promise<(result: unknown) => Promise<Error | undefined>>;
  /** The failure a turn's thrown error stands for, in the person's words (a usage limit with its reset), or undefined to
   * keep the error as it is. Must not throw. */
  reportedFailure?(error: unknown): Error | undefined;
  /** Gets the last text chunk of a prompt the agent answered with end_turn. When the agent sent a failed model call as
   * that chunk instead of failing the prompt, returns the failure in its words, which fails the turn as a thrown one
   * does; the text before the chunk stays the reply. Null for any other chunk. */
  replyFailure?(chunk: string): string | null;
  /** initialize's own `_meta` (beside clientCapabilities' vendor `_meta`), for an agent that reads who its client is there. */
  initializeMeta?: Record<string, unknown>;
  /** session/cancel's `_meta`, for an agent that reads how its turn was stopped there. */
  cancelMeta?: Record<string, unknown>;
  /** An agent that also ends each prompt with a notification of its own, which may come before the prompt's reply or
   * without it. */
  promptCompletion?: AcpPromptCompletion;
  /** For an agent that can leave session/load unanswered after replaying the history: how long the replay must go quiet
   * before the load counts as done. Undefined waits for the answer. */
  loadReplayQuietMs?(turn: SendTurnInput): number | undefined;
  /** The part of spawnArgs a running process must match for a turn to reuse it. What it leaves out, configureSession
   * changes inside the live session, throwing LiveSwitchRefused when the agent refuses; a reused session then restarts. */
  spawnContractArgs?(config: AcpConfig, turn: SendTurnInput): string[];
}

/** How an agent names the end of a prompt outside its session/prompt reply. */
export interface AcpPromptCompletion {
  /** `_meta` each session/prompt carries, so the agent names that prompt when it ends. */
  meta(promptId: string): Record<string, unknown>;
  /** The prompt a notification ends (its session, and its id or null when it names none) and its answer in a session/prompt
   * reply's shape; null for any other notification. */
  read(msg: { method?: unknown; params?: unknown }): { sessionId: string; promptId: string | null; result: { stopReason: string; error?: string } } | null;
}

/** configureSession could not change a running session's model or effort in place. */
export class LiveSwitchRefused extends Error {}

const MAX_LINE_CHARS = 64 * 1024;

export class SignInRequests {
  readonly #asked = new WeakSet<AcpHost>();
  readonly #support: AcpDriverHooks & { loginNote: string };
  readonly #instanceId: string;

  constructor(support: AcpDriverHooks & { loginNote: string }, instanceId: string) {
    this.#support = support;
    this.#instanceId = instanceId;
  }

  #error(): Error {
    return Object.assign(new Error(this.#support.loginNote), { acpSignInRequired: true });
  }

  watch(host: AcpHost): void {
    this.#support.processStarted?.(host.child, this.#instanceId);
    const request = this.#support.signInRequest;
    if (!request) return;
    let partial = "";
    host.child.stderr.on("data", (chunk: string | Buffer) => {
      const lines = (partial + String(chunk)).split("\n");
      partial = lines.pop() ?? "";
      if (partial.length > MAX_LINE_CHARS) partial = "";
      if (this.#asked.has(host) || !lines.some((line) => request.stderrLine(line.replace(/\r$/u, "")))) return;
      this.#asked.add(host);
      host.draining = true;
      request.required(this.#instanceId);
      for (const link of host.links) link.failAll(this.#error());
    });
  }

  /** A rejection for any further request to a process that asked; null for every other process. */
  refused(host: AcpHost): Promise<never> | null {
    return this.#asked.has(host) ? Promise.reject(this.#error()) : null;
  }

  is(error: unknown): boolean {
    return (error as { acpSignInRequired?: unknown } | null)?.acpSignInRequired === true;
  }

  /** The sign-in failure `error` stands for, or null when it is some other failure. */
  asked(error: unknown): Error | null {
    if (this.is(error)) return error as Error;
    if (!this.#support.signInRequest?.rpcError(error, this.#instanceId)) return null;
    this.#support.signInRequest.required(this.#instanceId);
    return this.#error();
  }

  authenticateFailed(error: unknown, authFailure: "fail" | "fail-request" | "continue"): Error | null {
    const asked = this.asked(error);
    if (asked) return asked;
    if (authFailure === "continue") return null;
    if (!this.#support.signInRequest) return new Error(this.#support.loginNote);
    return error instanceof Error ? error : new Error(String(error));
  }
}

export interface AcpConfig {
  cli: string; fullAuto: boolean; workspace?: string;
  /** Custom ACP only: the agent advertises a `steer` command and answers `/steer <text>` during a turn as Hermes does. */ steer?: boolean;
}

export interface AcpVendorNotificationContext {
  session: AcpSession;
  current: AcpTurn | null;
  emit: (event: RuntimeEvent) => void;
  base: (turnId: string) => Pick<RuntimeEvent, "eventId" | "provider" | "threadId" | "turnId" | "createdAt">;
}

/** Per-CLI specifics plugged into the shared ACP runtime; `askTool` is the native tool `questionRequests` come from. */
export interface AcpSupport extends AcpDriverHooks {
  questionRequests?: Readonly<Record<string, AcpQuestionRequest>>; askTool?: string;
  /** Advertises `clientCapabilities.elicitation = { form: {} }` on initialize and routes `elicitation/create` to the unified question card. */
  elicitationForm?: boolean;
  /** Identifies decision/clarification permission requests that must always render as a question card and never auto-approve. */
  isDecisionRequest?(toolCall: Record<string, any>, params: Record<string, any>): boolean;
  vendorNotification?(msg: { method?: unknown; params?: unknown }, context: AcpVendorNotificationContext): void;
  /** Observe live extensions embedded in `session/update` before standard ACP handling. */
  observeSessionUpdate?: AcpSupport["vendorNotification"];
  /** Verified native catalog parameters, applied before both new and restored sessions. */
  toolScopeSessionParams?(turn: SendTurnInput, initializeResult: unknown, hasMcp: boolean,
    context: { config: AcpConfig; env: Record<string, string | undefined>; cwd: string }): Record<string, unknown>;
  /** Existing native restrictions also participate in scoped session reuse. */
  toolScopeCacheKey?(context: { config: AcpConfig; env: Record<string, string | undefined>; cwd: string }): string;
  driverKind: string;
  displayName: string; /** What this CLI's own `--version` looks like: any other answer is another program behind the CLI path. */ cliVersion?: RegExp;
  /** The oldest Node.js the CLI runs on: an exit before its reply on an older one names both versions. */ minNodeVersion?: string;
  /** Omit for subscription CLIs. Custom-only CLIs have no first-party cloud catalog. */
  access?: "subscription" | "custom";
  models: ModelCatalog;
  /** Effort levels the CLI accepts, ascending; omit when it has none. Static because describe()
   * runs before any session exists. */
  effortLevels?: readonly EffortLevel[];
  /** Discover and select opaque model variants through ACP config options. */
  modelVariants?: boolean;
  /** Default CLI binary name if the instance config doesn't override it. */
  defaultCli: string;
  /** Optional live model catalog; a failed lookup keeps the last usable one. `config` lets a support ask the binary it will
   *  spawn, not whatever is on PATH; `fresh` is the person's Refresh; `allowEnv`, the instance's own keys for the bot box. */
  resolveModels?(
    environment: Record<string, string | undefined>,
    config: AcpConfig,
    instanceId: string, fresh?: boolean, allowEnv?: readonly string[], nativeConfig?: boolean,
  ): ModelCatalog | Promise<ModelCatalog>;
  /** Some managed agents are not probed at app startup; their Refresh is the only lookup. */
  resolveModelsOnCreate?: boolean;
  /** Native-protocol log label, e.g. "grok.acp". */
  nativeSource: string;
  /** Whether models behind this CLI can consume a referenced image. */
  images?: boolean;
  /** Narrow compatibility exception for a CLI with verified native image
   * transport but a defective initialize capability (never a path fallback). */
  acceptsUnadvertisedImages?(initializeResult: unknown): boolean;
  /** Message shown when the CLI is present but not signed in. */
  loginNote: string;
  /** How a user installs this harness's CLI; surfaced by the setup UI. */
  install?: EngineInstall;
  /** Sign-ins from the app, run with the turns' binary and environment: the CLI's own device-code login (`grok login
   * --device-auth`, confirmed by isAuthenticated), or its ACP `authenticate` with the engine opening the browser (browser-auth.ts). */
  deviceSignIn?: DeviceSignIn; browserSignIn?: AcpBrowserSignInSpec;
  /** CLI argv AFTER the binary name to enter ACP stdio mode. */
  spawnArgs(config: AcpConfig, turn: SendTurnInput): string[];
  /** Arguments for a history client that must stay separate from a shared live backend. */
  nativeHistoryArgs?(args: string[]): string[];
  /** Provider credential variables this ACP child is allowed to inherit. */
  credentialEnv?: readonly string[];
  /** Select the model through a session config option instead of argv (opencode's ACP subcommand
   *  takes no -m). The agent must confirm it before the prompt. */
  selectModel?: AcpModelSelection;
  /** With `selectModel`: the model a turn runs when it asked for none or for one this session does
   * not offer; null keeps the strict behaviour. */
  fallbackModel?(sessionConfig: unknown, catalogDefault: string): string | null;
  /** Env var the runtime reads its new-session default model from, set at spawn so session/new runs
   * it. The runtime takes any id unchecked, so it is set only for a model this account offered. Not
   * part of the spawn contract. */
  sessionModelEnv?: string;
  /** Spawn-contract state outside the env that a running process never re-reads (OpenCode's auth.json). */
  spawnFingerprint?(env: Record<string, string | undefined>, config: AcpConfig): string;
  /** The approval mode is applied per turn by configureSession, which must throw unless the runtime
   * confirms it; an approval change never respawns the process. */
  sessionScopedApproval?: boolean;
  /** False when this engine cannot run memory upkeep's one-shot text call cleanly; oneShotFolder holds a one-shot's folder. */
  backgroundText?: false; oneShotFolder?(): Promise<string>; oneShotModel?(model: string, env: Record<string, string | undefined>, models: ModelCatalog): string | undefined; /** Work the agent goes on with after its turn: ended at Stop and when it wakes a turn between ours. */ backgroundWork?: AcpBackgroundWork;
  /** Mutate the child env in place. `instanceEnvironment` tells a key put there on purpose from one
   *  riding along in the server's own env. */
  transformEnv?(
    env: Record<string, string | undefined>,
    config: AcpConfig,
    instanceId: string,
    instanceEnvironment: Readonly<Record<string, string>>,
    nativeConfig?: boolean,
  ): void;
  /** Resolve a managed or account-scoped executable just before use. */
  resolveCommand?(
    env: Record<string, string | undefined>,
    config: AcpConfig,
    instanceId: string,
  ): Promise<{ command: string; args?: string[]; env?: Record<string, string | undefined>; ro?: readonly string[] }>;
  /** Snapshot override for agents whose binary has no conventional --version. */
  snapshot?(
    env: Record<string, string | undefined>,
    config: AcpConfig,
    instanceId: string,
  ): Promise<ProviderSnapshot>;
  /** A cold start of this engine takes tens of seconds: where memory allows, its idle process is kept longer (session-idle.ts). */
  coldStartCost?: ColdStartCost;
  /** A turn the saved model list serves goes ahead while the startup read runs (startup-refresh.ts). */
  modelListStandsIn?: boolean;
  /** Lines on the agent's stderr after which its process cannot run a turn (harness-failure.ts). */
  stderrFailure?: StderrFailure;
  /** How long session/new and session/resume (or load) may go unanswered on a live process; initialize keeps its own limit. */
  sessionSetupTimeoutMs?: number;
  /** Google Antigravity resumes through session/resume, not session/load. */
  resumeMethod?: "load" | "resume";
  /** Some agents acknowledge a live load without applying new MCP credentials. */
  restartOnMcpChange?: boolean; /** The turn's MCP servers come from launcher-owned configuration, not ACP session parameters. */ mcpServersFromLaunch?: boolean;
  /** How the agent takes a person's message into its running turn; without it a message sent mid-turn waits for the next. */
  steer?: AcpSteerSupport;
  /** hermes-agent 0.22.4 re-sends a streamed reply whole under its messageId, as its `💭` reasoning block, a blank line,
   * then the reply; that chunk is dropped instead of appended. */
  resendsReasoningReply?: boolean;
  /** Threads with the same spawn contract run their sessions in one process (OpenCode 1.19: about 100 MB a session
   * instead of about 450 MB a process), up to SHARED_SESSIONS_MAX. */
  shareProcess?: boolean; /** mistral-vibe 3.1.2 loads its live session as a second open copy, and both stream every reply. */ closeBeforeLiveLoad?: boolean;
  /** Route workspace file access through ACP so edits retain approval cards. */
  clientFileSystem?: boolean;
  /** Additional server-owned directories this turn may read; writes remain confined to cwd. */
  clientReadRoots?(turn: SendTurnInput): readonly string[];
  /** Sent as `clientCapabilities._meta` on initialize, where agents read vendor capabilities. */
  clientCapabilitiesMeta?: Record<string, unknown>;
  /** Made once per process: rewrites a session/update before the turn reads it, or drops it by returning null. */
  updateFilter?(): (update: Record<string, any>) => Record<string, any> | null; /** Rewrites a session/request_permission's params (its options and tool call) before the card is built. */ permissionRequest?(params: Record<string, any>): Record<string, any>;
  /** AI Bot's own MCP servers as this server's endpoints, no process each: always, or in each session whose agent's `initialize` says it reaches MCP servers by URL. */
  ownMcpOverHttp?: boolean | "advertised";
  /** How many tools the agent lists of its own beside the MCP servers', counted against a provider's tool limit. */
  engineTools?: number;
  /** The agent's own debug log, read while a prompt is quiet: a new line proves it alive and `parse`
   * picks what to tell the person. Null when this process keeps none. A `shared` log holds every session's
   * and process's lines, so its lines prove nothing about this turn and only `parse` reads them. */
  statusLog?: {
    path(env: Record<string, string | undefined>, sessionId: string): string | null;
    parse(line: string, sessionId: string): LogSignal | null;
    shared?: true;
  };
  /** Bound provider-native tool payloads before writing diagnostic logs. */
  sanitizeToolPayload?: boolean;
  /** Mutate the child env once the turn model is known; catalog refresh and snapshot see only `transformEnv`. */
  applyTurnEnv?(
    env: Record<string, string | undefined>,
    ctx: { model?: string; requestedModel?: string; fullAuto: boolean; botId?: string; cwd: string; toolScope?: SendTurnInput["toolScope"]; threadId: string; mcpServers: AcpMcpServer[]; nativeConfig?: boolean },
  ): void;
  /** The authenticate methodId from initialize's authMethods; null skips authenticate. */
  pickAuthMethod(authMethods: Array<{ id?: string }>, env: Record<string, string | undefined>): string | null;
  /** "fail": abort if auth is missing/errors (subscription CLIs).
   * "fail-request": cached API credentials need no method, but a requested
   * OAuth login must succeed. "continue": proceed on an ambient login. */
  authFailure: "fail" | "fail-request" | "continue";
  /** Whether this CLI can run a turn (env carries the merged config). */
  isAuthenticated(
    env: Record<string, string | undefined>,
    config: AcpConfig,
    instanceId: string, allowEnv?: readonly string[],
  ): boolean | Promise<boolean>;
  /** Refuse a first-party cloud turn before spawning when snapshot auth is
   * false. Local injected models deliberately bypass this subscription gate. */
  requireAuthenticationBeforeSpawn?: boolean;
  /** Classify provider-native failures without coupling the core to messages. */
  classifyError?(error: unknown): ProviderErrorCode | undefined;
  /** A session/prompt error saying the agent never reached its model; startup recovery then holds the ACK for it. */
  promptUnreachedModel?(error: unknown): boolean;
  /** How far a usage limit the engine reports reaches: its whole account, or one allowance its models share (OpenCode's free models), with the models that allowance holds. */ limitFacts?(text: string, model?: string): { limit: "engine" | "model"; limitModels?: string[] };
  /** Plain words for an account failure (bad key, no credit, a used-up
   * quota, no subscription) in place of the provider's raw RPC text. */
  describeAccountError?(code: AccountErrorCode, model?: string): string;
  accountErrorText?(code: AccountErrorCode): ServerText | undefined;
  /** Compose the session/prompt text. Default prepends the persona. */
  buildPromptText?(turn: SendTurnInput): string;
  /** Rewrite a picker id (`omlx::model`) into the CLI-native id before spawn and session/select. */
  resolveTurnModel?(model: string | undefined, env: Record<string, string | undefined>, catalog: ModelCatalog): string | undefined;
  /** Map a saved selection onto the live session's catalog (a retired model id), once session/new or load answers. */
  normalizeSessionSelection?(turn: SendTurnInput, offeredModels: readonly string[], catalog: ModelCatalog): SendTurnInput;
  /** Per-session settings between session/new (or load) and the first prompt. Some CLIs ignore argv
   * and take the model/mode over the wire (droid); a throw fails the turn rather than run another model. */
  configureSession?(ctx: {
    request: (method: string, params: unknown, timeoutMs?: number) => Promise<any>;
    sessionId: string; instanceId: string; agentVersion?: string; nativeConfig?: boolean;
    env: Record<string, string | undefined>;
    config: AcpConfig;
    turn: SendTurnInput;
    /** The session's advertised models, verbatim: some CLIs name ACP model ids differently from
     * their argv slugs (Cursor answers `default[]` for the CLI's `auto`). */
    sessionModels: Array<{ modelId?: string; name?: string }>;
    /** Last model acknowledged by session/new/load/set_model, preserved for pooled turns. */
    currentModelId?: string; sessionModes?: AcpSessionModes; expectMode?: (modeId: string) => void;
    /** The session's effort, and where a live change to it is recorded. */ currentEffort?: EffortLevel; effortApplied?(effort: EffortLevel | undefined): void;
    /** What this live session last confirmed per config option; absent for a one-shot session. */ applied?: AppliedConfig;
    /** session/new's or session/load's `configOptions`, verbatim. */
    configOptions: Array<{ id?: unknown; currentValue?: unknown }>;
    /** Tell the person the session runs another model than the one picked. */
    notice: (message: string) => void;
  }): Promise<void>;
}

/** Failures fixed on the provider account, not by retrying; the reporting process stays pooled. */
export type AccountErrorCode = Extract<ProviderErrorCode,
  "invalid_credentials" | "inactive_subscription" | "insufficient_funds" | "quota_or_region_restriction">;
