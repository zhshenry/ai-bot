

import { userError, type UserError } from "../user-errors.ts";
import type { AppConfig } from "../config.ts";
import { deciderCredential } from "../included-services.ts";
import { helpersOn, jevAccount, type HelperAccount } from "./accounts.ts";
import { jevBackend } from "./jev.ts";
import { appendDeciderLog, stateHash } from "./log.ts";
import { KEY_CHECK_QUESTION, KEY_CHECK_STATE, relayAccepts, relaySeam } from "./relay.ts";
import type { Answers, AskOptions, BackendResult, ChoiceAnswer, ChoiceQuestion, DeciderFailure, DeciderJob, DeciderQuestion, DeciderResult, DeciderSeam, ScoreAnswer, YesNoAnswer } from "./types.ts";
import { DECIDER_JOBS } from "./types.ts";

export { DECIDER_JOBS } from "./types.ts";

export const DEFAULT_DECIDER_TIMEOUT_MS = 1_500;
export const KEY_CHECK_TIMEOUT_MS = 10_000;
const MIN_TIMEOUT_MS = 50;
const MAX_TIMEOUT_MS = 30_000;

type DeciderConfig = NonNullable<AppConfig["decider"]>;

export function deciderAccount(cfg: AppConfig, seam?: DeciderSeam): HelperAccount | null {
  const account = jevAccount(cfg);
  return account && !(account.included && seam && !relaySeam(seam)) ? account : null;
}

export function deciderConfigured(cfg: AppConfig): boolean {
  return Boolean(deciderAccount(cfg));
}

export function deciderIncludedHere(): boolean {
  return deciderCredential(undefined, undefined)?.included === true;
}

export function deciderEnabled(cfg: AppConfig): boolean {
  return helpersOn(cfg, deciderAccount(cfg));
}

/** Absent means on. */
export function deciderJobOn(cfg: AppConfig, job: DeciderJob): boolean {
  return job === "roomRouting" && cfg.decider?.jobs?.roomRouting !== false;
}

export function deciderReady(cfg: AppConfig, job: DeciderJob): boolean {
  return deciderEnabled(cfg) && deciderJobOn(cfg, job) && Boolean(deciderAccount(cfg, job));
}

export function describeDecider(cfg: AppConfig) {
  return {
    provider: "jev" as const, model: cfg.decider?.model || "jev-latest", baseUrl: cfg.decider?.baseUrl || "https://api.typesafe.ai",
    configured: Boolean(deciderAccount(cfg)), enabled: deciderEnabled(cfg), jobs: { roomRouting: deciderJobOn(cfg, "roomRouting") },
  };
}

export function deciderSavePatch(patch: Partial<DeciderConfig>, current: DeciderConfig | undefined): { ok: true; patch: Partial<DeciderConfig> } | ({ ok: false } & UserError) {
  const allowed = new Set(["enabled", "provider", "key", "model", "baseUrl", "jobs"]);
  if (Object.keys(patch).some(key => !allowed.has(key)) || (patch.provider && patch.provider !== "jev" && patch.provider !== "off")) return { ok: false, ...userError("serverError.decider.jevOnly") };
  if (patch.baseUrl !== undefined && patch.baseUrl.trim() !== (current?.baseUrl?.trim() || "https://api.typesafe.ai") && !patch.key?.trim()) return { ok: false, ...userError("serverError.decider.keyRequired") };
  const next = { ...patch, ...(patch.key !== undefined ? { key: patch.key.trim() } : {}), ...(patch.jobs ? { jobs: { ...current?.jobs, ...patch.jobs } } : {}) };
  if (next.key) {
    next.provider ??= "jev";
    next.enabled ??= true;
    next.jobs = { ...current?.jobs, roomRouting: true, ...patch.jobs };
  }
  const key = next.key ?? current?.key?.trim();
  if (!key && next.key === "") next.enabled = false;
  if (next.enabled === true && !key) return { ok: false, ...userError("serverError.decider.keyRequired") };
  return { ok: true, patch: next };
}

export interface DeciderKeyCheck { key: string; provider: "jev"; model?: string; baseUrl?: string }
export const DECIDER_KEY_ERROR = { jev: "serverError.decider.jevRejected" } as const;
export const DECIDER_KEY_REJECTED = { jev: "Jev rejected this key. Check it at typesafe.ai and paste it again." };

export function deciderPatchKey(patch: Partial<DeciderConfig>, current: DeciderConfig | undefined): { provider: "jev"; check: DeciderKeyCheck } | null {
  const key = patch.key?.trim();
  return key ? { provider: "jev", check: { key, provider: "jev", model: patch.model ?? current?.model ?? "jev-latest", baseUrl: patch.baseUrl ?? current?.baseUrl ?? "https://api.typesafe.ai" } } : null;
}

function checkAccount(cfg: AppConfig, input: Partial<DeciderKeyCheck>): HelperAccount | null {
  if (input.provider && input.provider !== "jev") return null;
  return jevAccount(input.key?.trim() && input.baseUrl ? { ...cfg, decider: { ...cfg.decider, baseUrl: input.baseUrl } } : cfg, input.key?.trim());
}

export interface DeciderDeps {
  config(): AppConfig;
  fetch?: typeof fetch;
  dataDir?: string;
  now?: () => number;
}

export interface Decider {
  ask<Qs extends Record<string, DeciderQuestion>>(
    seam: DeciderSeam,
    state: unknown,
    questions: Qs,
    options?: AskOptions,
  ): Promise<DeciderResult<Answers<Qs>>>;
  choose<K extends string>(
    seam: DeciderSeam,
    state: unknown,
    question: { instructions: string; options: Record<K, string> },
    options?: AskOptions,
  ): Promise<DeciderResult<ChoiceAnswer<K>>>;
  score(
    seam: DeciderSeam,
    state: unknown,
    question: { instructions: string; levels: string[] },
    options?: AskOptions,
  ): Promise<DeciderResult<ScoreAnswer>>;
  yesNo(seam: DeciderSeam, state: unknown, instructions: string, options?: AskOptions): Promise<DeciderResult<YesNoAnswer>>;
  /** One tiny yes/no call, whatever the switches say: the Settings Test button and the check on save. */
  testKey(input?: Partial<DeciderKeyCheck>, options?: AskOptions): Promise<DeciderResult<YesNoAnswer>>;
}

const isJob = (seam: DeciderSeam): seam is DeciderJob => (DECIDER_JOBS as readonly string[]).includes(seam);

export function createDecider(deps: DeciderDeps): Decider {
  const fetchImpl = deps.fetch ?? fetch;
  const now = deps.now ?? (() => performance.now());

  function gate(cfg: AppConfig, seam: DeciderSeam): DeciderFailure | null {
    if (cfg.decider?.provider === "off") return "disabled";
    if (seam === "keyCheck") return null;
    if (!deciderConfigured(cfg)) return cfg.decider?.enabled === true ? "no_key" : "disabled";
    if (!deciderEnabled(cfg)) return "disabled";
    if (isJob(seam) && !deciderJobOn(cfg, seam)) return "job_off";
    if (!deciderAccount(cfg, seam)) return "no_key";
    return null;
  }

  async function call<Qs extends Record<string, DeciderQuestion>>(
    seam: DeciderSeam,
    account: HelperAccount,
    request: { model?: string; state: unknown; questions: Qs },
    options: AskOptions,
  ): Promise<DeciderResult<Answers<Qs>>> {
    const provider = account.provider;
    const backend = jevBackend;
    if (options.signal?.aborted) return { ok: false, provider, reason: "cancelled" };
    const timeoutMs = Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, options.timeoutMs ?? DEFAULT_DECIDER_TIMEOUT_MS));
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    options.signal?.addEventListener("abort", onAbort, { once: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The race, not only the abort, bounds the call: a body that stalls after its headers must not hold a turn.
    const timedOut = new Promise<BackendResult>((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve({ ok: false, reason: "timeout" });
      }, timeoutMs);
    });
    const started = now();
    let outcome: BackendResult;
    try {
      const decided = Promise.resolve()
        .then(() => backend.decide({
          key: account.token,
          baseUrl: account.api,
          ...(options.careful ? { careful: true } : {}),
          ...(account.included ? { relaySeam: seam } : {}),
          ...request,
          signal: controller.signal,
          fetch: fetchImpl,
        }))
        .catch((): BackendResult => ({ ok: false, reason: "malformed" }));
      outcome = await Promise.race([decided, timedOut]);
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
    }
    const latencyMs = Math.max(0, Math.round(now() - started));
    if (!outcome.ok && outcome.reason !== "timeout" && options.signal?.aborted) outcome = { ok: false, reason: "cancelled" };
    if (deps.dataDir) {
      const first = outcome.ok ? Object.values(outcome.answers).find((answer) => answer.type === "choice") as ChoiceAnswer | undefined : undefined;
      const model = request.model ?? (outcome.ok ? outcome.model : undefined);
      appendDeciderLog(deps.dataDir, {
        at: new Date().toISOString(),
        seam,
        provider,
        ...(model && provider !== "jev" ? { model } : {}),
        ok: outcome.ok,
        ...(!outcome.ok ? { reason: outcome.reason, ...(outcome.status ? { status: outcome.status } : {}) } : {}),
        ...(first ? { choice: first.choice } : {}),
        pTop: first?.pTop ?? null,
        margin: first?.margin ?? null,
        latencyMs,
        ...(outcome.ok && outcome.inputTokens !== undefined ? { inputTokens: outcome.inputTokens } : {}),
        stateHash: stateHash(request.state),
      });
    }
    if (!outcome.ok) return { ok: false, provider, reason: outcome.reason, ...(outcome.status ? { status: outcome.status } : {}), latencyMs };
    return {
      ok: true,
      provider,
      answers: outcome.answers as Answers<Qs>,
      latencyMs,
      ...(outcome.inputTokens !== undefined ? { inputTokens: outcome.inputTokens } : {}),
      ...(outcome.model ? { model: outcome.model } : {}),
    };
  }

  const modelRequest = (cfg: AppConfig, _account: HelperAccount, input: { model?: string } = {}) => ({ model: input.model?.trim() || cfg.decider?.model || "jev-latest" });

  async function ask<Qs extends Record<string, DeciderQuestion>>(
    seam: DeciderSeam,
    state: unknown,
    questions: Qs,
    options: AskOptions = {},
  ): Promise<DeciderResult<Answers<Qs>>> {
    try {
      const cfg = deps.config();
      const refused = gate(cfg, seam);
      if (refused) return { ok: false, reason: refused };
      const account = deciderAccount(cfg, seam)!;
      // Through the included token, only the exact requests the relay takes.
      if (account.included && !relayAccepts(seam, state, questions)) return { ok: false, reason: "misconfigured" };
      return await call(seam, account, { ...modelRequest(cfg, account), state, questions }, options);
    } catch {
      return { ok: false, reason: "malformed" };
    }
  }

  const single = <A>(result: DeciderResult<{ answer: A }>): DeciderResult<A> =>
    result.ok ? { ...result, answers: result.answers.answer } : result;

  return {
    ask,
    async choose<K extends string>(
      seam: DeciderSeam,
      state: unknown,
      question: { instructions: string; options: Record<K, string> },
      options?: AskOptions,
    ): Promise<DeciderResult<ChoiceAnswer<K>>> {
      const asked: { answer: ChoiceQuestion<K> } = { answer: { type: "choice", instructions: question.instructions, options: question.options } };
      return single(await ask(seam, state, asked, options)) as DeciderResult<ChoiceAnswer<K>>;
    },
    async score(seam, state, question, options) {
      return single(await ask(seam, state, { answer: { type: "score", instructions: question.instructions, levels: question.levels } }, options));
    },
    async yesNo(seam, state, instructions, options) {
      return single(await ask(seam, state, { answer: { type: "yesno", instructions } }, options));
    },
    async testKey(input = {}, options = {}) {
      try {
        const cfg = deps.config();
        const account = checkAccount(cfg, input);
        if (!account) return { ok: false, reason: "no_key" };
        const questions = { answer: { type: "yesno" as const, instructions: KEY_CHECK_QUESTION } };
        if (account.included && !relayAccepts("keyCheck", KEY_CHECK_STATE, questions)) return { ok: false, reason: "misconfigured" };
        return single(await call("keyCheck", account, { ...modelRequest(cfg, account, input), state: KEY_CHECK_STATE, questions }, { timeoutMs: KEY_CHECK_TIMEOUT_MS, ...options }));
      } catch {
        return { ok: false, reason: "malformed" };
      }
    },
  };
}
