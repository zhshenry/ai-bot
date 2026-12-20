function feedbackStatus(record) {
  if (record.status === "local" && record.handoff) {
    if (record.handoff.fileState === "sent") return "摘要和反馈包已通过 WeLink 发送";
    if (["unconfirmed", "sending"].includes(record.handoff.fileState)) return "摘要已发送，反馈包送达未确认";
    if (record.handoff.state === "sent") return "\u6458\u8981\u5DF2\u53D1\u9001\uFF0C\u53CD\u9988\u5305\u5F85\u8F6C\u4EA4";
    if (record.handoff.sentParts && record.handoff.totalParts) return `\u5DF2\u786E\u8BA4\u53D1\u9001 ${record.handoff.sentParts}/${record.handoff.totalParts} \u6761\u6458\u8981\uFF0C\u8BF7\u6838\u5BF9`;
    if (record.handoff.state === "sending" || record.handoff.state === "unconfirmed") return "\u6458\u8981\u9001\u8FBE\u672A\u786E\u8BA4\uFF0C\u53CD\u9988\u5305\u5DF2\u4FDD\u7559";
    return "\u53CD\u9988\u5305\u5DF2\u4FDD\u5B58\uFF0C\u5F85\u8F6C\u4EA4";
  }
  if (record.status === "local") return "\u672C\u673A\u4FDD\u5B58\uFF0C\u5F85\u53D1\u9001";
  if (record.status === "pending") return record.error ? "\u7B49\u5F85\u91CD\u8BD5" : "\u5DF2\u63A5\u6536\uFF0C\u7B49\u5F85\u8F6C\u4EA4";
  if (record.status === "failed") return "\u8F6C\u4EA4\u5931\u8D25";
  if (record.progress === "resolved" && record.fixVersion) return `\u5DF2\u89E3\u51B3 \xB7 ${record.fixVersion}`;
  if (record.progress === "in-progress") return "\u5904\u7406\u4E2D";
  if (record.progress === "waiting-release") return "\u5F85\u53D1\u5E03";
  if (record.progress === "closed") return "\u5DF2\u7ED3\u675F\u5904\u7406";
  return "\u5DF2\u63D0\u4EA4\uFF0C\u5F85\u5904\u7406";
}
function redactFeedback(value) {
  return value
    .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/gi, '[private key removed]')
    .replace(/\b(?:github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9_-]{16,}|LTAI[A-Za-z0-9]{12,})\b/g, '[credential removed]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[token removed]')
    .replace(/\b(authorization|cookie|set-cookie)["']?\s*[:=]\s*[^\r\n]*/gi, '$1: [credential removed]')
    .replace(/\b(?:bearer|basic)\s+[a-z0-9_.+~/-]+=*/gi, '[credential removed]')
    .replace(/(["']?(?:password|passwd|token|secret|api[_-]?key|access[_-]?key(?:[_-]?(?:id|secret))?|密码|口令|密钥|验证码|工号)["']?\s*(?:[:=：]|是|为)\s*|--(?:token|password|api-key)\s+)(?:\[credential removed\]|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;}\]，。；]+)/gi, '$1[credential removed]')
    .replace(/\b(?:https?|wss?|file):\/\/[^\s"'<>，。；]+/gi, '[url removed]')
    .replace(/(?:\b[A-Z]:[\\/]|\\\\|\/(?:home|Users|private|var|tmp|mnt|opt|etc)\/)[^"'<>\r\n，。；]*/gi, '[path removed]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[email removed]')
    .replace(/(?<!\d)(?:\+?86[ -]?)?1[3-9]\d[ -]?\d{4}[ -]?\d{4}(?!\d)|(?<!\d)\d{17}[\dX](?!\d)|\b[a-z]\d{8}\b/gi, '[id removed]')
    .replace(/\b(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}\b/g, '[ip removed]')
    .replace(/(?<![\w:])(?:[a-f\d]{1,4}:){7}[a-f\d]{1,4}\b|(?<![\w:])(?:[a-f\d]{1,4}:)*[a-f\d]{0,4}::(?:[a-f\d]{1,4}:)*[a-f\d]{1,4}(?![\w:])/gi, '[ip removed]')
    .replace(/@(?!\u200b)/g, '@\u200b')
}
function feedbackEvents(events) {
  const aliases = /* @__PURE__ */ new Map();
  const alias = (id) => {
    if (!aliases.has(id)) aliases.set(id, `item-${aliases.size + 1}`);
    return aliases.get(id);
  };
  return events.slice(-100).map((event) => {
    const result = {};
    for (const key of ["time", "stage", "status", "errorCode", "messageId", "operationId", "toolCallId", "tool"]) {
      if (typeof event[key] === "string") result[key] = redactFeedback(event[key].slice(0, 160));
    }
    if (Array.isArray(event.selectedItemIds)) result.selectedItemIds = event.selectedItemIds.slice(0, 20).filter((id) => typeof id === "string" && !!id).map(alias);
    for (const key of ["targetId", "itemId"]) if (typeof event[key] === "string" && event[key]) result[key] = alias(event[key]);
    return result;
  });
}
const feedbackStages = {
  "ai-request": "AI 请求",
  "tool-call": "工具调用",
  "connector": "连接器",
  "routine": "自动化",
  "api": "应用请求",
  "application-start": "\u542F\u52A8\u5E94\u7528",
  "island": "\u7075\u52A8\u5C9B",
  "feedback": "\u53CD\u9988",
  "dictation:start": "\u5F00\u59CB\u542C\u5199",
  "dictation:stop": "\u505C\u6B62\u542C\u5199",
  "dictation:complete": "\u542C\u5199\u7ED3\u675F",
  "dictation:insert-pending": "\u8865\u5199\u6587\u5B57",
  "dictation:copy": "\u590D\u5236\u8F6C\u5199",
  "input:capture": "\u68C0\u6D4B\u8F93\u5165\u4F4D\u7F6E",
  "input:insert": "\u81EA\u52A8\u5199\u5165",
  "input:current": "\u5199\u5165\u5F53\u524D\u5149\u6807",
  "speech:transcribe": "\u8BED\u97F3\u8BC6\u522B",
  "speech:meeting": "\u4F1A\u8BAE\u8F6C\u5199",
  "speech:embedding": "\u63D0\u53D6\u58F0\u7EB9",
  "speech:speakers": "\u533A\u5206\u8BF4\u8BDD\u4EBA",
  "meeting:stop": "\u4FDD\u5B58\u4F1A\u8BAE",
  "meeting:retry": "\u91CD\u65B0\u8F6C\u5199\u4F1A\u8BAE",
  "meeting:delete": "\u5220\u9664\u4F1A\u8BAE",
  "meeting:rename": "\u4F1A\u8BAE\u6539\u540D",
  "renderer-process": "界面进程",
  "child-process": "\u540E\u53F0\u8FDB\u7A0B"
};
const feedbackResults = {
  captured: "\u627E\u5230\u8F93\u5165\u4F4D\u7F6E",
  "paste-on-stop": "\u505C\u5F55\u540E\u7C98\u8D34",
  written: "\u5DF2\u5199\u5165",
  moved: "\u8F93\u5165\u4F4D\u7F6E\u53D8\u5316",
  partial: "\u53EF\u80FD\u90E8\u5206\u5199\u5165",
  "paste-unconfirmed": "\u7C98\u8D34\u7ED3\u679C\u672A\u786E\u8BA4",
  unavailable: "\u76EE\u6807\u4E0D\u53EF\u7528",
  completed: "\u5B8C\u6210",
  failed: "\u5931\u8D25",
  retained: "\u8F6C\u5199\u5DF2\u4FDD\u7559",
  empty: "\u672A\u8BC6\u522B\u5230\u8BED\u97F3",
  sentence: "\u6574\u53E5\u5199\u5165",
  streaming: "\u6D41\u5F0F\u8F93\u5165",
  requested: "\u5DF2\u8BF7\u6C42"
};
function feedbackClip(text, limit) {
  return text.length > limit ? text.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, "") + "\u2026" : text;
}
function feedbackSummary(payload, receiver, attachments = [], autoFile = false) {
  const head = `AI Bot \u95EE\u9898\u53CD\u9988
\u7F16\u53F7\uFF1A${payload.feedbackId}
\u7248\u672C\uFF1A${payload.appVersion}
\u7CFB\u7EDF\uFF1A${payload.diagnostics.platform} ${payload.diagnostics.osVersion} ${payload.diagnostics.arch}`;
  const file = `${payload.product}-feedback-${payload.feedbackId}.${attachments.length ? "zip" : "json"}`;
  const suffix = "\n\n" + (attachments.length ? `图片附件 ${attachments.length} 张：${attachments.map(image => image.name).join("、")}。\n` : "")
    + (autoFile ? `完整诊断将另发文件 ${file}。` : `完整诊断已保存为 ${file}，请将下载文件夹中的反馈包发给维护人 ${receiver}。`);
  const seen = new Map(), errors = [], actions = [];
  for (const event of [...payload.diagnostics.events].reverse()) {
    const stage = event.stage ?? "", status = event.status ?? "", code = event.errorCode ?? "";
    const failure = /fail|error|timeout|unavailable|partial|unconfirmed|moved|crash|oom/i.test(status) || !!code && code !== "0";
    if (!failure && !feedbackStages[stage]) continue;
    if (!failure && (stage === "child-process" || stage === "renderer-process")) continue;
    const signature = [stage, event.tool, status.split("/")[0], code].join("\n");
    const previous = seen.get(signature);
    if (previous) { previous.count++; continue; }
    const clock = event.time?.match(/T(\d{2}:\d{2}:\d{2})/)?.[1];
    const line = feedbackClip([clock && `${clock} UTC`, feedbackStages[stage] ?? stage, event.tool, feedbackResults[status] ?? status, code].filter(Boolean).join(" \xB7 ").replace(/[\r\n\t]+/g, " "), 220);
    const list = failure ? errors : actions;
    const entry = { line, count: 1 };
    seen.set(signature, entry);
    if (list.length < (failure ? 6 : 4)) list.push(entry);
  }
  const grouped = ({ line, count }) => count === 1 ? line : `${line} ×${count}`;
  const diagnostics = (errors.length ? "\n\n\u6700\u8FD1\u5F02\u5E38\uFF08\u65B0\u7684\u5728\u524D\uFF09\n" + errors.map(grouped).join("\n") : "") + (actions.length ? "\n\n\u5173\u952E\u64CD\u4F5C\uFF08\u65B0\u7684\u5728\u524D\uFF09\n" + actions.map(grouped).join("\n") : "");
  const description = feedbackClip(payload.description, Math.max(200, 2800 - head.length - suffix.length - Math.min(diagnostics.length, 900) - 2));
  const text = head + "\n\n" + description;
  const room = Math.max(0, 2800 - text.length - suffix.length);
  return text + (room > 40 ? feedbackClip(diagnostics, room) : "") + suffix;
}
function feedbackMessageParts(summary) {
  if (summary.length <= 1450) return [summary];
  const text = feedbackClip(summary, 2800);
  let cut = text.lastIndexOf("\n", 1440);
  if (cut < text.length - 1440) cut = 1440;
  if (/[\uD800-\uDBFF]/.test(text[cut - 1])) cut--;
  return [`\uFF081/2\uFF09${text.slice(0, cut)}`, `\uFF082/2\uFF09${text.slice(cut)}`];
}
export {
  feedbackEvents,
  feedbackMessageParts,
  feedbackStatus,
  feedbackSummary,
  redactFeedback
};
