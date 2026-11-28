import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { feedbackMessageParts } from "../shared/feedback.mjs";
function resolveFeedbackCli(roots, env = process.env) {
  const executable = process.platform === "win32" ? "welink-cli.exe" : "welink-cli";
  const paths = [
    ...roots.map((root) => join(root, "welink", executable)),
    String.raw`C:\Program Files\WeClaw Desktop\resources\bundled\opencode\welink-cli.exe`,
    ...(env.PATH ?? env.Path ?? "").split(delimiter).filter(Boolean).map((root) => join(root.replace(/^"|"$/g, ""), executable))
  ];
  return paths.find((path) => existsSync(path));
}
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
  async check() {
    const exe = this.executable();
    if (!exe) return "\u672A\u627E\u5230 WeLink \u547D\u4EE4\u884C\u5DE5\u5177\u3002\u53EF\u590D\u5236\u6458\u8981\u5E76\u6253\u5F00 WeLink\uFF0C\u5C06\u53CD\u9988\u5305\u4EA4\u7ED9\u7EF4\u62A4\u4EBA\u3002";
    try {
      const result = await this.runner(exe, ["auth", "status"], 1e4);
      const raw = stripVTControlCharacters(result.stdout);
      if (result.code === 0 && !/cannot connect to WeLink PC/i.test(raw) && (/^[ \t]*User Token:[ \t]*valid\b/im.test(raw) || /^[ \t]*Refresh Token:[ \t]*valid\b/im.test(raw) || /^[ \t]*Status:[ \t]*authenticated\b/im.test(raw))) return;
    } catch {
    }
    return "WeLink \u547D\u4EE4\u884C\u5C1A\u672A\u767B\u5F55\u6216\u5BA2\u6237\u7AEF\u4E0D\u53EF\u7528\u3002\u8BF7\u5148\u767B\u5F55\uFF0C\u6216\u590D\u5236\u6458\u8981\u540E\u624B\u52A8\u53D1\u9001\u3002";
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
  async sendPart(exe, receiver, text) {
    try {
      const result = await this.runner(exe, ["im", "send-to-user", "--receiver", receiver, "--text", text], 3e4);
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
  FeedbackWelink,
  resolveFeedbackCli
};
