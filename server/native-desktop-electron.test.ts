import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { build } from "esbuild";
import { expect, it } from "vitest";
import { removeTempDir } from "./testing/cleanup.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const require = createRequire(import.meta.url);

it.skipIf(process.platform !== "win32")("discovers and resolves DSH's real ASAR layout in Electron utility and Node modes", async () => {
  const directory = mkdtempSync(join(tmpdir(), "aibot-dsh-electron-"));
  try {
    const base = join(directory, "Local", "Programs", "DeepSeek Harness"), resources = join(base, "resources");
    const shim = join(resources, "runtime", "cli", "bin", "dsh.cmd"), archive = join(resources, "app.asar");
    const source = join(directory, "archive-source");
    mkdirSync(dirname(shim), { recursive: true }); mkdirSync(source);
    writeFileSync(join(base, "DeepSeek Harness.exe"), "fixture-executable");
    writeFileSync(join(source, "cli.js"), "process.exit(0)");
    const builder = createRequire(require.resolve("electron-builder/package.json"));
    const asar = createRequire(builder.resolve("app-builder-lib/package.json"))("@electron/asar") as { createPackage(source: string, archive: string): Promise<void> };
    await asar.createPackage(source, archive);
    writeFileSync(shim, '@echo off\r\nset "ELECTRON_RUN_AS_NODE=1"\r\n"%~dp0..\\..\\..\\..\\DeepSeek Harness.exe" --expose-internals "%~dp0..\\..\\..\\app.asar\\cli.js" %*\r\n');
    const invalid = join(directory, "ProgramFiles", "DeepSeek Harness");
    mkdirSync(join(invalid, "resources", "app.asar"), { recursive: true });
    mkdirSync(join(invalid, "resources", "runtime", "cli", "bin"), { recursive: true });
    writeFileSync(join(invalid, "DeepSeek Harness.exe"), "fixture-executable");
    writeFileSync(join(invalid, "resources", "runtime", "cli", "bin", "dsh.cmd"), "fixture-shim");
    const entry = `import fs from 'node:fs';
      import {scanNativeDesktop} from ${JSON.stringify(join(root, "server/native-desktop.ts"))};
      import {resolveCliSpawn} from ${JSON.stringify(join(root, "server/env-path.ts"))};
      fs.writeFileSync(process.env.PROBE_RESULT, JSON.stringify({directory:fs.statSync(${JSON.stringify(archive)}).isDirectory(),
        candidates:scanNativeDesktop().deepseekAgent,spawn:resolveCliSpawn(${JSON.stringify(shim)},['--version'])}));
      process.exit(0);`;
    await build({ stdin: { contents: entry, resolveDir: root, loader: "ts" }, bundle: true, platform: "node", format: "cjs", outfile: join(directory, "probe.cjs"), logLevel: "silent" });
    const main = join(directory, "main.cjs");
    writeFileSync(main, `const {app,utilityProcess}=require('electron');
      app.setPath('userData',${JSON.stringify(join(directory, "electron-home"))});app.disableHardwareAcceleration();
      app.whenReady().then(()=>{const child=utilityProcess.fork(${JSON.stringify(join(directory, "probe.cjs"))},[],{env:{...process.env}});
        child.on('exit',code=>app.exit(code??1));setTimeout(()=>{child.kill();app.exit(2)},15000).unref();});`);
    const env: NodeJS.ProcessEnv = { ...process.env, HOME: directory, USERPROFILE: directory, LOCALAPPDATA: join(directory, "Local"), APPDATA: join(directory, "Roaming"), ProgramFiles: join(directory, "ProgramFiles"), AI_BOT_DATA_DIR: join(directory, "data") };
    delete env.ELECTRON_RUN_AS_NODE;
    const utilityFile = join(directory, "utility.json"), nodeFile = join(directory, "node.json");
    await promisify(execFile)(require("electron") as string, [main], { env: { ...env, PROBE_RESULT: utilityFile }, windowsHide: true, timeout: 20_000 });
    const result = JSON.parse(readFileSync(utilityFile, "utf8"));
    expect(result.directory).toBe(true);
    expect(result.candidates).toEqual([shim]);
    expect(result.spawn).toEqual({ command: join(base, "DeepSeek Harness.exe"), args: ["--expose-internals", join(archive, "cli.js"), "--version"], env: { ELECTRON_RUN_AS_NODE: "1" } });
    await promisify(execFile)(require("electron") as string, [join(directory, "probe.cjs")], { env: { ...env, ELECTRON_RUN_AS_NODE: "1", PROBE_RESULT: nodeFile }, windowsHide: true, timeout: 15_000 });
    const nodeResult = JSON.parse(readFileSync(nodeFile, "utf8"));
    expect(nodeResult.directory).toBe(true);
    expect(nodeResult.candidates).toEqual([shim]);
    expect(nodeResult.spawn).toEqual(result.spawn);
  } finally { await removeTempDir(directory); }
}, 30_000);
