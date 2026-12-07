import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { collectArtifact, downloadArtifact, ensureEvidenceDirectory, extractArtifact } from "./actions-artifact.mjs";

function zip(entries) {
  const local = [], central = []; let offset = 0;
  for (const [path, content, mode = 0] of entries) {
    const name = Buffer.from(path), data = Buffer.from(content), header = Buffer.alloc(30), record = Buffer.alloc(46);
    let crc = 0xffffffff;
    for (const byte of data) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); }
    crc = (crc ^ 0xffffffff) >>> 0;
    header.writeUInt32LE(0x04034b50); header.writeUInt32LE(crc, 14); header.writeUInt32LE(data.length, 18); header.writeUInt32LE(data.length, 22); header.writeUInt16LE(name.length, 26);
    record.writeUInt32LE(0x02014b50); record.writeUInt16LE(0x314, 4); record.writeUInt32LE(crc, 16); record.writeUInt32LE(data.length, 20); record.writeUInt32LE(data.length, 24);
    record.writeUInt16LE(name.length, 28); record.writeUInt32LE((mode * 65536) >>> 0, 38); record.writeUInt32LE(offset, 42);
    local.push(header, name, data); central.push(record, name); offset += header.length + name.length + data.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "aibot-artifact-")); t.after(() => rmSync(root, { recursive: true, force: true }));
  const bytes = zip([["context.json", '{"status":"passed"}\r\n']]);
  const run = { id: 42, run_attempt: 2, head_sha: "a".repeat(40), path: ".github/workflows/ci.yml", status: "completed", conclusion: "success",
    repository: { full_name: "zhshenry/ai-bot" }, head_repository: { full_name: "zhshenry/ai-bot" } };
  const artifact = { id: 7, name: "receipt-42-2", size_in_bytes: bytes.length, digest: "sha256:" + createHash("sha256").update(bytes).digest("hex") };
  const options = { root, repo: "zhshenry/ai-bot", run: structuredClone(run), artifact: structuredClone(artifact), authenticate: () => ({ run, artifact }), sleep: async () => {} };
  return { root, bytes, run, artifact, options };
}

test("a transport interruption retries after authentication and only verified ZIP bytes enter the cache", async t => {
  const f = fixture(t); let downloads = 0, authentications = 0;
  f.options.authenticate = () => { authentications++; return { run: f.run, artifact: f.artifact }; };
  f.options.transfer = async (endpoint, file) => {
    assert.match(endpoint, /artifacts\/7\/zip$/); downloads++;
    const bytes = downloads === 1 ? f.bytes.subarray(0, 20) : f.bytes;
    await downloadArtifact(endpoint, file, { command: process.execPath, args: ["-e",
      `process.stdout.write(Buffer.from('${bytes.toString("base64")}', 'base64'));` + (downloads === 1 ? "process.stderr.write('unexpected EOF');process.exitCode=1;" : "") ] });
  };
  const first = await collectArtifact(f.options), before = authentications;
  assert.equal(downloads, 2); assert.equal(readFileSync(join(first.directory, "context.json"), "utf8"), '{"status":"passed"}\r\n');
  const next = await collectArtifact(f.options);
  assert.equal(downloads, 2); assert.ok(authentications > before); assert.notEqual(first.directory, next.directory);
  writeFileSync(first.archive, "corruption");
  await assert.rejects(collectArtifact(f.options), /Cached artifact SHA256 mismatch/);
  assert.equal(downloads, 2);
});

test("changed attempts, sources, digests and permission failures never fall back to cached reports", async t => {
  for (const change of [f => { f.run.run_attempt++; }, f => { f.run.head_sha = "b".repeat(40); },
    f => { f.artifact.digest = "sha256:" + "f".repeat(64); }, f => { f.artifact.expired = true; },
    f => { f.run.repository.full_name = "else/repo"; }]) {
    const f = fixture(t); f.options.transfer = async (endpoint, file) => writeFileSync(file, f.bytes);
    await collectArtifact(f.options); change(f);
    await assert.rejects(collectArtifact(f.options), /source or run attempt changed/);
  }
  const f = fixture(t); let calls = 0;
  f.options.transfer = async () => { calls++; throw new Error("HTTP 403 forbidden after upstream timeout"); };
  await assert.rejects(collectArtifact(f.options), /403/); assert.equal(calls, 1);
  f.options.transfer = async (endpoint, file) => { calls++; writeFileSync(file, "wrong bytes"); };
  await assert.rejects(collectArtifact(f.options), /Downloaded artifact SHA256 mismatch/); assert.equal(calls, 2);
});

test("transient failures stop after three attempts and reauthenticate before each download", async t => {
  const f = fixture(t); let calls = 0;
  f.options.transfer = async () => { calls++; throw new Error("TLS handshake timeout"); };
  await assert.rejects(collectArtifact(f.options), /TLS/); assert.equal(calls, 3);
});

test("a rerun during an interrupted transfer stops recovery before downloading another attempt", async t => {
  const f = fixture(t); let calls = 0;
  f.options.transfer = async () => { calls++; f.run.run_attempt++; throw new Error("unexpected EOF"); };
  await assert.rejects(collectArtifact(f.options), /source or run attempt changed/); assert.equal(calls, 1);
});

test("owned download processes are stopped on first-byte and stalled-read deadlines, without leaking signed URLs", async t => {
  const f = fixture(t);
  for (const [script, timeout] of [["setInterval(()=>{},1000)", /first-byte timeout/], ["process.stdout.write('partial');setInterval(()=>{},1000)", /stalled-read timeout/]]) {
    await assert.rejects(downloadArtifact("unused", join(f.root, Math.random() + ".partial"), {
      command: process.execPath, args: ["-e", script], firstByteMs: 500, stallMs: 50,
    }), timeout);
  }
  await assert.rejects(downloadArtifact("unused", join(f.root, "failed.partial"), {
    command: process.execPath, args: ["-e", "process.stderr.write('HTTP 403 https://signed.example/a?secret=private');process.exit(1)"],
  }), error => /403/.test(error.message) && !/private|signed.example/.test(error.message));
});

test("ZIP paths, case collisions and symlinks are refused before writing evidence", async t => {
  const f = fixture(t), file = join(f.root, "unsafe.zip");
  for (const entries of [[["../escape.json", "x"]], [["/absolute.json", "x"]], [["C:/escape.json", "x"]],
    [["a.json", "x"], ["A.json", "x"]], [["link", "target", 0xa1ff]], [["NUL.txt", "x"]]]) {
    writeFileSync(file, zip(entries)); await assert.rejects(extractArtifact(file, join(f.root, "out")), /Unsafe/);
  }
  assert.equal(existsSync(join(f.root, "escape.json")), false);
});

test("an existing parent junction cannot redirect cache writes outside the workspace", t => {
  const f = fixture(t), target = join(f.root, "outside"); mkdirSync(target);
  symlinkSync(target, join(f.root, "linked"), process.platform === "win32" ? "junction" : "dir");
  assert.throws(() => ensureEvidenceDirectory(f.root, join(f.root, "linked/cache")), /symbolic link or junction/);
  assert.equal(existsSync(join(target, "cache")), false);
});
