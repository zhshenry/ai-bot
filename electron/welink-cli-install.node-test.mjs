import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { cliVersion, CompanyCliInstaller, WelinkCliInstaller, WELINK_CLI_REGISTRY } from "../shared/welink-cli-install.mjs";
import { WelinkCli } from "../shared/welink-cli.mjs";
const version = "1.0.20";
const exe = Buffer.concat([Buffer.from("MZ"), Buffer.alloc(2e3, 7)]);
function entry(name, body, type = "0") {
  const header = Buffer.alloc(512);
  header.write(name, 0, 100);
  header.write(body.length.toString(8).padStart(11, "0") + "\0", 124);
  header.fill(32, 148, 156);
  header.write(type, 156);
  header.write(header.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, "0") + "\0 ", 148);
  return Buffer.concat([header, body, Buffer.alloc((512 - body.length % 512) % 512)]);
}
function archive(name = "@welink/welink-cli", packageVersion = version, executable = exe, executablePath = "package/welink-cli.exe", type = "0") {
  return gzipSync(Buffer.concat([
    entry("package/package.json", Buffer.from(JSON.stringify({ name, version: packageVersion }))),
    entry("package/postinstall.js", Buffer.from("must never execute")),
    entry(executablePath, executable, type),
    Buffer.alloc(1024)
  ]));
}
function fixture(t, tgz = archive(), dist = {}) {
  const root = mkdtempSync(join(tmpdir(), "feedback-cli-install-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const directory = join(root, "tools", "welink");
  const meta = { "dist-tags": { latest: version }, versions: { [version]: { dist: {
    tarball: new URL("@welink/welink-cli/-/welink-cli-1.0.20.tgz", WELINK_CLI_REGISTRY).href,
    integrity: "sha512-" + createHash("sha512").update(tgz).digest("base64"),
    ...dist
  } } } };
  const calls = [], phases = [];
  const request = async (input, init) => {
    const url = String(input);
    calls.push(url);
    assert.equal(init?.redirect, "error");
    assert.ok(init?.signal);
    return url.endsWith(".tgz") ? new Response(tgz) : Response.json(meta);
  };
  return {
    root,
    directory,
    meta,
    calls,
    phases,
    request,
    installer: (verify = async (file) => {
      assert.deepEqual(readFileSync(file), exe);
    }, fetcher = request) => new WelinkCliInstaller(directory, fetcher, (state) => phases.push(state), verify)
  };
}
test("one click downloads the scoped internal package, verifies it, and installs only the executable", async (t) => {
  const f = fixture(t), installer = f.installer();
  const first = installer.install(), duplicate = installer.install();
  assert.equal(first, duplicate);
  assert.equal((await first).phase, "done");
  assert.equal(installer.snapshot().version, version);
  assert.deepEqual(f.phases.map((state) => state.phase), ["checking", "downloading", "verifying", "done"]);
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[0], new URL("@welink%2fwelink-cli", WELINK_CLI_REGISTRY).href);
  assert.deepEqual(readdirSync(f.directory), ["welink-cli.exe"]);
  assert.deepEqual(readFileSync(join(f.directory, "welink-cli.exe")), exe);
  const cli = new WelinkCli(join(f.root, "feedback"), [join(f.root, "tools")], { PATH: "", ProgramFiles: join(f.root, "Program Files") }, async () => []);
  assert.equal(cli.resolve(), join(f.directory, "welink-cli.exe"));
  cli.select();
  assert.equal(cli.resolve(), join(f.directory, "welink-cli.exe"));
});
test("a bad checksum stops before writing or running any downloaded executable", async (t) => {
  const f = fixture(t, archive(), { integrity: "sha512-" + Buffer.alloc(64, 1).toString("base64") });
  let verified = false;
  const result = await f.installer(async () => {
    verified = true;
  }).install();
  assert.equal(result.phase, "error");
  assert.match(result.message, /校验/);
  assert.equal(verified, false);
  assert.deepEqual(readdirSync(f.root), []);
});
test("foreign, insecure or incomplete package metadata cannot select a download", async (t) => {
  for (const dist of [
    { tarball: "https://other.example/cli.tgz" },
    { tarball: "http://cmc.centralrepo.rnd.huawei.com/cli.tgz" },
    { integrity: "" },
    { tarball: "https://cmc.centralrepo.rnd.huawei.com:444/cli.tgz" }
  ]) {
    const f2 = fixture(t, archive(), dist);
    assert.equal((await f2.installer().install()).phase, "error");
    assert.equal(f2.calls.length, 1);
  }
  const f = fixture(t);
  f.meta["dist-tags"].latest = "../outside";
  assert.equal((await f.installer().install()).phase, "error");
  assert.equal(f.calls.length, 1);
});
test("package identity, version and Windows executable must match before extraction", async (t) => {
  const packages = [
    archive("other-package"),
    archive("@welink/welink-cli", "1.0.19"),
    archive("@welink/welink-cli", version, Buffer.from("ELF")),
    archive("@welink/welink-cli", version, exe, "../welink-cli.exe"),
    archive("@welink/welink-cli", version, exe, "package/welink-cli.exe", "2"),
    Buffer.from("not gzip")
  ];
  for (const tgz of packages) {
    const f = fixture(t, tgz);
    let verified = false;
    const result = await f.installer(async () => {
      verified = true;
    }).install();
    assert.equal(result.phase, "error");
    assert.equal(verified, false);
    assert.deepEqual(readdirSync(f.root), []);
  }
});
test("an invalid tar header or truncated entry is rejected even when the archive checksum matches", async (t) => {
  const header = entry("package/welink-cli.exe", exe);
  header[0] ^= 1;
  for (const tgz of [gzipSync(header), gzipSync(entry("package/welink-cli.exe", exe).subarray(0, 600))]) {
    const f = fixture(t, tgz);
    assert.equal((await f.installer().install()).phase, "error");
    assert.deepEqual(readdirSync(f.root), []);
  }
});
test("a failed executable check preserves an existing tool and cleans up only its new staging folder", async (t) => {
  const f = fixture(t);
  mkdirSync(f.directory, { recursive: true });
  writeFileSync(join(f.directory, "welink-cli.exe"), "previous tool");
  writeFileSync(join(f.directory, "keep.txt"), "user file");
  const result = await f.installer(async () => {
    throw new Error("private output token=secret");
  }).install();
  assert.equal(result.phase, "error");
  assert.match(result.message, /运行/);
  assert.ok(!result.message.includes("secret"));
  assert.equal(readFileSync(join(f.directory, "welink-cli.exe"), "utf8"), "previous tool");
  assert.deepEqual(readdirSync(f.directory).sort(), ["keep.txt", "welink-cli.exe"]);
});
test("network, login and proxy failures provide a retry action without exposing response bodies", async (t) => {
  for (const status of [401, 403, 407, 504]) {
    const f2 = fixture(t);
    const result = await f2.installer(void 0, async () => new Response("private token=secret", { status })).install();
    assert.equal(result.phase, "error");
    assert.ok(!result.message.includes("secret"));
    assert.match(result.message, status === 407 ? /代理/ : /软件源/);
  }
  const f = fixture(t);
  let failed = true;
  const installer = f.installer(void 0, async (input, init) => {
    if (failed) throw new Error("private connection details");
    return f.request(input, init);
  });
  assert.match((await installer.install()).message, /公司内网|VPN/);
  failed = false;
  assert.equal((await installer.install()).phase, "done");
});
test("advertised and streamed size limits stop oversized downloads", async (t) => {
  const f = fixture(t);
  for (const response of [
    new Response("small", { headers: { "content-length": String(8 * 1024 * 1024 + 1) } }),
    new Response(Buffer.alloc(8 * 1024 * 1024 + 1))
  ]) {
    const result = await f.installer(void 0, async () => response).install();
    assert.equal(result.phase, "error");
    assert.match(result.message, /过大|大小/);
  }
});
test("an HTML network-confirmation page is not treated as package metadata", async (t) => {
  const f = fixture(t);
  const result = await f.installer(void 0, async () => new Response("<html>login</html>")).install();
  assert.equal(result.phase, "error");
  assert.match(result.message, /包信息/);
});

test("CodeHub uses the native Windows package and upgrades only a managed copy", async t => {
  const f = fixture(t, archive("@codehub/codehub-cli-windows-amd64", version, exe, "package/codehub-cli.exe"));
  const from = join(f.root, "codehub-cli.exe");
  writeFileSync(from, "external");
  const installer = new CompanyCliInstaller("codehub", join(f.root, "managed"), async file => {
    if (file === from) return cliVersion("CodeHub CLI v1.0.9");
    assert.deepEqual(readFileSync(file), exe);
    return version;
  }, f.request);
  assert.equal((await installer.inspect(from)).current, "1.0.9");
  assert.equal(f.calls.length, 0);
  assert.equal((await installer.inspect(from, true)).update, true);
  assert.deepEqual(f.calls, [WELINK_CLI_REGISTRY + "@codehub%2fcodehub-cli-windows-amd64"]);
  const result = await installer.install({ from, expected: version });
  assert.equal(result.phase, "done");
  assert.deepEqual(readFileSync(installer.file), exe);
  assert.equal(readFileSync(from, "utf8"), "external");
  assert.equal((await installer.inspect(installer.file, true)).update, false);
});
test("failed account validation restores the previous managed file and permits retry", async t => {
  const f = fixture(t);
  const installer = new CompanyCliInstaller("welink", f.directory, async file => readFileSync(file, "utf8") === "old" ? "1.0.19" : version, f.request);
  mkdirSync(f.directory, { recursive: true });
  const from = installer.file;
  writeFileSync(from, "old");
  await installer.inspect(from, true);
  const failed = await installer.install({ from, expected: version, activate: async file => {
    assert.deepEqual(readFileSync(file), exe);
    throw new Error("private diagnostic");
  } });
  assert.equal(failed.phase, "error");
  assert.match(failed.message, /撤销/);
  assert.equal(readFileSync(from, "utf8"), "old");
  assert.deepEqual(readdirSync(f.directory), ["welink-cli.exe"]);
  await installer.inspect(from, true);
  assert.equal((await installer.install({ from, expected: version })).phase, "done");
  assert.deepEqual(readFileSync(from), exe);
});
test("version checks reject downgrades, changed versions, wrong binaries and wrong package identity", async t => {
  const f = fixture(t);
  let current = "1.0.21";
  const from = join(f.root, "welink-cli.exe");
  const installer = new CompanyCliInstaller("welink", f.directory, async file => file === from ? current : "1.0.8", f.request);
  const upgrade = () => installer.install({ from, expected: version });
  assert.equal((await installer.inspect(from, true)).update, false);
  assert.equal((await upgrade()).phase, "error");
  current = "1.0.20-rc.2";
  assert.equal((await installer.inspect(from, true)).update, true);
  current = "1.0.19";
  assert.equal((await upgrade()).phase, "error");
  await installer.inspect(from, true);
  assert.equal((await installer.install({ from, expected: "1.0.22" })).phase, "error");
  assert.ok(f.calls.every(url => !url.endsWith(".tgz")));
  assert.equal((await installer.install()).phase, "error");
  const other = new CompanyCliInstaller("codehub", f.directory, async () => version, f.request);
  assert.equal((await other.install()).phase, "error");
});
