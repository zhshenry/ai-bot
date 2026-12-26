import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { brotliCompressSync } from "node:zlib";
import * as tar from "tar";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import * as network from "./github/mcp-network.ts";
import { SERVER_ROOT } from "./proxy-paths.ts";
import { codebuddySupport } from "./drivers/acp/codebuddy.ts";
import { npmPackageOf, serverInstallFor } from "./engine-install.ts";
import { createEngineUpdater } from "./engine-updates.ts";
import { ManagedRuntimes, type RuntimeKind } from "./managed-runtime.ts";
import { resetPathCacheForTests, augmentedPath } from "./env-path.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { buildZip } from "./testing/zip-fixture.ts";

let root = "";
beforeEach(() => { root = mkdtempSync(join(tmpdir(), "aibot-managed-cli-")); });
afterEach(async () => { resetPathCacheForTests(); await removeTempDir(root); vi.restoreAllMocks(); });

function fixture(app: RuntimeKind, archive: Buffer = Buffer.from("binary"), version = "2.5.0") {
  const codex = app === "codex";
  const asset = codex ? "codex-package-x86_64-pc-windows-msvc.tar.gz" : "pi-windows-x64.zip";
  const sha = createHash("sha256").update(archive).digest("hex");
  const integrity = "sha512-" + createHash("sha512").update(archive).digest("base64");
  const pkg = "@xai-official/grok-win32-x64";
  const data = { bytes: archive, sha, integrity, version, external: false, redirect: "", size: archive.length };
  const request = vi.fn<typeof fetch>(async (input, options) => {
    expect(options).toMatchObject({ credentials: "omit", redirect: "manual" });
    expect(new Headers(options?.headers).has("authorization")).toBe(false);
    const url = String(input);
    const tag_name = (codex ? "rust-v" : "v") + data.version;
    if (url.endsWith("/releases/latest")) return Response.json({
      tag_name, draft: false, prerelease: false, assets: [{ name: asset, size: data.size }],
    });
    if (url.endsWith("SHA256SUMS")) return new Response(data.sha + "  " + asset + "\n");
    if (url.endsWith("/latest") && app === "grok") return Response.json({ version, optionalDependencies: { [pkg]: version } });
    if (url.endsWith(pkg + "/" + version)) return Response.json({
      name: pkg, version, dist: { tarball: "https://registry.npmjs.org/" + pkg + "/-/grok-win32-x64-" + version + ".tgz", integrity: data.integrity },
    });
    if (url.endsWith("/stable") || url.endsWith("/latest")) return new Response(data.version);
    if (url.endsWith("/manifest.json")) return Response.json({
      version: data.version, platforms: { "win32-x64": { binary: "claude.exe", checksum: data.sha, size: data.size } },
    });
    if (data.redirect && url.startsWith("https://github.com/")) return Response.redirect(data.redirect);
    return new Response(new Uint8Array(data.bytes));
  });
  const probe = vi.fn(async (path: string) => {
    expect(readFileSync(path, "utf8")).toBe("binary");
    return data.version;
  });
  const options = { base: root, platform: "win32" as const, arch: "x64" as const, fetch: request, probe,
    channel: () => "stable" as const, external: () => data.external };
  const host = new ManagedRuntimes(options);
  return { host, data, request, probe, options };
}

async function pack(entries: Record<string, Buffer | string>) {
  const cwd = join(root, "vendor");
  for (const [name, content] of Object.entries(entries)) {
    mkdirSync(dirname(join(cwd, name)), { recursive: true });
    writeFileSync(join(cwd, name), content);
  }
  const file = join(root, "asset.tgz");
  await tar.c({ cwd, file, gzip: true }, Object.keys(entries));
  return readFileSync(file);
}

it("keeps WorkBuddy Code terminal guidance without silently turning it into an app-managed install", () => {
  expect(codebuddySupport.install?.command?.linux).toContain("@tencent-ai/codebuddy-code");
  expect(npmPackageOf(codebuddySupport.install)).toBeNull();
  expect(serverInstallFor(codebuddySupport.install, true)).toBeNull();
});

it("prefers an existing external CLI, requires the reviewed token and restores only verified copies", async () => {
  const {host, data, options, request, probe} = fixture("claude");
  data.external = true;
  await expect(host.prepare("claude")).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
  data.external = false;
  const plan = await host.prepare("claude");
  expect(plan).toMatchObject({ version: "2.5.0", bytes: 6 });
  expect(request.mock.calls[0][0]).toBe("https://downloads.claude.ai/claude-code-releases/stable");
  expect(request).toHaveBeenCalledTimes(2);
  await expect(host.install("codex", plan.token)).rejects.toThrow();
  await host.install("claude", plan.token);
  await expect(host.install("claude", plan.token)).rejects.toThrow();
  const path = join(root, "agent-runtimes", "claude", "2.5.0", "claude.exe");
  expect(existsSync(path)).toBe(true);
  expect(augmentedPath()).toContain(dirname(path));
  expect(probe).toHaveBeenCalledTimes(1);
  const again = new ManagedRuntimes(options);
  await again.restore();
  expect(again.status("claude").version).toBe("2.5.0");
  resetPathCacheForTests();
  writeFileSync(path, "different");
  const broken = new ManagedRuntimes(options);
  await broken.restore();
  expect(broken.status("claude").version).toBeUndefined();
  expect(augmentedPath()).not.toContain(dirname(path));
});

it("checks the exact size, SHA-256, version and cancellation before switching; removes only its own copy", async () => {
  const { host, data, probe } = fixture("claude");
  await host.install("claude", (await host.prepare("claude")).token);
  data.version = "2.5.1";
  const old = join(root, "agent-runtimes", "claude", "2.5.0", "claude.exe");
  data.bytes = Buffer.from("bad");
  await expect(host.install("claude", (await host.prepare("claude")).token)).rejects.toThrow();
  data.bytes = Buffer.from("tamper");
  await expect(host.install("claude", (await host.prepare("claude")).token)).rejects.toThrow();
  expect(probe).toHaveBeenCalledTimes(1);
  data.bytes = Buffer.from("binary");
  probe.mockResolvedValueOnce("12.5.1");
  await expect(host.install("claude", (await host.prepare("claude")).token)).rejects.toThrow();
  await expect(host.install("claude", (await host.prepare("claude")).token, AbortSignal.abort())).rejects.toThrow();
  expect(host.status("claude").version).toBe("2.5.0");
  expect(readFileSync(old, "utf8")).toBe("binary");
  await host.install("claude", (await host.prepare("claude")).token);
  expect(host.status("claude").version).toBe("2.5.1");
  expect(augmentedPath()).not.toContain(dirname(old));
  const external = join(root, "claude.exe");
  writeFileSync(external, "local");
  data.external = true;
  await host.remove("claude", "2.5.1");
  expect(host.status("claude").version).toBeUndefined();
  expect(readFileSync(external, "utf8")).toBe("local");
});

it("requires all Windows Codex helpers, uses trusted asset redirects and supports opted-in updates", async () => {
  const { host, data, request } = fixture("codex", await pack({
    "codex/bin/codex.exe": "binary", "codex/bin/rg.exe": "rg", "codex/bin/codex-command-runner.exe": "run",
    "codex/bin/codex-windows-sandbox-setup.exe": "setup",
  }));
  data.redirect = "https://other.invalid/anything";
  await expect(host.install("codex", (await host.prepare("codex")).token)).rejects.toThrow();
  expect(request.mock.calls.some(call => String(call[0]).includes("other.invalid"))).toBe(false);
  data.redirect = "https://release-assets.githubusercontent.com/download?signature=test";
  await host.install("codex", (await host.prepare("codex")).token);
  data.version = "2.6.0";
  const updater = createEngineUpdater({
    plans: [{ driverKind:"codex", name:"Codex", npm:"@openai/codex", pin:{target:"0.167.0", minimum:"0.146.0"}, managed:host.codexUpdater() }],
    baseDir:root, statePath:join(root, "state.json"), turnRunning:() => false, log:() => {}, liveCommands:() => [],
  });
  await updater.check();
  expect(host.status("codex").version).toBe("2.5.0");
  await host.autoUpdate("2.5.0", true);
  await updater.check();
  expect(updater.shown("codex").autoUpdated?.version).toBe("2.6.0");
  expect(host.status("codex")).toMatchObject({ version: "2.6.0", auto: true });
  const incomplete = fixture("codex", await pack({ "bin/codex.exe": "binary" }), "2.7.0");
  await expect(incomplete.host.install("codex", (await incomplete.host.prepare("codex")).token)).rejects.toThrow();
  expect(incomplete.probe).not.toHaveBeenCalled();
});

it("uses the Grok main package's matching platform version, verifies SHA-512 before Brotli extraction", async () => {
  const { host, data, request, probe } = fixture("grok", await pack({ "package/bin/grok.exe.br": brotliCompressSync("binary") }), "1.0.116");
  const original = data.integrity;
  data.integrity = "sha512-" + Buffer.alloc(64).toString("base64");
  await expect(host.install("grok", (await host.prepare("grok")).token)).rejects.toThrow();
  expect(probe).not.toHaveBeenCalled();
  data.integrity = original;
  await host.install("grok", (await host.prepare("grok")).token);
  expect(request.mock.calls[1][0]).toBe("https://registry.npmjs.org/@xai-official/grok-win32-x64/1.0.116");
  expect(existsSync(join(root, "agent-runtimes", "grok", "1.0.116", "bin", "grok.exe"))).toBe(true);
});

it("follows only GitHub official runtime attachments through the isolated desktop pipe", async () => {
  const {startGithubMcpNetwork} = await import(pathToFileURL(join(SERVER_ROOT, "../electron/github-mcp-network.mjs")).href);
  const asset = buildZip([{ name: "pi/pi.exe", data:"binary" }]);
  const {options, data, request} = fixture("pi", asset, "1.12.0");
  const service = await startGithubMcpNetwork({fetch:request});
  onTestFinished(() => service.close());
  const route = network.remoteRoute;
  vi.spyOn(network,"remoteRoute").mockImplementation((url) => route(url, {}, network.desktopGrant(url, service.id)));
  const host = new ManagedRuntimes({...options,fetch:undefined});
  data.redirect = "https://other.invalid/tampered";
  await expect(host.install("pi", (await host.prepare("pi")).token)).rejects.toThrow();
  data.redirect = "https://release-assets.githubusercontent.com/download";
  await host.install("pi", (await host.prepare("pi")).token);
  expect(host.status("pi").version).toBe("1.12.0");
  expect(request.mock.calls.every(([url]) => !String(url).includes("other.invalid"))).toBe(true);
});

it.each(["linux", "darwin"] as const)("uses only supported platforms and Linux tar archives on %s", async platform => {
  const asset = await pack({ "pi/pi":"binary" });
  const {options, request, data} = fixture("pi", asset, "1.12.0");
  const host = new ManagedRuntimes({...options,platform,arch:"arm64"});
  if (platform === "darwin") {
    await expect(host.prepare("pi")).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
    return;
  }
  request.mockResolvedValueOnce(Response.json({tag_name:"v1.12.0", draft:false, prerelease:false, assets:[{name:"pi-linux-arm64.tar.gz",size:asset.length}]}));
  request.mockResolvedValueOnce(new Response(data.sha + "  pi-linux-arm64.tar.gz"));
  await host.install("pi", (await host.prepare("pi")).token);
  expect(host.status("pi").version).toBe("1.12.0");
});

it("validates Pi ZIP members before activation", async () => {
  const { host } = fixture("pi", buildZip([{ name: "pi/pi.exe", data: "binary" }]));
  await host.install("pi", (await host.prepare("pi")).token);
  expect(host.status("pi").version).toBe("2.5.0");
  const bad = fixture("pi", buildZip([{ name: "../escaped", data: "tamper" }, {name:"pi.exe",data:"binary"}]), "2.6.0");
  await expect(bad.host.install("pi", (await bad.host.prepare("pi")).token)).rejects.toThrow();
  expect(bad.probe).not.toHaveBeenCalled();
});
