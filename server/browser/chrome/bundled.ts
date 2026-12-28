import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { browserBundlePaths, browserBundleSpec } from "../../browser-bundle-release.ts";

const spec = browserBundleSpec("win32-x64");
const checked = new Map<string, string>();

export function windowsBundle(resources: string) {
  return browserBundlePaths(resolve(resources, "browser-engine"), "win32-x64");
}

export function verifyWindowsBundle(env: NodeJS.ProcessEnv) {
  const bundle = windowsBundle(env.AI_BOT_RESOURCES_PATH!);
  const expected = env.AI_BOT_BROWSER_MANIFEST_SHA256;
  const root = realpathSync.native(bundle.directory);
  const refuse = (): never => { throw new Error("AI Bot 内置浏览器文件缺失或校验失败，请修复安装。"); };
  if (!expected || root.toLowerCase() !== bundle.directory.toLowerCase()) return refuse();
  const manifest = readFileSync(bundle.manifest);
  if (createHash("sha256").update(manifest).digest("hex") !== expected) return refuse();
  const { files, ...release } = JSON.parse(manifest.toString("utf8"));
  if (JSON.stringify(release) !== JSON.stringify(spec) || !Array.isArray(files)) return refuse();
  const required = new Set([bundle.chrome, bundle.launcher, bundle.engine]);
  for (const entry of files) {
    if (entry.kind === "directory") continue;
    const path = join(bundle.directory, entry.path);
    const stat = lstatSync(path, { bigint: true });
    if (entry.kind !== "file" || !stat.isFile() || !path.startsWith(bundle.directory + sep)
      || realpathSync.native(path).toLowerCase() !== path.toLowerCase()) return refuse();
    const token = [expected, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(":");
    if (checked.get(path) !== token) {
      const hash = createHash("sha256").update(readFileSync(path)).digest("hex");
      if (hash !== entry.sha256 || (path === bundle.chrome && hash !== spec.chrome.executableSha256)
        || (path === bundle.engine && hash !== spec.engine.sha256)) return refuse();
      checked.set(path, token);
    }
    required.delete(path);
  }
  if (required.size) return refuse();
  return bundle;
}
