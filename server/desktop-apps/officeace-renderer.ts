// OfficeAce 1.11.0 proxies /api on its desktop origin. Keep the native login entirely in that window.
async function officeAceRenderer(input: { operation: string; args: Record<string, any>; officeOrigin: string; version: string; account?: string }) {
  const root = globalThis as any, { args, operation } = input;
  function fail(reason = "protocol"): never { throw new Error("AIBOT_PEER_" + reason); }
  if (operation === "probe" && (root.location.href === "about:blank" || root.document?.readyState === "loading")) throw new Error("Window loading");
  if (input.version !== "1.11.0" || root.desktopBridge?.platform !== "win32" || typeof root.desktopBridge.invoke !== "function") fail();
  const origin = root.location.origin;
  if (input.officeOrigin !== origin || !/^https?:\/\/127\.0\.0\.1:\d+$/.test(origin)) fail();
  const call = async (path: string, method = "GET", body?: unknown) => {
    if (root.location.origin !== origin) fail("changed");
    const result = await root.fetch(origin + "/api/" + path, {
      method, mode: "same-origin", credentials: "same-origin", redirect: "error", cache: "no-store",
      signal: root.AbortSignal.timeout(12000),
      ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
    if (result.status === 401 || result.status === 403) fail("login");
    if (!result.ok || !result.headers.get("content-type")?.includes("application/json")) fail();
    return result.json();
  };
  if (operation === "release") return {};
  const identity = await call("islogin");
  const account = identity.userId;
  if (identity.islogin !== true || identity.needsReauth || typeof account !== "string" || !account.trim() || account.length > 256) fail("login");
  if (input.account && account !== input.account) fail("account");
  if (operation === "probe") return { account, version: input.version };
  const id = (x: unknown) => typeof x === "string" && /^[\w-]{1,100}$/.test(x) && !x.startsWith("cloud-");
  const cloud = (row: any) => row.executionLocation === "cloud" && row.cloudRuntime === "officeace"
    && id(row.cloudChatId) && row.id === "cloud-" + row.cloudChatId;
  const owned = (row: any) => row && row.createdBy === account && !row.deletedAt && (cloud(row)
    || id(row.id) && !row.cloudRuntime && !row.cloudChatId && (!row.executionLocation || row.executionLocation === "local"));
  const summary = (row: any) => {
    if (!owned(row)) fail("account");
    return { id: row.id, title: String(row.title ?? "").slice(0, 300), account,
      project: cloud(row) ? "cloud" : String(row.projectPath ?? "default"), readOnly: cloud(row),
      ...(typeof row.preferredModel === "string" ? { model: row.preferredModel.slice(0, 200) } : {}),
      updatedAt: row.lastActiveAt ?? row.updatedAt, status: "unknown" };
  };
  const limit = Math.min(20, Math.max(1, args.limit ?? 20));
  if (operation === "list") {
    const result = await call("threads");
    if (!Array.isArray(result.threads)) fail();
    const threads = result.threads.filter(owned);
    const start = args.cursor ? threads.findIndex((row: any) => row.id === args.cursor) + 1 : 0;
    if (args.cursor && !start) fail("changed");
    const rows = threads.slice(start, start + limit).map(summary);
    return { threads: rows, complete: false, cloudCoverage: "as-returned-by-desktop", ...(start + limit < threads.length ? { nextCursor: rows.at(-1).id } : {}) };
  }
  if (operation === "create") {
    if (!args.project || args.project === "default") fail();
    const created = await call("threads", "POST", { projectPath: args.project });
    if (!id(created.id)) fail();
    const row = summary(await call("threads/" + created.id));
    if (row.id !== created.id || row.project !== args.project) fail("changed");
    return { sessionId: row.id, project: row.project };
  }
  if (!id(args.sessionId) && !(typeof args.sessionId === "string" && args.sessionId.startsWith("cloud-") && id(args.sessionId.slice(6)))) fail();
  const path = "threads/" + args.sessionId;
  const inspect = async () => {
    const row = summary(await call(path));
    if (row.id !== args.sessionId || args.project !== undefined && args.project !== row.project) fail("changed");
    return row;
  };
  const row = await inspect();
  if (row.readOnly) {
    if (operation === "inspect") return row;
    if (operation !== "read") fail();
  }
  const history = async (cursor?: string) => {
    if (cursor && !/^\d{1,16}:[\w-]{1,160}$/.test(cursor)) fail();
    // OfficeAce 1.11 returns the same cloud window regardless of before/limit.
    if (row.readOnly) {
      const page = await call("messages?threadId=" + row.id);
      if (!Array.isArray(page.messages) || typeof page.hasMore !== "boolean" || page.messages.some((m: any) =>
        !m || m.threadId != null && m.threadId !== row.id || m.userId != null && m.userId !== account)) fail();
      const visible = page.messages.filter((m: any) => m.type === "user" || m.type === "assistant");
      const keys = visible.map((m: any) => m.timestamp + ":" + m.id);
      const end = cursor ? keys.indexOf(cursor) : visible.length;
      if (end < 0 || new Set(keys).size !== keys.length) fail("changed");
      return { messages: visible.slice(Math.max(0, end - limit), end), hasMore: end > limit, truncated: page.hasMore };
    }
    const page = await call("messages?threadId=" + row.id + "&limit=" + limit + (cursor ? "&before=" + encodeURIComponent(cursor) : ""));
    if (!Array.isArray(page.messages) || page.messages.length > limit + 100 || page.messages.some((m: any) => m.threadId && m.threadId !== row.id)) fail();
    if (page.messages.length > limit) return { messages: page.messages.slice(-limit), hasMore: true };
    return page;
  };
  if (operation === "read") {
    const page = await history(args.cursor), first = page.messages[0];
    const nextCursor = page.hasMore && first ? first.timestamp + ":" + first.id : undefined;
    if (page.hasMore && (!nextCursor || nextCursor === args.cursor || !/^\d{1,16}:[\w-]{1,160}$/.test(nextCursor))) fail();
    const messages = page.messages.filter((m: any) => !args.messageId || m.id === args.messageId).map((m: any) => {
      if (typeof m.content !== "string" || typeof m.id !== "string" || m.id.length > 160) fail();
      const offset = args.textOffset ?? 0, text = m.content.slice(offset, offset + (args.messageId ? 6000 : 900));
      return { id: m.id, role: m.type, text, timestamp: m.timestamp, ...(offset + text.length < m.content.length ? { nextTextOffset: offset + text.length } : {}) };
    });
    if (args.messageId && messages.length !== 1) fail("changed");
    return { sessionId: row.id, messages, nextCursor, ...(row.readOnly ? { readOnly: true, truncated: page.truncated } : {}) };
  }
  if (operation === "trash-impact") {
    // OfficeAce 1.11 can return [] on schedule load failure and lists only hub bindings.
    const tasks = await call("schedule/tasks").catch(() => null);
    const hubs = await call("connector/hub-threads").catch(() => null);
    return { status: "blocked", reason: "impact-unverified", workspacePreserved: true,
      observedSchedules: Array.isArray(tasks?.tasks) ? tasks.tasks.filter((item: any) => item?.deliveryThreadId === row.id).length : null,
      observedHubs: Array.isArray(hubs?.threads) ? hubs.threads.filter((item: any) => item?.id === row.id).length : null,
      instruction: "Only partial counts are available. No chat, task, binding or project was removed." };
  }
  const invocation = async (turnId: string) => {
    const turn = await call("invocations/" + turnId);
    if (turn.id !== turnId || turn.threadId !== row.id || turn.userId !== account) fail("changed");
    return turn;
  };
  const active = async () => {
    const queue = await call(path + "/queue");
    if (!Array.isArray(queue.activeInvocations) || queue.activeInvocations.length !== 1) return;
    const agentId = queue.activeInvocations[0];
    if (!id(agentId) || queue.paused !== false || !Array.isArray(queue.queue) || queue.queue.length) return;
    const progress = await call(path + "/task-progress");
    const task = progress.taskProgress?.[agentId];
    if (progress.threadId !== row.id || task?.threadId !== row.id || task.agentId !== agentId
      || task.status !== "running" || !id(task.lastInvocationId)) return;
    const turn = await invocation(task.lastInvocationId);
    if (turn.status !== "running" || !Array.isArray(turn.targetAgents) || turn.targetAgents.length !== 1 || turn.targetAgents[0] !== agentId) return;
    return { turnId: turn.id, agentId, status: "running" };
  };
  if (operation === "cancel") {
    const task = await active();
    if (!task || task.turnId !== args.turnId || task.agentId !== args.agentId) return fail("changed");
    const current = await call("islogin");
    if (current.islogin !== true || current.needsReauth || current.userId !== account) fail("account");
    const receipt = await call(path + "/cancel/" + task.agentId, "POST");
    if (receipt.ok !== true || receipt.cancelled !== true || receipt.mode) return { requested: false };
    const after = await invocation(task.turnId), queue = await call(path + "/queue");
    const stopped = after.status === "canceled" && Array.isArray(queue.activeInvocations) && !queue.activeInvocations.includes(task.agentId);
    return { requested: true, stopped };
  }
  if (operation === "rename") {
    if (typeof args.title !== "string" || !args.title.trim() || args.title.length > 200) fail();
    await call(path, "PATCH", { title: args.title });
    return inspect();
  }
  if (operation === "start") {
    if (!args.message || !id(args.jobId)) fail();
    const receipt = await call("messages", "POST", { threadId: row.id, content: args.message, idempotencyKey: args.jobId });
    if (receipt.clientRequestId && receipt.clientRequestId !== args.jobId) fail("changed");
    if (receipt.status === "queued") return { status: "queued", entryId: receipt.entryId };
    if (receipt.status !== "processing" || !id(receipt.userMessageId)) fail();
    if (!id(receipt.invocationId)) return { status: "accepted", messageId: receipt.userMessageId };
    return { accepted: true, turnId: receipt.invocationId, messageId: receipt.userMessageId };
  }
  if (operation === "inspect" || operation === "poll") {
    if (operation === "inspect" && !args.includeProgress) return row;
    if (operation === "inspect") {
      const task = await active();
      if (task) return { ...row, ...task };
    }
    const turnId = operation === "poll" ? args.turnId : (await history()).messages.at(-1)?.extra?.stream?.invocationId;
    if (!id(turnId)) return operation === "inspect" ? row : fail();
    const turn = await invocation(turnId);
    if (operation === "poll" && turn.userMessageId !== args.messageId) fail("changed");
    const phase = turn.status === "succeeded" ? "completed" : turn.status === "canceled" ? "interrupted"
      : ["failed", "running"].includes(turn.status) ? turn.status : "unverified";
    if (operation === "inspect") return { ...row, lastTurn: { turnId, status: phase } };
    if (phase !== "completed") return { phase, turnId };
    const page = await history();
    const replies = page.messages.filter((m: any) => m.type === "assistant" && m.extra?.stream?.invocationId === turnId && typeof m.content === "string");
    const content = replies.map((m: any) => m.content).join("\n");
    return { phase, text: content.slice(0, 10000), turnId, truncated: content.length > 10000 || page.hasMore || !replies.length };
  }
  return fail();
}
export const OFFICEACE_RENDERER = officeAceRenderer.toString();
