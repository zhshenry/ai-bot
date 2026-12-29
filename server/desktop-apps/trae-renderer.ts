// TRAE CN 3.4.25 and 3.4.33 expose initialized services through named bundle exports.
async function traeRenderer(input: { operation: string; args: Record<string, any>; key: string; version: string; account?: string }, listTitle?: (row: unknown) => string | undefined) {
  const root = globalThis as any, ipc = root.vscode?.ipcRenderer, { operation, args } = input;
  const fail = (reason = "protocol"): never => { throw new Error(`AIBOT_PEER_${reason}`); };
  if (!/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(input.version)) fail();
  const version = root.vscode?.context?.configuration?.()?.product?.appVersion ?? root._VSCODE_PRODUCT_JSON?.appVersion;
  if (!version || !ipc?.invoke) throw new Error("TRAE native services are still initializing.");
  if (version !== input.version || typeof ipc.invoke !== "function") fail();
  const url = new URL(root.location.href), path = decodeURIComponent(url.pathname), at = path.indexOf("/resources/app/");
  if (at < 0) fail();
  const nativeUrl = new URL(url.href); nativeUrl.pathname = path.slice(0, at) + "/resources/app/node_modules/@byted-icube/ai-modules-chat/dist/index.mjs";
  const load = new Function("url", "return import(url)");
  const module = await load(nativeUrl.href), require = module.__webpack_require__;
  if (typeof require !== "function") fail();
  const state = root[input.key] ??= { jobs: new Map() };
  if (!state.services) {
    let coreModule: any, stores: any;
    if (require.m && typeof require.m === "object") {
      const entries = Object.entries(require.m);
      if (entries.length > 50000) fail();
      const exporting = (source: string, name: string) => new RegExp(`(?:[,{])\\s*["']?${name}["']?\\s*:\\s*(?:\\(\\s*\\)\\s*=>|function\\b)`).test(source);
      const candidates = entries.filter((entry): entry is [string, (...args: any[]) => unknown] => typeof entry[1] === "function").map(([id, factory]) => ({ id, source: Function.prototype.toString.call(factory) }));
      const cores = candidates.filter(entry => exporting(entry.source, "chatSessionService"));
      const domains = candidates.filter(entry => ["userStore", "sessionStore", "streamStore", "streamDomainService"].every(name => exporting(entry.source, name)));
      if (cores.length !== 1 || domains.length !== 1) fail();
      coreModule = require(cores[0].id); stores = require(domains[0].id);
    } else if (input.version === "3.4.25") {
      coreModule = require(86523); stores = require(66204);
    } else fail();
    state.services = { core: coreModule?.chatSessionService, stores };
  }
  const { core, stores } = state.services;
  if (!stores || typeof stores.userStore?.currentUser?.get !== "function") fail();
  const account = stores.userStore.currentUser.get()?.userId;
  if (!account || typeof account !== "string") fail("login");
  if (input.account && account !== input.account) fail("account");
  if (!core || !stores || !["listSessions", "getSession", "getMessages", "stopSession"].every(name => typeof core.chatApi?.[name] === "function")
    || !["refreshSession", "createSession", "readModelSelection", "sendMessage", "renameSession", "deleteSession"].every(name => typeof core[name] === "function")
    || typeof core.projectApi?.listProjects !== "function" || typeof stores.userStore?.currentUser?.get !== "function"
    || typeof stores.sessionStore?.sessionById?.get !== "function" || typeof stores.streamStore?.contextBySessionId?.get !== "function" || typeof stores.streamDomainService?.createUserMessage !== "function") fail();
  const assertProject = () => {
    const workspace = root.vscode.context?.configuration()?.workspace, folder = workspace?.uri ?? workspace?.folderUri;
    const normalize = (path: string) => path.replace(/^\/(?=[a-z]:)/i, "").replaceAll("\\", "/").replace(/\/$/, "").toLowerCase();
    if (folder?.scheme !== "file" || typeof folder.path !== "string" || typeof args.project !== "string" || normalize(folder.path) !== normalize(args.project)) throw new Error("Open this chat's original project in the connected TRAE IDE window before sending. No message was sent.");
  };
  const api = async (name: string, value: Record<string, unknown>) => { const result = await core.chatApi[name](value); if (result?.code !== 0 || !result.data) fail(); return result.data; };
  const normalize = (row: any) => {
    if (row?.user_id && row.user_id !== account || row.env !== "local" || !row.chat_session_id) fail();
    return { id: row.chat_session_id, title: listTitle?.(row) ?? row.title ?? "", project: row.workspace_path || row.main_folder || row.workspace_folders?.[0] || "", model: row.model_name, status: row.status, account, updatedAt: row.updated_at };
  };
  const session = async () => {
    const raw = await api("getSession", { chat_session_id: args.sessionId, env: "local" }), row = normalize(raw);
    if (row.id !== args.sessionId) fail();
    if (args.project !== undefined && row.project !== args.project) fail();
    return { raw, row };
  };
  if (operation === "probe") return { account, version: input.version };
  if (operation === "release") { if (args.jobId) state.jobs.delete(args.jobId); else delete root[input.key]; return { released: true }; }
  if (operation === "checkin-status" || operation === "checkin-claim") {
    const method = operation === "checkin-status" ? "fetchCheckinCreditsStatus" : "claimCheckinCredits";
    const clock = (await ipc.invoke("vscode:sandbox::main-invoke-refreshServerData"))?.serverTimeInfo;
    if (!Number.isFinite(clock?.serverTime) || !Number.isFinite(clock?.lastSyncTime)) throw new Error("Native server clock is unavailable. No claim was sent.");
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(clock.serverTime + Date.now() - clock.lastSyncTime));
    if (operation === "checkin-claim" && args.expectedPeriod !== day) throw new Error("The original daily period ended. Read status again.");
    const response = await ipc.invoke(`vscode:sandbox::main-invoke-${method}`);
    if (response?.status !== 200 || typeof response.data !== "object") fail();
    return { account, period: response.beijingDayKey ?? day, data: { enable: response.data.enable, checked_in: response.data.checked_in, credits: response.data.credits }, confirmed: operation === "checkin-claim" && response.beijingDayKey === day };
  }
  if (operation === "list") {
    const result = await api("listSessions", { page_size: args.limit ?? 20, ...(args.cursor ? { page_token: args.cursor } : {}), env: "local" });
    if (!Array.isArray(result.items)) fail();
    return { threads: result.items.filter((row: any) => row.env === "local" && (!row.user_id || row.user_id === account)).map(normalize), nextCursor: result.next_page_token || null };
  }
  if (operation === "create") {
    assertProject();
    const projects = await core.projectApi.listProjects({ page_size: 100, in_project_kind: ["workspace"] });
    const matches = projects?.data?.items?.filter((project: any) => (!project.user_id || project.user_id === account) && (project.single_root_workspace_folder === args.project || project.workspace_folders?.length === 1 && project.workspace_folders[0] === args.project || project.absolute_path === args.project));
    if (projects?.code !== 0 || matches?.length !== 1) throw new Error("Open this project in TRAE first. Choose an existing native project.");
    const id = await core.createSession({ env: "local", mode: "code", local_project_id: matches[0].project_id, auto_create_project: false });
    if (typeof id !== "string") fail();
    return { sessionId: id };
  }
  const { raw, row } = await session();
  const loadMessages = async () => {
    const result = await api("getMessages", { chat_session_id: args.sessionId, env: "local", page_size: args.limit ?? 20, ...(args.cursor ? { page_token: args.cursor } : {}) });
    if (!Array.isArray(result.items) || result.items.some((message: any) => message.session_id && message.session_id !== args.sessionId)) fail(); return result;
  };
  if (operation === "read") {
    const result = await loadMessages();
    const selected = result.items.filter((message: any) => !args.messageId || message.message_id === args.messageId);
    if (args.messageId && selected.length !== 1) throw new Error("Message not found in this page. Use the same original cursor.");
    const messages = selected.map((message: any) => {
      const text = typeof message.content === "string" ? message.content : JSON.stringify(message.content ?? message.query ?? ""), offset = args.textOffset ?? 0;
      return { id: message.message_id, role: message.role, time: message.created_at, text: text.slice(offset, offset + 6000), textOffset: offset, totalChars: text.length, nextTextOffset: offset + 6000 < text.length ? offset + 6000 : null };
    });
    return { thread: row, messages, nextCursor: result.next_page_token || null };
  }
  if (operation === "start") {
    assertProject();
    if (state.jobs.has(args.jobId)) throw new Error("This message was already dispatched. Read its result.");
    await core.refreshSession(args.sessionId);
    const current = stores.sessionStore.sessionById.get(args.sessionId);
    if (!current || ["running", "waiting", "pending", "creating", "stopping"].includes(current.status) || stores.streamStore.contextBySessionId.get(args.sessionId)) throw new Error("The original TRAE chat is busy. Finish or explicitly stop it first.");
    const model = core.readModelSelection(args.sessionId);
    if (!model.modelName && model.modelSelectionStrategy === undefined) throw new Error("Select a native model in this TRAE chat first.");
    const userMessage = stores.streamDomainService.createUserMessage({ sessionId: args.sessionId, query: [{ type: "text", data: { content: args.message } }], mode: current.mode, env: current.env });
    state.jobs.set(args.jobId, { pending: true });
    const result = await core.sendMessage({ userMessage }, () => stores.userStore.currentUser.get()?.userId === account);
    if (typeof result?.userMessageId !== "string" || result.queued) fail();
    state.jobs.set(args.jobId, { turnId: result.userMessageId, model });
    return { accepted: true, turnId: result.userMessageId };
  }
  const list = await loadMessages(), userMessages = list.items.filter((message: any) => message.role === "user");
  const latest = userMessages.sort((a: any, b: any) => b.message_index - a.message_index)[0];
  if (operation === "inspect") return { ...row, turnId: ["running", "waiting", "pending"].includes(raw.status) ? latest?.message_id : undefined };
  if (operation === "rename") { const ok = await core.renameSession(args.sessionId, args.title); if (!ok) fail(); return normalize(await api("getSession", { chat_session_id: args.sessionId, env: "local" })); }
  if (operation === "delete") { if (["running", "waiting", "pending"].includes(raw.status)) throw new Error("Stop the original TRAE chat first."); return { deleted: await core.deleteSession(args.sessionId) === true }; }
  if (operation === "cancel") {
    const turnId = args.turnId ?? state.jobs.get(args.jobId)?.turnId;
    if (!turnId || latest?.message_id !== turnId) return { requested: false, status: "unverified" };
    const result = await core.chatApi.stopSession({ chat_session_id: args.sessionId, user_message_id: turnId });
    return { requested: result?.code === 0, status: "stop-requested" };
  }
  if (operation === "poll") {
    const job = state.jobs.get(args.jobId);
    if (!job?.turnId) return { phase: "unverified", text: "" };
    const replies = list.items.filter((message: any) => message.role === "assistant" && message.reply_to_message_id === job.turnId);
    const finished = replies.find((message: any) => message.chat_end_time && ["finished", "completed", "failed", "canceled"].includes(message.status));
    const stream = stores.streamStore.contextBySessionId.get(args.sessionId);
    const progress = !finished && stream?.userMessageId === job.turnId ? stream.toolName ?? stream.text : undefined;
    return { phase: finished ? ["finished", "completed"].includes(finished.status) ? "completed" : finished.status : "running", text: replies.map((message: any) => typeof message.content === "string" ? message.content : JSON.stringify(message.content ?? "")).join("\n").slice(-24000), turnId: job.turnId, nativeApproval: !finished && raw.status === "waiting",
      ...(typeof progress === "string" ? { progress: progress.slice(-2000) } : {}) };
  }
  throw new Error("Unsupported TRAE operation.");
}
export const TRAE_RENDERER = traeRenderer.toString();

// TRAE CN 3.4.25 and 3.4.33 open their native IDE through this registered command.
async function openTraeIde() {
  const root = globalThis as any, url = new URL(root.location.href), path = decodeURIComponent(url.pathname), index = path.indexOf("/resources/app/");
  if (index < 0) throw new Error("Unverified native app page.");
  url.pathname = path.slice(0, index) + "/resources/app/out/vs/workbench/workbench.desktop.main.solo-lite-slim.js";
  const load = new Function("url", "return import(url)");
  const module = await load(url.href), instantiation = module.icubeStore.serviceCollection.instantiationService;
  await instantiation.invokeFunction((accessor: any) => accessor.get(module.createDecorator("commandService")).executeCommand("workbench.action.newIDEWindow"));
  return { opened: true };
}
export const TRAE_OPEN_IDE = openTraeIde.toString();
