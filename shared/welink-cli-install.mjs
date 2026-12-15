// Adapted from AI HUB-Huawei core/company-assistant/welink-install.js (MIT), copyright 2026 Claude Session Hub Contributors.
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
const WELINK_CLI_REGISTRY = "https://cmc.centralrepo.rnd.huawei.com/artifactory/api/npm/product_npm/";
const PACKAGE_NAME = "@welink/welink-cli";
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
function executable(archive, version) {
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
      if (name === "package/welink-cli.exe") {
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
  if (info?.name !== PACKAGE_NAME || info?.version !== version) throw new InstallError("\u5B89\u88C5\u5305\u540D\u79F0\u6216\u7248\u672C\u4E0E\u8F6F\u4EF6\u6E90\u4E0D\u4E00\u81F4\u3002");
  if (!exe || exe.length < 2 || exe[0] !== 77 || exe[1] !== 90) throw new InstallError("\u5B89\u88C5\u5305\u91CC\u6CA1\u6709 Windows \u7248 welink-cli.exe\u3002");
  return exe;
}
const verifyCli = (file) => new Promise((resolve2, reject) => {
  execFile(file, ["--version"], { windowsHide: true, timeout: 15e3, maxBuffer: 256 * 1024 }, (error) => error ? reject(error) : resolve2());
});
class WelinkCliInstaller {
  constructor(directory, request = fetch, onState = () => {
  }, verify = verifyCli) {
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
  async download(url, limit, timeout) {
    let response;
    try {
      response = await this.request(url, { redirect: "error", signal: AbortSignal.timeout(timeout), headers: { accept: "application/json, application/octet-stream" } });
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
  async perform() {
    const job = join(this.directory, ".install-" + randomUUID());
    this.set({ phase: "checking", message: "\u6B63\u5728\u67E5\u8BE2 WeLink \u547D\u4EE4\u884C\u5DE5\u5177\u7248\u672C\u2026" });
    try {
      const meta = metadata(await this.download(new URL("@welink%2fwelink-cli", WELINK_CLI_REGISTRY).href, 8 * 1024 * 1024, 3e4));
      this.set({ phase: "downloading", message: `\u6B63\u5728\u4E0B\u8F7D WeLink \u547D\u4EE4\u884C\u5DE5\u5177 ${meta.version}\u2026`, version: meta.version });
      const archive = await this.download(meta.url, 100 * 1024 * 1024, 18e4);
      this.set({ phase: "verifying", message: "\u6B63\u5728\u6821\u9A8C\u5E76\u68C0\u67E5\u7A0B\u5E8F\u80FD\u5426\u8FD0\u884C\u2026", version: meta.version });
      if (createHash("sha512").update(archive).digest("base64") !== meta.hash) throw new InstallError("\u5B89\u88C5\u5305\u6821\u9A8C\u4E0D\u901A\u8FC7\uFF0C\u5DF2\u505C\u6B62\u5B89\u88C5\uFF0C\u8BF7\u91CD\u8BD5\u3002");
      const data = executable(archive, meta.version);
      await mkdir(job, { recursive: true });
      const trial = join(job, "welink-cli.exe");
      await writeFile(trial, data, { flag: "wx" });
      try {
        await this.verify(trial);
      } catch {
        throw new InstallError("\u4E0B\u8F7D\u7684\u7A0B\u5E8F\u65E0\u6CD5\u8FD0\u884C\uFF0C\u53EF\u80FD\u88AB\u5B89\u5168\u8F6F\u4EF6\u62E6\u622A\u3002\u8BF7\u91CD\u8BD5\u6216\u624B\u52A8\u9009\u62E9\u5DE5\u5177\u3002");
      }
      await rename(trial, join(this.directory, "welink-cli.exe"));
      this.set({ phase: "done", message: `WeLink \u547D\u4EE4\u884C\u5DE5\u5177 ${meta.version} \u5DF2\u5B89\u88C5\uFF0C\u53D1\u9001\u524D\u4F1A\u68C0\u67E5\u767B\u5F55\u72B6\u6001\u3002`, version: meta.version });
    } catch (error) {
      this.set({ phase: "error", message: error instanceof InstallError ? error.message : "\u5B89\u88C5\u672A\u5B8C\u6210\uFF0C\u8BF7\u786E\u8BA4\u5B89\u88C5\u76EE\u5F55\u53EF\u5199\u540E\u91CD\u8BD5\uFF0C\u6216\u624B\u52A8\u9009\u62E9\u5DE5\u5177\u3002" });
    } finally {
      if (dirname(job) === this.directory) await rm(job, { recursive: true, force: true }).catch(() => {
      });
    }
    return this.snapshot();
  }
  install() {
    return this.active ??= this.perform().finally(() => {
      this.active = void 0;
    });
  }
}
export {
  WELINK_CLI_REGISTRY,
  WelinkCliInstaller
};
