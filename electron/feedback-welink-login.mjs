import { execFile, spawn } from "node:child_process";
import { welinkLoginOutput } from "./feedback-welink-qr.mjs";
function stopChild(child) {
  if (process.platform === "win32" && child.pid) {
    execFile("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, timeout: 5e3 }, () => {
      if (child.exitCode === null) child.kill();
    });
  } else child.kill();
}
function terminalLogin(exe) {
  return new Promise((resolve, reject) => execFile(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-WindowStyle",
      "Hidden",
      "-Command",
      "Start-Process -FilePath powershell.exe -WindowStyle Normal -ArgumentList '-NoProfile','-NoExit','-Command','& $env:AI_BOT_WELINK_CLI auth login'"
    ],
    { windowsHide: true, timeout: 1e4, env: { ...process.env, AI_BOT_WELINK_CLI: exe } },
    (error) => error ? reject(error) : resolve()
  ));
}
class FeedbackWelinkLogin {
  constructor(executable, auth, onState = () => {
  }, options = {}) {
    this.executable = executable;
    this.auth = auth;
    this.onState = onState;
    this.options = options;
    this.observed = executable();
  }
  executable;
  auth;
  onState;
  options;
  state = { phase: "unknown", message: "\u5C1A\u672A\u68C0\u67E5 WeLink \u547D\u4EE4\u884C\u767B\u5F55\u72B6\u6001\u3002" };
  observed;
  generation = 0;
  session;
  starting;
  checking;
  snapshot() {
    return this.observed === this.executable() ? { ...this.state } : { phase: "unknown", message: "\u5DE5\u5177\u4F4D\u7F6E\u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u68C0\u67E5\u767B\u5F55\u72B6\u6001\u3002" };
  }
  running() {
    return !!this.session || !!this.starting;
  }
  set(state) {
    this.state = state;
    try {
      this.onState(this.snapshot());
    } catch {
    }
  }
  async readAuth(exe) {
    try {
      return await this.auth(exe);
    } catch {
      return { state: "required", message: "\u65E0\u6CD5\u786E\u8BA4 WeLink \u767B\u5F55\u72B6\u6001\uFF0C\u8BF7\u91CD\u65B0\u68C0\u6D4B\u6216\u626B\u7801\u3002" };
    }
  }
  check() {
    const exe = this.executable();
    if (this.checking?.exe === exe && this.checking) return this.checking.result;
    const generation = this.generation;
    this.observed = exe;
    if (!this.session) this.set({ phase: "checking", message: "\u6B63\u5728\u68C0\u67E5 WeLink \u547D\u4EE4\u884C\u767B\u5F55\u72B6\u6001\u2026" });
    const result = this.readAuth(exe).then(async (status) => {
      if (generation !== this.generation || exe !== this.executable()) return this.snapshot();
      if (status.state === "ready") {
        if (this.session && !await this.stopSession(this.session)) return this.snapshot();
        if (generation === this.generation) this.set({ phase: "ready", message: status.message });
      } else if (this.session) this.set({ ...this.state, message: "\u5C1A\u672A\u786E\u8BA4\u767B\u5F55\uFF0C\u8BF7\u5B8C\u6210\u624B\u673A\u786E\u8BA4\u540E\u518D\u68C0\u6D4B\u3002" });
      else this.set({ phase: status.state === "desktop" ? "error" : status.state === "missing" ? "unknown" : "required", message: status.message });
      return this.snapshot();
    }).finally(() => {
      if (this.checking?.result === result) this.checking = void 0;
    });
    this.checking = { exe, result };
    return result;
  }
  async stopSession(session) {
    if (session.closed) return true;
    session.stopped = true;
    session.timers.forEach(clearTimeout);
    session.shown();
    try {
      (this.options.stop ?? stopChild)(session.child);
    } catch {
    }
    let timer;
    const closed = await Promise.race([session.done.then(() => true), new Promise((resolve) => {
      timer = setTimeout(() => resolve(false), 8e3);
    })]);
    clearTimeout(timer);
    if (!closed) this.set({ phase: "error", message: "\u4E0A\u4E00\u6761\u767B\u5F55\u547D\u4EE4\u5C1A\u672A\u9000\u51FA\uFF0C\u8BF7\u7A0D\u540E\u518D\u8BD5\u3002" });
    return closed;
  }
  start(restart = false) {
    if (this.starting) return this.starting;
    if (this.session && !restart || this.state.phase === "ready" && !restart && this.observed === this.executable()) return Promise.resolve(this.snapshot());
    const generation = ++this.generation;
    this.starting = this.begin(generation).finally(() => {
      this.starting = void 0;
    });
    return this.starting;
  }
  async begin(generation) {
    if (this.session && !await this.stopSession(this.session)) return this.snapshot();
    if (generation !== this.generation) return this.snapshot();
    const exe = this.executable();
    this.observed = exe;
    if (!exe) {
      this.set({ phase: "unknown", message: "\u8BF7\u5148\u5B89\u88C5\u6216\u9009\u62E9 WeLink \u547D\u4EE4\u884C\u5DE5\u5177\u3002" });
      return this.snapshot();
    }
    this.set({ phase: "requesting", message: "\u6B63\u5728\u83B7\u53D6 WeLink \u767B\u5F55\u4E8C\u7EF4\u7801\u2026" });
    let child;
    try {
      child = (this.options.spawn ?? ((file) => spawn(file, ["auth", "login"], { windowsHide: true })))(exe);
    } catch {
      this.set({ phase: "error", message: "\u65E0\u6CD5\u542F\u52A8\u626B\u7801\u767B\u5F55\uFF0C\u8BF7\u91CD\u65B0\u9009\u62E9\u5DE5\u5177\u540E\u91CD\u8BD5\u3002" });
      return this.snapshot();
    }
    let shown, closed;
    const visible = new Promise((resolve) => {
      shown = resolve;
    });
    const session = {
      exe,
      generation,
      child,
      output: "",
      stopped: false,
      closed: false,
      shown,
      done: new Promise((resolve) => {
        closed = resolve;
      }),
      timers: []
    };
    this.session = session;
    const mine = () => generation === this.generation && exe === this.executable() && !session.stopped;
    const fail = (message) => {
      if (!mine()) return;
      this.set({ phase: "error", message });
      void this.stopSession(session);
    };
    session.timers.push(setTimeout(() => {
      if (!this.state.qr && !this.state.url && this.state.phase !== "scanned") fail("60 \u79D2\u5185\u672A\u53D6\u5F97\u4E8C\u7EF4\u7801\uFF0C\u8BF7\u68C0\u67E5\u516C\u53F8\u7F51\u7EDC\u548C\u672C\u673A WeLink\uFF0C\u6216\u4F7F\u7528\u547D\u4EE4\u884C\u767B\u5F55\u3002");
    }, 6e4), setTimeout(() => fail("\u626B\u7801\u767B\u5F55\u5DF2\u8D85\u65F6\uFF0C\u8BF7\u91CD\u65B0\u751F\u6210\u4E8C\u7EF4\u7801\u3002"), 5 * 6e4));
    const output = (part) => {
      if (!mine()) return;
      session.output += part;
      if (session.output.length > 256 * 1024) {
        fail("\u767B\u5F55\u8F93\u51FA\u8D85\u51FA\u9650\u5236\uFF0C\u5DF2\u505C\u6B62\u672C\u6B21\u626B\u7801\u3002");
        return;
      }
      const state = welinkLoginOutput(session.output);
      this.set(state);
      if (state.qr || state.url || state.phase === "scanned" || state.phase === "error") shown();
      if (state.phase === "error") void this.stopSession(session);
    };
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", output);
    child.stderr?.on("data", output);
    const finish = async (failed = false) => {
      if (session.closed) return;
      session.closed = true;
      session.timers.forEach(clearTimeout);
      shown();
      closed();
      if (this.session === session) this.session = void 0;
      if (!mine()) return;
      if (failed) {
        this.set({ phase: "error", message: "\u65E0\u6CD5\u542F\u52A8\u626B\u7801\u767B\u5F55\uFF0C\u8BF7\u91CD\u65B0\u9009\u62E9\u5DE5\u5177\u540E\u91CD\u8BD5\u3002" });
        return;
      }
      const diagnostic = welinkLoginOutput(session.output);
      this.set({ phase: "verifying", message: "\u6B63\u5728\u6838\u5BF9 WeLink \u767B\u5F55\u7ED3\u679C\u2026" });
      const status = await this.readAuth(exe);
      if (!mine()) return;
      this.set(status.state === "ready" ? { phase: "ready", message: status.message } : { phase: "error", message: diagnostic.phase === "error" ? diagnostic.message : status.message });
    };
    child.once("error", () => {
      void finish(true);
    });
    child.once("close", () => {
      void finish();
    });
    let wait;
    await Promise.race([visible, session.done, new Promise((resolve) => {
      wait = setTimeout(resolve, 4e3);
    })]);
    clearTimeout(wait);
    return this.snapshot();
  }
  async cancel() {
    ++this.generation;
    this.set({ phase: "cancelled", message: "\u6B63\u5728\u7ED3\u675F\u672C\u6B21\u626B\u7801\u767B\u5F55\u2026" });
    if (!this.session || await this.stopSession(this.session)) this.set({ phase: "cancelled", message: "\u672C\u6B21\u626B\u7801\u5DF2\u7ED3\u675F\uFF0C\u53EF\u91CD\u65B0\u68C0\u6D4B\u767B\u5F55\u72B6\u6001\u3002" });
    return this.snapshot();
  }
  async openTerminal() {
    await this.cancel();
    if (this.session) return this.snapshot();
    const generation = this.generation;
    const exe = this.executable();
    this.observed = exe;
    if (!exe) {
      this.set({ phase: "unknown", message: "\u8BF7\u5148\u5B89\u88C5\u6216\u9009\u62E9 WeLink \u547D\u4EE4\u884C\u5DE5\u5177\u3002" });
      return this.snapshot();
    }
    try {
      await (this.options.terminal ?? terminalLogin)(exe);
      if (generation === this.generation && exe === this.executable()) this.set({ phase: "external", message: "\u8BF7\u5728\u547D\u4EE4\u884C\u7A97\u53E3\u4E2D\u626B\u7801\uFF0C\u5B8C\u6210\u540E\u56DE\u5230\u8FD9\u91CC\u68C0\u67E5\u767B\u5F55\u72B6\u6001\u3002" });
    } catch {
      this.set({ phase: "error", message: "\u65E0\u6CD5\u6253\u5F00\u767B\u5F55\u7A97\u53E3\uFF0C\u8BF7\u91CD\u65B0\u68C0\u6D4B\u5DE5\u5177\u8DEF\u5F84\u540E\u91CD\u8BD5\u3002" });
    }
    return this.snapshot();
  }
}
export {
  FeedbackWelinkLogin
};
