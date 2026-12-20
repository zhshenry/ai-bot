import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { liveBridgeDirectory } from "./native-live-bridge.ts";
import { SPAWNED_PROXIES } from "./proxy-paths.ts";

export function liveExtensionFiles(application: "pi" | "deepseek", home: string) {
  const source = application === "pi" ? SPAWNED_PROXIES.piControlExtension : SPAWNED_PROXIES.dshControlPlugin;
  let contents = readFileSync(source, "utf8");
  const root = realpathSync(home), directory = application === "pi" ? join(root, "extensions", "aibot-control") : join(root, "aibot-control", "plugin");
  const files: Array<{ path: string; contents: string }> = [];
  if (source.endsWith(".ts")) {
    contents = stripTypeScriptTypes(contents).replace(/from ["'](?:\.\.\/|\.\/)native-live-bridge\.ts["']/g, 'from "./runtime.mjs"');
    const runtime = stripTypeScriptTypes(readFileSync(SPAWNED_PROXIES.nativeLiveBridge, "utf8"));
    files.push({ path: join(directory, "runtime.mjs"), contents: runtime });
  }
  const moduleFile = join(directory, application === "pi" ? "index.ts" : "index.mjs");
  files.push({ path: moduleFile, contents });
  const digest = (value: string) => createHash("sha256").update(value).digest("hex");
  return { files, moduleFile, moduleHash: digest(contents), runtimeHash: digest(files[0].contents) };
}

export function writeOwnedFile(home: string, path: string, contents: string): void {
  const root = realpathSync(home), parents: string[] = [];
  let parent = dirname(path);
  while (parent !== root) { if (parents.length > 8 || dirname(parent) === parent) throw new Error("Invalid native extension path."); parents.push(parent); parent = dirname(parent); }
  for (const directory of parents.reverse()) {
    try { const stat = lstatSync(directory); if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("Native extension directory is redirected."); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; mkdirSync(directory, { mode: 0o700 }); }
  }
  try {
    if (lstatSync(path).isSymbolicLink() || readFileSync(path, "utf8") !== contents) throw new Error("A different native extension already exists at this path. It was left unchanged.");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    writeFileSync(path, contents, { mode: 0o600, flag: "wx" });
  }
}

export function installLiveExtension(application: "pi" | "deepseek", home: string, cli: string) {
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const source = liveExtensionFiles(application, home);
  for (const file of source.files) {
    try { if (lstatSync(file.path).isSymbolicLink() || readFileSync(file.path, "utf8") !== file.contents) throw new Error("A different native extension already exists at this path. It was left unchanged."); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  }
  for (const file of source.files) writeOwnedFile(home, file.path, file.contents);
  if (application === "pi") return { status: "extensionInstalled", hint: "In the original Pi terminal, run /reload or restart Pi once. Then use active_list and status. Existing unbridged processes remain protected." };
  const patchFile = join(liveBridgeDirectory(home), "bridge.patch.yml");
  const patch = JSON.stringify([{ insert: [{ id: "aibot-session-control", name: pathToFileURL(source.moduleFile).href, config: { home: realpathSync(home), entry: cli } }] }], null, 2);
  writeOwnedFile(home, patchFile, patch);
  return { status: "pluginInstalled", patchFile,
    hint: "Load this --patch file in the original DSH Web/Remote Host, then restart that Host once. It needs the native sessionController and typertGateway services. A separate ACP process cannot control that Host." };
}
