import { execFile } from "node:child_process";
import { stripVTControlCharacters } from "node:util";
import { feedbackMessageParts } from "../shared/feedback.mjs";
const run = (exe, args, timeout) => new Promise((resolve) => {
  execFile(exe, args, { windowsHide: true, timeout, maxBuffer: 256 * 1024 }, (error, stdout, stderr) => resolve({ code: error?.code ?? (error ? null : 0), stdout: String(stdout), stderr: String(stderr) }));
});
class FeedbackWelink {
  constructor(executable, runner = run) {
    this.executable = executable;
    this.runner = runner;
  }
  executable;
  runner;
  available() {
    return !!this.executable();
  }
  async auth(exe = this.executable()) {
    if (!exe) return { state: "missing", message: "\u672A\u627E\u5230 WeLink \u547D\u4EE4\u884C\u5DE5\u5177\u3002\u53EF\u590D\u5236\u6458\u8981\u5E76\u6253\u5F00 WeLink\uFF0C\u5C06\u53CD\u9988\u5305\u4EA4\u7ED9\u7EF4\u62A4\u4EBA\u3002" };
    try {
      const result = await this.runner(exe, ["auth", "status"], 1e4);
      const raw = stripVTControlCharacters(result.stdout + "\n" + result.stderr);
      if (/cannot connect to WeLink PC|WeLink PC (?:not running|verification timeout)|WebSocket Connect Timeout/i.test(raw))
        return { state: "desktop", message: "\u8BF7\u5148\u6253\u5F00\u5E76\u767B\u5F55\u672C\u673A WeLink \u684C\u9762\u7AEF\uFF0C\u518D\u91CD\u65B0\u68C0\u6D4B\u6216\u626B\u7801\u3002" };
      const token = raw.match(/^[ \t]*User Token:[ \t]*([^\r\n]*)/im)?.[1];
      const refresh = /^[ \t]*Refresh Token:[ \t]*valid\b/im.test(raw);
      if (result.code === 0 && !/^[ \t]*Status:[ \t]*not authenticated\b/im.test(raw) && (token !== void 0 ? /^valid\b/i.test(token) || /^expired\b/i.test(token) && refresh : refresh || /^[ \t]*Status:[ \t]*authenticated\b/im.test(raw)))
        return { state: "ready", message: refresh && !/^valid\b/i.test(token ?? "") ? "\u5DF2\u6709\u53EF\u7EED\u671F\u7684 WeLink \u767B\u5F55\uFF0C\u53D1\u9001\u65F6\u7531\u547D\u4EE4\u884C\u81EA\u52A8\u7EED\u671F\u3002" : "WeLink \u547D\u4EE4\u884C\u5DF2\u767B\u5F55\u3002" };
    } catch {
    }
    return { state: "required", message: "WeLink \u547D\u4EE4\u884C\u5C1A\u672A\u767B\u5F55\u6216\u767B\u5F55\u72B6\u6001\u672A\u786E\u8BA4\u3002\u53EF\u626B\u7801\u767B\u5F55\uFF0C\u6216\u590D\u5236\u6458\u8981\u540E\u624B\u52A8\u53D1\u9001\u3002" };
  }
  session() {
    const exe = this.executable();
    return new FeedbackWelink(() => exe, this.runner);
  }
  async supportsFile() {
    try {
      const result = await this.runner(this.executable(), ["im", "send-to-user", "--help"], 10000);
      return result.code === 0 && /(?:^|\s)--file(?=[\s=:]|$)/m.test(stripVTControlCharacters(result.stdout));
    } catch {
      return false;
    }
  }
  sendFile(receiver, path) {
    return this.sendPart(this.executable(), receiver, path, "--file");
  }
  async check() {
    const status = await this.auth();
    return status.state === "ready" ? void 0 : status.message;
  }
  async send(receiver, summary) {
    const exe = this.executable();
    if (!exe) return { state: "failed", error: "\u672A\u627E\u5230 WeLink \u547D\u4EE4\u884C\u5DE5\u5177\uFF0C\u8BF7\u590D\u5236\u6458\u8981\u540E\u624B\u52A8\u53D1\u9001\u3002" };
    const parts = feedbackMessageParts(summary);
    for (let index = 0; index < parts.length; index++) {
      const result = await this.sendPart(exe, receiver, parts[index]);
      if (result.state !== "sent") return {
        ...result,
        sentParts: index,
        totalParts: parts.length,
        ...index ? { state: "unknown", error: `\u5DF2\u786E\u8BA4\u53D1\u9001 ${index}/${parts.length} \u6761\u6458\u8981\uFF0C\u7B2C ${index + 1} \u6761${result.state === "failed" ? "\u672A\u88AB\u63A5\u6536" : "\u662F\u5426\u9001\u8FBE\u672A\u77E5"}\u3002\u8BF7\u5728 WeLink \u6838\u5BF9\uFF0C\u5DF2\u505C\u6B62\u81EA\u52A8\u91CD\u53D1\u3002` } : {}
      };
    }
    return { state: "sent", sentParts: parts.length, totalParts: parts.length };
  }
  async sendPart(exe, receiver, value, flag = "--text") {
    try {
      const result = await this.runner(exe, ["im", "send-to-user", "--receiver", receiver, flag, value], flag === "--file" ? 120000 : 30000);
      if (result.code !== 0) {
        if (/sign\/nonce\/timestamp|用户未登录|cannot connect to WeLink PC|not allow to send messages to self|proxy failed/i.test(result.stdout + result.stderr))
          return { state: "failed", error: "WeLink \u672A\u63A5\u6536\u6458\u8981\uFF0C\u8BF7\u786E\u8BA4\u5BA2\u6237\u7AEF\u548C\u547D\u4EE4\u884C\u767B\u5F55\u7684\u662F\u540C\u4E00\u4E2A\u8D26\u53F7\uFF0C\u6216\u624B\u52A8\u53D1\u9001\u7ED9\u7EF4\u62A4\u4EBA\u3002" };
        return { state: "unknown" };
      }
      const receipt = JSON.parse(stripVTControlCharacters(result.stdout).trim());
      const code = receipt?.code ?? receipt?.resultCode ?? receipt?.error?.error_code;
      if (receipt?.ok === false || receipt?.success === false || code !== void 0 && !["0", "200"].includes(String(code)))
        return { state: "failed", error: "WeLink \u672A\u63A5\u6536\u6458\u8981\uFF0C\u53EF\u7A0D\u540E\u91CD\u8BD5\u6216\u624B\u52A8\u53D1\u9001\u7ED9\u7EF4\u62A4\u4EBA\u3002" };
      if (receipt && typeof receipt === "object" && (receipt.ok === true || receipt.success === true || ["0", "200"].includes(String(code)))) return { state: "sent" };
    } catch {
    }
    return { state: "unknown" };
  }
}
export {
  FeedbackWelink
};
