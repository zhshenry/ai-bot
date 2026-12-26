export type WorkBuddyBridgeOperation = "probe" | "focus" | "inspect" | "create" | "load" | "rename" | "delete" | "start" | "poll" | "cancel" | "answer" | "release";

// WorkBuddy 5.12.2 and 5.13.1 expose these channels through their original main-page preload.
export const WORKBUDDY_RENDERER = String.raw`async function ({ operation, args, account, key }) {
  const wb = globalThis.__wbInvoke;
  const version = globalThis.workbuddyDesktop?.appVersion;
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version)) throw Error("AIBOT_WORKBUDDY_version");
  if (typeof wb !== "function" || typeof globalThis.__wbEventBridge !== "function") throw Error("AIBOT_WORKBUDDY_protocol");
  const identity = async () => {
    const value = await wb("auth:getAccount", undefined);
    const uid = value?.account?.uid ?? value?.uid;
    if (value == null || value.account === null || uid === "") throw Error("AIBOT_WORKBUDDY_login");
    if (typeof uid !== "string" || !uid.trim()) throw Error("AIBOT_WORKBUDDY_protocol");
    if (account && uid !== account) throw Error("AIBOT_WORKBUDDY_account");
    return { account: uid, version };
  };
  if (operation === "probe") return identity();
  await identity();
  const call = (channel, ...values) => wb(channel, undefined, ...values);
  const jobs = globalThis[key] ??= new Map();
  const view = value => {
    if (!value) throw Error("WorkBuddy chat not found.");
    if (["cloud", "remote"].includes(value.sourceMode) || value.isPlayground || value.isBackgroundAutomation) throw Error("Select a local WorkBuddy project chat.");
    const sessionId = value.sessionId ?? value.id;
    if (args.sessionId && sessionId !== args.sessionId || value.userId !== account || args.project && value.cwd !== args.project) throw Error("WorkBuddy chat identity or project changed.");
    let turnId;
    const history = value.eventHistory ?? [];
    for (let index = history.length - 1; index >= 0; index--) {
      const event = history[index], meta = event?._meta?.["codebuddy.ai"], id = meta?.messageId ?? meta?.userMessageId;
      if (event?.update?.sessionUpdate === "user_message_chunk" && typeof id === "string" && id.trim() && id.length <= 512) { turnId = "message:" + id; break; }
    }
    const tracked = jobs.get(sessionId);
    if (!turnId && tracked?.sessionId === sessionId && tracked.phase === "running") turnId = "aibot:" + tracked.id;
    return { sessionId, project: value.cwd, account: value.userId, status: value.status, processing: value.isProcessing,
      turnId,
      model: typeof (value.config?.model ?? value.model) === "string" ? value.config?.model ?? value.model : undefined, updatedAt: value.updatedAt, activityAt: value.lastBackendActivityAt ?? value.lastActivityAt,
      pendingInput: value.pendingInputKind, activeTools: value.hasActiveToolCalls === true, activeTeam: value.hasActiveTeamMembers === true, title: value.name ?? value.customTitle ?? value.title };
  };
  const inspect = async () => view(await call("session:get", args.sessionId));
  const idle = info => {
    if (info.processing === true || info.pendingInput || info.activeTools || info.activeTeam || info.processing === undefined && !["pending", "completed", "failed", "cancelled", "interrupted", "idle", "error", "stopped"].includes(info.status)) throw Error("WorkBuddy chat is busy or its state is unknown. Finish its current task first.");
  };
  const job = () => {
    const value = jobs.get(args.sessionId);
    if (!value || value.id !== args.jobId || value.sessionId !== args.sessionId) throw Error("WorkBuddy task no longer matches.");
    return value;
  };
  let result;
  if (operation === "inspect" || operation === "focus") result = await inspect();
  else if (operation === "create") result = view(await call("session:create", { cwd: args.project }));
  else if (operation === "load") {
    const before = await inspect(); idle(before);
    await call("session:load", args.sessionId, { cwd: args.project });
    result = await inspect(); idle(result);
    if (before.model && result.model !== before.model) throw Error("WorkBuddy chat model changed while loading.");
  } else if (operation === "rename" || operation === "delete") {
    idle(await inspect());
    result = operation === "rename" ? await call("session:rename", args.sessionId, args.title) : await call("session:delete", args.sessionId);
  } else if (operation === "start") {
    idle(await inspect());
    if (jobs.has(args.sessionId)) throw Error("WorkBuddy task already dispatched. Read its state before retrying.");
    const state = { id: args.jobId, sessionId: args.sessionId, phase: "running", text: "", updates: [], pending: new Map(), overflow: false };
    if (typeof globalThis.__wbEventBridge !== "function") throw Error("WorkBuddy session events are unavailable.");
    state.unsubscribe = globalThis.__wbEventBridge((channel, event) => {
      if (state.phase !== "running") return;
      if (!event || event.sessionId !== state.sessionId || !["session:event", "session:event:" + state.sessionId].includes(channel)) return;
      const clientRequestId = event._meta?.["codebuddy.ai"]?.clientRequestId;
      if (clientRequestId && clientRequestId !== state.id) return;
      const update = event.update;
      if (["agent_message_chunk", "assistant_message_chunk"].includes(update?.sessionUpdate) && update.content?.type === "text") {
        state.text = (state.text + update.content.text).slice(-64000);
      }
      if (["tool_call", "tool_call_update"].includes(update?.sessionUpdate) && typeof update.toolCallId === "string") {
        if (state.updates.length >= 100) state.updates.shift();
        state.updates.push({ type: update.sessionUpdate, id: update.toolCallId.slice(0, 256),
          title: String(update.title || update.kind || "WorkBuddy").slice(0, 256), status: String(update.status ?? "").slice(0, 50) });
      }
      if (["permissionRequest", "questionRequest"].includes(event.type)) {
        const requestId = event.requestId ?? event.toolCallId;
        if (typeof requestId !== "string" || requestId.length > 512 || state.pending.size >= 100) { state.overflow = true; return; }
        const request = event.request;
        if (JSON.stringify(request).length > 64000) { state.overflow = true; return; }
        state.pending.set(requestId, { requestId, type: event.type, request });
      }
      if (event.type === "permissionResolved") state.pending.delete(event.requestId);
    });
    jobs.set(args.sessionId, state);
    Promise.resolve().then(async () => { await identity(); return call("session:sendMessage", args.sessionId, [{ type: "text", text: args.message }], {
      "codebuddy.ai": { requestId: args.jobId, clientRequestId: args.jobId, emitSyntheticUserPromptLive: true }
    }); }).then(value => { state.phase = "completed"; state.reason = value?.stopReason; state.pending.clear(); state.unsubscribe?.(); }, error => {
      state.phase = "failed"; state.error = String(error?.message ?? error).slice(0, 2000); state.pending.clear(); state.unsubscribe?.();
    });
    result = { jobId: state.id, sessionId: state.sessionId, phase: state.phase };
  } else if (operation === "poll") {
    const state = job();
    result = { jobId: state.id, sessionId: state.sessionId, phase: state.phase, text: state.text, reason: state.reason,
      error: state.error, overflow: state.overflow, pending: [...state.pending.values()], current: await inspect(), updates: state.updates.splice(0) };
  } else if (operation === "cancel") {
    if (args.jobId) { const state = job(); if (state.phase !== "running") return { requested: false, current: await inspect() }; }
    const current = await inspect();
    if (args.turnId !== undefined && current.turnId !== args.turnId) throw Error("WorkBuddy active task changed. Check its status again.");
    if (current.processing === false && !current.pendingInput && !current.activeTools && !current.activeTeam) return { requested: false, current };
    await call("session:cancel", args.sessionId);
    result = { requested: true, current: await inspect() };
  } else if (operation === "answer") {
    const state = job(), pending = state.pending.get(args.requestId);
    if (state.phase !== "running" || !pending) throw Error("WorkBuddy input request expired.");
    if (pending.type === "questionRequest") {
      result = await call(args.allow ? "session:answerQuestion" : "session:cancelQuestion", args.sessionId, args.requestId, args.allow ? args.answer : "Declined in AI Bot");
    } else if (args.allow) {
      const choice = pending.request?.options?.find(option => option.kind === (args.always === true ? "allow_always" : "allow_once"));
      if (!choice) throw Error("WorkBuddy does not offer approval for this one action.");
      result = await call("session:resolvePermission", args.sessionId, args.requestId, choice.optionId);
    } else result = await call("session:rejectPermission", args.sessionId, args.requestId, "Declined in AI Bot");
    if (result === false) throw Error("WorkBuddy input request is no longer pending.");
    state.pending.delete(args.requestId);
  } else if (operation === "release") {
    if (!jobs.has(args.sessionId)) return { released: true };
    const state = job(); state.unsubscribe?.(); jobs.delete(args.sessionId); if (!jobs.size) delete globalThis[key]; result = { released: true };
  } else throw Error("Unsupported WorkBuddy operation.");
  await identity();
  return result ?? null;
}`;
