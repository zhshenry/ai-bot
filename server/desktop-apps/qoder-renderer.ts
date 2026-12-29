// Qoder CN 0.6.9 exposes these application methods on its native main renderer.
async function qoderRenderer(input: { operation: string; args: Record<string, any>; key: string; version: string; account?: string }, listTitle?: (row: unknown) => string | undefined) {
  const root = globalThis as any, api = root.qoderDesktop, { args, operation } = input;
  const fail = (problem = "protocol") => { throw new Error("AIBOT_PEER_" + problem); };
  if (!api) throw new Error("Qoder's native bridge is still starting.");
  if (!["applicationInvoke", "getAuthState", "getPlatformInfo"].every(name => typeof api?.[name] === "function")) fail();
  const platform = await api.getPlatformInfo(), auth = await api.getAuthState();
  if (typeof platform?.application?.version !== "string") fail();
  if (platform.application.version !== input.version) fail("changed");
  if (["signed-out", "signing-in", "expired", "auth-error"].includes(auth?.status)) fail("login");
  if (auth?.status !== "signed-in") fail();
  const account = auth.user?.id;
  if (typeof account !== "string" || !account.trim()) fail();
  if (input.account && account !== input.account) fail("account");
  const state = root[input.key] ??= { connectionId: crypto.randomUUID(), jobs: new Map() };
  const call = async (method: string, value: Record<string, unknown>) => {
    const result = await api.applicationInvoke({ connectionId: state.connectionId, requestId: crypto.randomUUID(), method, input: value });
    if (result?.ok !== true) fail();
    return result.value;
  };
  const description = await call("system.describe", {}), authority = description?.endpointId;
  if (typeof description?.productId !== "string" || !description.productId || typeof authority !== "string" || !authority) fail();
  const ref = (id: string) => { const value = JSON.parse(id); if (value.authorityEndpointId !== authority || typeof value.sessionId !== "string") fail(); return value; };
  const normalize = (row: any) => {
    if (row?.session?.authorityEndpointId !== authority || !row.session.sessionId) fail();
    return { id: JSON.stringify(row.session), title: listTitle?.(row) ?? row.title, project: row.workingDirectory || row.workspaceDirectory || "", model: row.model, status: row.state, turnId: row.activeTurnId, account, updatedAt: row.updatedAt };
  };
  const summary = async () => {
    const value = await call("chatSessions.readSummary", { session: ref(args.sessionId) });
    const row = normalize(value);
    if (row.id !== args.sessionId) fail();
    if (args.project !== undefined && row.project !== args.project || args.model !== undefined && row.model !== args.model) fail();
    return { row, value };
  };
  if (operation === "probe") return { account, version: input.version, authority };
  if (operation === "campaign") {
    const value = await api.getCampaignStatus(), url = new URL(value.campaignPopupUrl);
    if (url.protocol !== "https:" || !/(^|\.)qoder\.com\.cn$/.test(url.hostname) || url.username || url.password || url.port) fail();
    await api.openCampaignSurface({ campaignUrl: url.href, source: "settings_menu", reopened: false, language: "zh-CN", theme: "light" });
    return { url: url.href };
  }
  if (operation === "release") {
    if (args.jobId) state.jobs.delete(args.jobId);
    else { await api.applicationCloseConnection?.({ connectionId: state.connectionId }); delete root[input.key]; }
    return { released: true };
  }
  if (operation === "list") {
    const value = await call("chatSessions.list", { authorityEndpointId: authority, limit: args.limit ?? 20, ...(args.cursor ? { cursor: args.cursor } : {}) });
    if (!Array.isArray(value?.items)) fail();
    return { threads: value.items.map(normalize), nextCursor: value.nextCursor ?? null };
  }
  if (operation === "create") {
    const value = await call("workspaces.list", { endpointId: authority, state: "active", limit: 50 });
    const matches = value.items?.filter((row: any) => row.source?.kind === "local" && row.rootPaths?.length === 1 && row.rootPaths[0] === args.project);
    if (matches?.length !== 1 || !matches[0].workspaceId) throw new Error("Open this project in Qoder first. Choose an existing native workspace.");
    const catalog = await call("agents.list", { authority: { kind: "current" } });
    const agent = catalog.agents?.find((value: any) => value.agentId === "default" || value.name === "Qoder") ?? (catalog.agents?.length === 1 ? catalog.agents[0] : undefined);
    if (!agent?.agentId) throw new Error("Choose a native agent by creating the first chat in Qoder, then bind it here.");
    const session = { authorityEndpointId: authority, sessionId: crypto.randomUUID() };
    return { sessionId: JSON.stringify(session), project: args.project, workspace: { endpointId: authority, workspaceId: matches[0].workspaceId }, agentId: agent.agentId, newSession: true };
  }
  if (operation === "read") {
    const { row } = await summary();
    const history = await call("chatSessions.readHistory", { session: ref(args.sessionId), limit: args.limit ?? 20, ...(args.cursor ? { beforeCursor: args.cursor } : {}), includeTurnPreviews: true, splitOversizedTurns: true });
    if (!Array.isArray(history?.messages)) fail();
    const selected = history.messages.filter((message: any) => !args.messageId || message.id === args.messageId);
    if (args.messageId && selected.length !== 1) throw new Error("Message not found in this page. Use the same original cursor.");
    const messages = selected.map((message: any) => {
      const text = message.text ?? JSON.stringify(message.content ?? ""), offset = args.textOffset ?? 0;
      return { id: message.id, role: message.role, time: message.createdAt, text: text.slice(offset, offset + 6000), textOffset: offset, totalChars: text.length, nextTextOffset: offset + 6000 < text.length ? offset + 6000 : null };
    });
    return { thread: row, messages, nextCursor: history.hasMoreBefore ? history.beforeCursor : null };
  }
  if (operation === "start") {
    let value: any;
    if (!args.newSession) {
      const current = await summary(); value = current.value;
      if (!["ready", "cold", "interrupted"].includes(value.state) || value.activeTurnId) throw new Error("The original Qoder chat is busy. Finish or explicitly stop it first.");
    }
    if (state.jobs.has(args.jobId)) throw new Error("This message was already dispatched. Read its result.");
    const job = { inputId: args.jobId, session: ref(args.sessionId), turnId: undefined as string | undefined };
    state.jobs.set(args.jobId, job);
    const agentId = args.newSession ? args.agentId : (await call("chatSessions.readControl", { session: job.session })).agentId;
    if (!agentId) throw new Error("The original Qoder agent could not be verified.");
    const receipt = await call("chatSessions.submitRich", { session: job.session, newSession: !!args.newSession, ...(args.newSession ? { workspace: args.workspace } : {}),
      inputId: job.inputId, agentId, inputSource: "peer_control", dispatchMode: "start", prompt: args.message,
      attachments: [], selectedSkillNames: [], selectedPluginIds: [], selectedConnectorIds: [], selectedAgentNames: [], selectedCapabilityCommands: [], referencedChatSessionIds: [] });
    job.turnId = receipt?.turnId;
    return { turnId: job.turnId, accepted: receipt?.inputId === job.inputId };
  }
  const { row } = await summary();
  const control = await call("chatSessions.readControl", { session: ref(args.sessionId), ...(args.jobId ? { inputId: args.jobId } : {}) });
  if (operation === "inspect") return { ...row, turnId: control.activeTurn?.turnId, status: control.runtimeState };
  if (operation === "rename") { await call("chatSessions.rename", { session: ref(args.sessionId), title: args.title, expectedTitle: row.title }); return normalize(await call("chatSessions.readSummary", { session: ref(args.sessionId) })); }
  if (operation === "delete") {
    if (control.activeTurn) throw new Error("Stop the original chat first.");
    const value = await call("chatSessions.delete", { session: ref(args.sessionId) });
    return { deleted: value.state === "deleted", state: value.state };
  }
  if (operation === "cancel") {
    const turnId = args.turnId ?? state.jobs.get(args.jobId)?.turnId;
    if (!turnId || control.activeTurn?.turnId !== turnId) return { requested: false, status: "unverified" };
    const result = await call("chatSessions.interrupt", { session: ref(args.sessionId), expectedTurnId: turnId });
    return { requested: true, status: result.status };
  }
  if (operation === "poll") {
    const job = state.jobs.get(args.jobId), status = control.inputStatus;
    if (!job || status?.inputId !== job.inputId || !job.turnId || status.turnId !== job.turnId) return { phase: "unverified", text: "" };
    const history = await call("chatSessions.readHistory", { session: job.session, limit: 20, includeTurnPreviews: true });
    const messages = (history.messages ?? []).filter((message: any) => message.turnId === job.turnId && message.role === "assistant");
    const text = messages.map((message: any) => message.text ?? "").join("\n").slice(-24000);
    return { phase: ["queued", "starting", "running", "waiting-user"].includes(status.turnStatus) ? "running" : status.turnStatus === "completed" ? "completed" : status.turnStatus, text, turnId: job.turnId,
      nativeApproval: status.turnStatus === "waiting-user" || status.turnStatus === "running" && (control.pendingInteractions?.length ?? 0) > 0 };
  }
  throw new Error("Unsupported Qoder operation.");
}
export const QODER_RENDERER = qoderRenderer.toString();
