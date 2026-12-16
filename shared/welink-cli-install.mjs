// Adapted from AI HUB-Huawei core/company-assistant/welink-install.js (MIT), copyright 2026 Claude Session Hub Contributors.
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { copyFile, stat, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
const WELINK_CLI_REGISTRY = "https://cmc.centralrepo.rnd.huawei.com/artifactory/api/npm/product_npm/";
const packages = {
  welink: "@welink/welink-cli",
  codehub: "@codehub/codehub-cli-windows-amd64"
};
export function cliVersion(text) {
  const version = text.match(/\bv?(\d+\.\d+\.\d+(?:-[\da-z.-]+)?(?:\+[\da-z.-]+)?)(?![\w.+-])/i)?.[1];
  if (!version || version.length > 64) throw new InstallError("无法识别组件版本，请检查安装路径。");
  return version;
}
function newer(a, b) {
  const parts = value => value.split("+")[0].replace("-", ".").split(".");
  const left = parts(a), right = parts(b);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const x = left[i], y = right[i];
    if (x === y) continue;
    if (x === undefined || y === undefined) return i === 3 ? x === undefined : y === undefined;
    const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
    if (nx && ny) return BigInt(x) > BigInt(y);
    return nx === ny ? x > y : ny;
  }
  return false;
}
class InstallError extends Error {
}
function metadata(body) {
  let info;
  try {
    info = JSON.parse(body.toString("utf8").replace(/^\uFEFF/, ""));
  } catch {
    throw new InstallError("\u516C\u53F8\u8F6F\u4EF6\u6E90\u8FD4\u56DE\u7684\u5305\u4FE1\u606F\u65E0\u6548\uFF0C\u8BF7\u786E\u8BA4\u516C\u53F8\u7F51\u7EDC\u540E\u91CD\u8BD5\u3002");
  }
  const version = info?.["dist-tags"]?.latest;
  if (typeof version !== "string" || version.length > 64 || !/^\d+\.\d+\.\d+(?:-[\da-z.-]+)?(?:\+[\da-z.-]+)?$/i.test(version))
    throw new InstallError("\u516C\u53F8\u8F6F\u4EF6\u6E90\u6CA1\u6709\u63D0\u4F9B\u53EF\u7528\u7684\u7248\u672C\u53F7\u3002");
  const dist = info.versions?.[version]?.dist;
  const hash = String(dist?.integrity ?? "").match(/^sha512-([A-Za-z0-9+/]{86}==)$/)?.[1];
  if (!hash) throw new InstallError("\u516C\u53F8\u8F6F\u4EF6\u6E90\u7F3A\u5C11\u5B89\u88C5\u5305\u6821\u9A8C\u503C\uFF0C\u5DF2\u505C\u6B62\u5B89\u88C5\u3002");
  let url;
  try {
    url = new URL(dist?.tarball);
  } catch {
    throw new InstallError("\u516C\u53F8\u8F6F\u4EF6\u6E90\u6CA1\u6709\u63D0\u4F9B\u6709\u6548\u7684\u5B89\u88C5\u5305\u5730\u5740\u3002");
  }
  if (url.origin !== new URL(WELINK_CLI_REGISTRY).origin || url.username || url.password)
    throw new InstallError("\u5B89\u88C5\u5305\u5730\u5740\u4E0D\u5C5E\u4E8E\u6307\u5B9A\u7684\u516C\u53F8\u8F6F\u4EF6\u6E90\uFF0C\u5DF2\u505C\u6B62\u5B89\u88C5\u3002");
  return { version, url: url.href, hash };
}
function executable(archive, version, app) {
  let tar;
  try {
    tar = gunzipSync(archive, { maxOutputLength: 256 * 1024 * 1024 });
  } catch {
    throw new InstallError("\u5B89\u88C5\u5305\u65E0\u6CD5\u89E3\u5F00\uFF0C\u5DF2\u505C\u6B62\u5B89\u88C5\u3002");
  }
  let exe, manifest;
  for (let offset = 0; offset + 512 <= tar.length; ) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const field = (start, length) => header.subarray(start, start + length).toString("utf8").split("\0")[0].trim();
    const sizeText = field(124, 12), checksum = field(148, 8);
    const sum = header.reduce((total, byte, index) => total + (index >= 148 && index < 156 ? 32 : byte), 0);
    const size = parseInt(sizeText, 8), end = offset + 512 + Math.ceil(size / 512) * 512;
    if (!/^[0-7]+$/.test(sizeText) || !/^[0-7]+$/.test(checksum) || parseInt(checksum, 8) !== sum || !Number.isSafeInteger(size) || size < 0 || end > tar.length) throw new InstallError("\u5B89\u88C5\u5305\u5185\u5BB9\u4E0D\u5B8C\u6574\u6216\u5DF2\u635F\u574F\u3002");
    const prefix = field(345, 155), name = (prefix ? prefix + "/" : "") + field(0, 100);
    if (header[156] === 0 || header[156] === 48) {
      if (name === "package/" + app + "-cli.exe") {
        if (exe) throw new InstallError("\u5B89\u88C5\u5305\u5305\u542B\u91CD\u590D\u7684\u547D\u4EE4\u884C\u7A0B\u5E8F\u3002");
        exe = tar.subarray(offset + 512, offset + 512 + size);
      }
      if (name === "package/package.json") {
        if (manifest) throw new InstallError("\u5B89\u88C5\u5305\u5305\u542B\u91CD\u590D\u7684\u5305\u4FE1\u606F\u3002");
        manifest = tar.subarray(offset + 512, offset + 512 + size);
      }
    }
    offset = end;
  }
  let info;
  try {
    info = JSON.parse(manifest?.toString("utf8").replace(/^\uFEFF/, "") ?? "");
  } catch {
    throw new InstallError("\u5B89\u88C5\u5305\u7F3A\u5C11\u6709\u6548\u7684\u5305\u4FE1\u606F\u3002");
  }
  if (info?.name !== packages[app] || info?.version !== version) throw new InstallError("\u5B89\u88C5\u5305\u540D\u79F0\u6216\u7248\u672C\u4E0E\u8F6F\u4EF6\u6E90\u4E0D\u4E00\u81F4\u3002");
  if (!exe || exe.length < 2 || exe[0] !== 77 || exe[1] !== 90) throw new InstallError("安装包缺少有效的 Windows 命令行程序。");
  return exe;
}
const verifyCli = (file) => new Promise((resolve2, reject) => {
  execFile(file, ["--version"], { windowsHide: true, timeout: 15e3, maxBuffer: 256 * 1024 }, (error) => error ? reject(error) : resolve2());
});
export class CompanyCliInstaller {
  constructor(app, directory, verify, request = fetch, onState = () => {}) {
    this.app = app;
    this.file = resolve(directory, app + "-cli.exe");
    this.request = request;
    this.onState = onState;
    this.verify = verify;
    this.directory = resolve(directory);
  }
  request;
  onState;
  verify;
  directory;
  state = { phase: "idle" };
  active;
  snapshot() {
    return { ...this.state };
  }
  set(state) {
    this.state = state;
    try {
      this.onState(this.snapshot());
    } catch {
    }
  }
  async download(url, limit, timeout, signal) {
    let response;
    try {
      response = await this.request(url, { redirect: "error", signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout), headers: { accept: "application/json, application/octet-stream" } });
    } catch {
      throw new InstallError("\u65E0\u6CD5\u8FDE\u63A5\u516C\u53F8\u8F6F\u4EF6\u6E90\uFF0C\u8BF7\u8FDE\u63A5\u516C\u53F8\u5185\u7F51\u6216 VPN \u540E\u91CD\u8BD5\u3002");
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {
      });
      throw new InstallError(response.status === 407 ? "\u4E0B\u8F7D\u4EE3\u7406\u8981\u6C42\u8BA4\u8BC1\uFF0C\u8BF7\u767B\u5F55\u516C\u53F8\u4EE3\u7406\u540E\u91CD\u8BD5\u3002" : [401, 403].includes(response.status) ? "\u516C\u53F8\u8F6F\u4EF6\u6E90\u8981\u6C42\u767B\u5F55\u6216\u62D2\u7EDD\u8BBF\u95EE\uFF0C\u8BF7\u68C0\u67E5\u516C\u53F8\u7F51\u7EDC\u540E\u91CD\u8BD5\u3002" : `\u516C\u53F8\u8F6F\u4EF6\u6E90\u6682\u65F6\u4E0D\u53EF\u7528\uFF08HTTP ${response.status}\uFF09\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002`);
    }
    if (Number(response.headers.get("content-length")) > limit) {
      await response.body?.cancel().catch(() => {
      });
      throw new InstallError("\u4E0B\u8F7D\u5185\u5BB9\u5927\u5C0F\u8D85\u51FA\u9650\u5236\uFF0C\u5DF2\u505C\u6B62\u5B89\u88C5\u3002");
    }
    if (!response.body) throw new InstallError("\u516C\u53F8\u8F6F\u4EF6\u6E90\u6CA1\u6709\u8FD4\u56DE\u4E0B\u8F7D\u5185\u5BB9\u3002");
    const reader = response.body.getReader(), chunks = [];
    let size = 0;
    try {
      for (; ; ) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > limit) {
          await reader.cancel().catch(() => {
          });
          throw new InstallError("\u4E0B\u8F7D\u5185\u5BB9\u5927\u5C0F\u8D85\u51FA\u9650\u5236\uFF0C\u5DF2\u505C\u6B62\u5B89\u88C5\u3002");
        }
        chunks.push(Buffer.from(value));
      }
      return Buffer.concat(chunks, size);
    } catch (error) {
      if (error instanceof InstallError) throw error;
      throw new InstallError("\u4E0B\u8F7D\u4E2D\u65AD\uFF0C\u8BF7\u68C0\u67E5\u516C\u53F8\u7F51\u7EDC\u540E\u91CD\u8BD5\u3002");
    } finally {
      reader.releaseLock();
    }
  }
  async latest(signal) {
    const endpoint = new URL(packages[this.app].replace("/", "%2f"), WELINK_CLI_REGISTRY);
    return metadata(await this.download(endpoint.href, 8 * 1024 * 1024, 30000, signal));
  }
  async inspect(path, online = false, signal) {
    if (this.active) return this.snapshot();
    this.set({ phase: "checking", path });
    this.active = (async () => {
      let current;
      try {
        current = await this.verify(path);
        if (!current) throw new Error();
        const latest = online ? (await this.latest(signal)).version : undefined;
        this.set({ phase: "checked", path, current, latest, update: !!latest && newer(latest, current) });
      } catch (error) {
        this.set({ phase: "error", path, current, message: error instanceof InstallError ? error.message : "无法读取当前组件版本，请重新扫描或选择路径。" });
      }
      return this.snapshot();
    })().finally(() => { this.active = undefined; });
    return this.active;
  }
  async perform({ from, expected, activate, signal } = {}) {
    const previous = this.state;
    const job = join(this.directory, ".install-" + randomUUID());
    const path = this.file;
    let keepBackup = false;
    const backup = join(job, "previous.exe");
    const current = previous.path === from ? previous.current : undefined;
    this.set({ phase: "checking", path: from, current });
    try {
      const meta = await this.latest(signal);
      const exists = async () => {
        try { return (await stat(path)).isFile(); }
        catch (error) { if (error.code === "ENOENT") return false; throw error; }
      };
      const check = async () => {
        signal?.throwIfAborted();
        if (from && (!previous.update || !current || expected !== meta.version || previous.latest !== expected ||
          await this.verify(from) !== current || !newer(meta.version, current)))
          throw new InstallError("组件或软件源版本已变化，请重新检查更新。");
        const installed = await exists();
        if (installed && (!from || (from !== path && !newer(meta.version, await this.verify(path)))))
          throw new InstallError("已存在托管版本，请重新扫描并检查更新。");
        return installed;
      };
      if (from) await check();
      const progress = { version: meta.version, latest: meta.version, path: from, current };
      this.set({ phase: "downloading", ...progress });
      const archive = await this.download(meta.url, 100 * 1024 * 1024, 180000, signal);
      this.set({ phase: "verifying", ...progress });
      if (createHash("sha512").update(archive).digest("base64") !== meta.hash) throw new InstallError("安装包校验不通过，已停止安装，请重试。");
      const data = executable(archive, meta.version, this.app);
      await mkdir(job, { recursive: true });
      const trial = join(job, this.app + "-cli.exe");
      await writeFile(trial, data, { flag: "wx" });
      try {
        const version = await this.verify(trial);
        if (version !== undefined && version !== meta.version) throw new Error();
      } catch {
        throw new InstallError("下载的程序无法运行或版本不匹配，请重试或手动选择工具。");
      }
      const installed = await check();
      if (installed) await copyFile(path, backup);
      signal?.throwIfAborted();
      await rename(trial, path);
      try {
        await activate?.(path, meta.version);
      } catch {
        if (installed) {
          keepBackup = true;
          await rename(backup, path);
          keepBackup = false;
        }
        else await rm(path, { force: true });
        throw new InstallError("未能确认原账号或保存连接，已撤销本次安装。请检查登录状态后重试。");
      }
      this.set({ phase: "done", path, current: meta.version, latest: meta.version, version: meta.version });
    } catch (error) {
      this.set({ phase: "error", path: from, current, message: keepBackup ? "恢复旧版失败，已保留备份文件 " + backup : error instanceof InstallError ? error.message : "安装未完成，请检查安装目录、程序占用及写入权限。" });
    } finally {
      if (!keepBackup && dirname(job) === this.directory) await rm(job, { recursive: true, force: true }).catch(() => {});
    }
    return this.snapshot();
  }
  install(options) {
    return this.active ??= this.perform(options).finally(() => { this.active = undefined; });
  }
}
export class WelinkCliInstaller extends CompanyCliInstaller {
  constructor(directory, request, onState, verify = verifyCli) {
    super("welink", directory, verify, request, onState);
  }
}
export { WELINK_CLI_REGISTRY };
