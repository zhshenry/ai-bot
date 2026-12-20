import test from "node:test";
import { FeedbackWelink } from "./feedback-welink.mjs";
import { stripImageMetadata } from "./feedback-files.mjs";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, matchesGlob, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, inflateSync } from "node:zlib";
import { FeedbackService } from "./feedback-service.mjs";
import { installFeedback } from "./feedback-ipc.mjs";
import { feedbackImageBytes, feedbackImageProblem, feedbackImageType } from "../shared/feedback-images.mjs";
import { createReceiver } from "../scripts/feedback-receiver/server.mjs";
import { readFeedbackPackage } from "../scripts/feedback-receiver/package.mjs";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const image = () => ({ name: "C:\\Users\\private\\截图.png", source: "paste", data: png });
function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "ai-bot-feedback-images-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

test("the desktop package includes the complete native feedback import graph", () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), ".."), seen = new Set(), queue = ["electron/feedback-ipc.mjs"];
  const config = readFileSync(join(root, "electron-builder.yml"), "utf8");
  const entries = [...config.match(/\nfiles:\r?\n([\s\S]+?)\r?\nasar:/)[1].matchAll(/^  - (.+)$/gm)].map(match => match[1].trim().replace(/^["']|["']$/g, ""));
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    assert.ok(entries.some(pattern => !pattern.startsWith("!") && matchesGlob(file, pattern)) && !entries.some(pattern => pattern.startsWith("!") && matchesGlob(file, pattern.slice(1))), `Missing packaged dependency: ${file}`);
    for (const match of readFileSync(join(root, file), "utf8").matchAll(/\bfrom\s+["'](\.[^"']+)["']/g)) queue.push(relative(root, resolve(root, dirname(file), match[1])).replaceAll("\\", "/"));
  }
  assert.ok(seen.has("shared/feedback-images.mjs"));
  assert.ok(seen.has("electron/feedback-files.mjs"));
});

test("image limits inspect bytes rather than extension and keep text-only behavior", t => {
  const service = new FeedbackService(fixture(t), "ai_bot", "test");
  assert.equal(feedbackImageType(png), "image/png");
  assert.equal(feedbackImageProblem(new Uint8Array()), "empty");
  assert.equal(feedbackImageProblem(new Uint8Array(feedbackImageBytes + 1)), "size");
  assert.equal(feedbackImageProblem(Buffer.from("<svg/>")), "type");
  assert.throws(() => service.prepare("test", "test", Array.from({ length: 6 }, image)));
  assert.throws(() => service.prepare("test", "test", [{ ...image(), data: Buffer.from("not an image") }]));
  const record = service.prepare("text only", "test");
  assert.equal(record.attachments, undefined);
  assert.ok(service.packageFile(record.payload.feedbackId).name.endsWith(".json"));
});
test("saved attachments reopen after restart without binary or local paths in diagnostic JSON", t => {
  const directory = fixture(t), service = new FeedbackService(directory, "ai_bot", "test");
  const record = service.prepare("test", "test", [image()]), id = record.payload.feedbackId;
  assert.equal(record.attachments[0].name, "01.png");
  assert.equal(record.attachments[0].label, "截图.png");
  assert.deepEqual(new FeedbackService(directory, "ai_bot", "test").images(id)[0].data, png);
  assert.doesNotMatch(service.payload(id), /attachments|private|base64|image\/png/);
  assert.throws(() => service.images("../../outside"));
});
test("clipboard BMP is normalized to PNG while malformed offsets and selected BMP files are rejected", t => {
  const service = new FeedbackService(fixture(t), "ai_bot", "test"), bmp = Buffer.alloc(58);
  bmp.write("BM"); bmp.writeUInt32LE(58, 2); bmp.writeUInt32LE(54, 10); bmp.writeUInt32LE(40, 14);
  bmp.writeInt32LE(1, 18); bmp.writeInt32LE(1, 22); bmp.writeUInt16LE(1, 26); bmp.writeUInt16LE(24, 28);
  bmp.set([40, 80, 120], 54);
  const record = service.prepare("Clipboard image", "test", [{ name: "clipboard.bmp", source: "paste", data: bmp }]);
  const normalized = service.images(record.payload.feedbackId)[0];
  assert.equal(normalized.type, "image/png"); assert.equal(normalized.name, "01.png");
  let offset = 8; const compressed = [];
  while (offset < normalized.data.length) {
    const size = normalized.data.readUInt32BE(offset);
    if (normalized.data.toString("ascii", offset + 4, offset + 8) === "IDAT") compressed.push(normalized.data.subarray(offset + 8, offset + 8 + size));
    offset += 12 + size;
  }
  assert.deepEqual(inflateSync(Buffer.concat(compressed)), Buffer.from([0, 120, 80, 40, 255]));
  assert.throws(() => service.prepare("Selected BMP", "test", [{ name: "image.bmp", source: "file", data: bmp }]));
  bmp.writeUInt32LE(18, 10);
  assert.throws(() => service.prepare("Malformed BMP", "test", [{ name: "image.bmp", source: "paste", data: bmp }]), /feedback.imageBitmap/);
  assert.equal(service.list().length, 1);
});
test("untrusted windows cannot save or read image attachments through IPC", async t => {
  const handlers = new Map();
  const directory = fixture(t);
  installFeedback({ app: { getPath: () => directory, getAppPath: () => directory }, ipcMain: { handle: (name, action) => handlers.set(name, action) }, allowed: () => false });
  for (const channel of ["prepare", "images"]) {
    await assert.rejects(handlers.get("feedback:" + channel)({ sender: {} }, "untrusted"), /local window/);
  }
});
test("ZIP contains the exact frozen JSON and original image with valid CRC", async t => {
  const directory = fixture(t), service = new FeedbackService(directory, "ai_bot", "test");
  const record = service.prepare("test", "test", [image()]), id = record.payload.feedbackId;
  const file = service.packageFile(id);
  assert.ok(file.name.endsWith(".zip"));
  const entries = new Map();
  let offset = 0;
  while (file.data.readUInt32LE(offset) === 0x04034b50) {
    const size = file.data.readUInt32LE(offset + 18), nameLength = file.data.readUInt16LE(offset + 26), extraLength = file.data.readUInt16LE(offset + 28);
    const start = offset + 30 + nameLength + extraLength, data = file.data.subarray(start, start + size);
    assert.equal(crc32(data) >>> 0, file.data.readUInt32LE(offset + 14));
    entries.set(file.data.toString("utf8", offset + 30, offset + 30 + nameLength), data);
    offset = start + size;
  }
  assert.deepEqual(entries.get("01.png"), png);
  assert.deepEqual(JSON.parse(entries.get(`ai_bot-feedback-${id}.json`)), record.payload);
  const saved = await service.savePackage(id, directory, "maintainer");
  const exported = readFeedbackPackage(readFileSync(saved.handoff.packagePath));
  assert.equal(exported.payload.feedbackId, id);
  assert.deepEqual(exported.images[0].data, png);
  assert.match(service.summary(id, "maintainer"), /zip/);
});
test("intranet sends a summary after the image package is saved, not the image bytes", async t => {
  const directory = fixture(t), service = new FeedbackService(directory, "ai_bot", "test");
  const id = service.prepare("test", "test", [image()]).payload.feedbackId;
  const result = await service.handoff(id, directory, "maintainer", { check: async () => undefined, send: async (_receiver, text) => {
    assert.match(service.list()[0].handoff.packagePath, /\.zip$/);
    assert.match(text, /01\.png/);
    assert.doesNotMatch(text, /base64|iVBOR/);
    return { state: "sent" };
  } });
  assert.equal(result.status, "local");
  assert.equal(result.handoff.state, "sent");
});
test("a failed history write preserves earlier records and removes only the new attachment folder", t => {
  const directory = fixture(t), service = new FeedbackService(directory, "ai_bot", "test");
  const first = service.prepare("Existing feedback", "test");
  service.write = () => { throw new Error("simulated disk failure"); };
  assert.throws(() => service.prepare("New feedback", "test", [image()]));
  assert.deepEqual(service.list().map(item => item.payload.feedbackId), [first.payload.feedbackId]);
  assert.deepEqual(readdirSync(join(directory, "attachments")), []);
});
for (const previousStatus of [undefined, "failed"]) test(`a text receipt with ${previousStatus ?? "missing"} images can be supplemented under the same feedback ID`, async t => {
  const calls = []; let id;
  const service = new FeedbackService(fixture(t), "ai_bot", "test", async (url, options) => {
    calls.push([url, options]);
    return Response.json({ feedbackId: id, status: "submitted", ...(options.method === "POST" || previousStatus ? { images: { count: 1, status: options.method === "POST" ? "submitted" : previousStatus, expiresAt: new Date(Date.now() + 10000).toISOString() } } : {}) });
  });
  const record = service.prepare("test", "test", [image()]); id = record.payload.feedbackId;
  service.records[0].status = "submitted";
  const result = await service.send(id);
  assert.equal(result.images.status, "submitted");
  assert.deepEqual(calls.map(([, options]) => options.method ?? "GET"), ["GET", "POST"]);
  assert.ok(calls[1][0].endsWith("/with-images"));
  assert.equal(JSON.parse(calls[1][1].body.get("feedback")).feedbackId, id);
  assert.deepEqual(Buffer.from(await calls[1][1].body.get("images").arrayBuffer()), png);
});
test("wrong image receipts preserve the prior status and local file", async t => {
  let id;
  const service = new FeedbackService(fixture(t), "ai_bot", "test", async () => Response.json({ feedbackId: id, status: "submitted", images: { count: 2, status: "submitted", expiresAt: "bad" } }));
  id = service.prepare("test", "test", [image()]).payload.feedbackId;
  const result = await service.send(id);
  assert.notEqual(result.status, "submitted");
  assert.ok(result.error);
  assert.deepEqual(service.images(id)[0].data, png);
});
test("real multipart, receiver queue and original bytes share one issue and expire on the server only", async t => {
  const directory = fixture(t); let now = Date.now(), count = 0, section;
  const receiver = createReceiver({ dbPath: join(directory, "queue.db"), clock: () => now, workerInterval: 0,
    github: { create: async (_payload, images) => { count++; section = images; return 12; }, find: async () => null } });
  await new Promise((resolve, reject) => { receiver.server.once("error", reject); receiver.server.listen(0, "127.0.0.1", resolve); });
  const origin = "http://127.0.0.1:" + receiver.server.address().port;
  try {
    const service = new FeedbackService(directory, "ai_bot", "test", (url, options) => fetch(origin + new URL(url).pathname, options));
    const record = service.prepare("test", "test", [image()]), id = record.payload.feedbackId;
    await service.send(id); await receiver.pump();
    assert.equal((await service.refresh(id)).images.status, "submitted");
    await service.send(id); await receiver.pump(); assert.equal(count, 1);
    const path = section.match(/https:[^)]+/)[0].replace("https://139.224.232.131", "");
    const response = await fetch(origin + path);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), png);
    now += 31 * 86400000; receiver.cleanup();
    assert.equal((await fetch(origin + path)).status, 404);
    assert.equal((await service.refresh(id)).images.status, "expired");
    assert.deepEqual(service.images(id)[0].data, png);
  } finally { await receiver.close(); }
});

test("metadata is removed before persistence, same-size attachment replacement is rejected, local deletion leaves exports intact", t => {
  const directory = fixture(t), service = new FeedbackService(directory, "ai_bot", "test");
  const text = Buffer.from("00000007744558745345435245542100000000", "hex");
  const input = Buffer.concat([png.subarray(0, 33), text, png.subarray(33)]);
  const id = service.prepare("screenshot", "files", [{ ...image(), data: input }]).payload.feedbackId;
  assert.deepEqual(service.images(id)[0].data, png);
  const exported = join(directory, "export.zip");
  writeFileSync(exported, service.packageFile(id).data);
  const changed = Buffer.from(png);
  changed[40] ^= 1;
  writeFileSync(join(directory, "attachments", id, "01.png"), changed);
  assert.throws(() => service.packageFile(id), /imageInvalid/);
  assert.throws(() => service.remove("../"), /编号/);
  service.remove(id);
  assert.equal(existsSync(join(directory, "attachments", id)), false);
  assert.ok(existsSync(exported));
  assert.deepEqual(new FeedbackService(directory, "ai_bot", "test").list(), []);
  const jpeg = Buffer.from("ffd8ffe10008534543524554ffda0002ffd9", "hex");
  assert.equal(stripImageMetadata(jpeg, "image/jpeg").toString("hex"), "ffd8ffda0002ffd9");
  const webp = Buffer.from("5249464612000000574542504558494606000000534543524554", "hex");
  assert.equal(stripImageMetadata(webp, "image/webp").toString("hex"), "524946460400000057454250");
  const gif = Buffer.from("4749463839610100010000000021fe06534543524554003b", "hex");
  assert.equal(stripImageMetadata(gif, "image/gif").toString("hex"), "474946383961010001000000003b");
});

for (const scenario of ["json", "zip", "rejected", "unknown", "legacy", "partial"]) {
  test("WeLink summary and exact frozen report, " + scenario, async t => {
    const directory = fixture(t), downloads = join(directory, "downloads");
    let calls = 0, filePath, texts = 0, online = 0;
    const service = new FeedbackService(directory, "ai_bot", "test", async () => { online++; });
    const record = service.prepare("请求超时 ".repeat(470), "chat", scenario === "json" ? [] : [image()], { internalOnly: true, detailed: true });
    const id = record.payload.feedbackId, expected = service.packageFile(id);
    const adapter = new FeedbackWelink(() => "fixture.exe", async (_exe, args) => {
      let stdout = '{"ok":true}';
      if (args[0] === "auth") stdout = "Status: authenticated";
      else if (args.includes("--help")) stdout = scenario === "legacy" ? " --file-id string" : " --file path";
      else if (args.includes("--text")) {
        if (++texts === 2 && scenario === "partial") stdout = "no receipt";
      } else {
        calls++; filePath = args.at(-1);
        assert.deepEqual(args.slice(0, -1), ["im", "send-to-user", "--receiver", "maintainer", "--file"]);
        assert.deepEqual(readFileSync(filePath), expected.data);
        assert.equal(readFeedbackPackage(expected.data).payload.description, record.payload.description);
        if (scenario === "rejected") stdout = '{"success":false}';
        if (scenario === "unknown") stdout = "ok";
      }
      return { code: 0, stdout, stderr: "" };
    });
    const action = () => service.handoff(id, downloads, "maintainer", adapter);
    const [first] = await Promise.all([action(), action()]);
    assert.equal(first.handoff.state, scenario === "partial" ? "unconfirmed" : "sent");
    const state = { legacy: "manual", rejected: "failed", unknown: "unconfirmed", json: "sent", zip: "sent" }[scenario];
    assert.equal(first.handoff.fileState, state);
    if (state === "sent") assert.equal(existsSync(downloads), false);
    else assert.deepEqual(readFileSync(first.handoff.packagePath), expected.data);
    if (filePath) assert.equal(existsSync(filePath), false);
    await new FeedbackService(directory, "ai_bot", "test").handoff(id, downloads, "maintainer", adapter);
    assert.equal(texts, 2);
    assert.equal(calls, ["legacy", "partial"].includes(scenario) ? 0 : 1);
    await service.send(id); await service.refresh(id);
    assert.equal(online, 0);
  });
}

test("IPC enforces company routing even after a saved online preference, logs require opt-in and changing networks cannot leak a saved report", async t => {
  const directory = fixture(t), handlers = new Map();
  let company = false, reads = 0, posts = 0;
  installFeedback({
    app: { getPath: () => directory, getAppPath: () => directory, getVersion: () => "test" },
    ipcMain: { handle: (name, action) => handlers.set(name, action) },
    network: { read: async () => ({ company, online: true, checkedAt: Date.now() }) },
    cli: { resolve: () => "fixture", refresh: async () => {} },
    installer: { snapshot: () => ({ phase: "idle" }) },
    request: async () => { posts++; }, allowed: event => event.trusted,
    logTails: () => { reads++; return {}; }
  });
  const invoke = (name, ...args) => handlers.get("feedback:" + name)({ trusted: true }, ...args);
  await invoke("mode", "online");
  const before = await invoke("prepare", "example", "files");
  assert.equal(reads, 0);
  company = true;
  assert.equal((await invoke("delivery")).channel, "welink");
  await assert.rejects(invoke("send", before.payload.feedbackId, "online"), /networkChanged/);
  const record = await invoke("prepare", "example", "chat", [], { detailed: true });
  assert.equal(reads, 1);
  assert.equal(record.internalOnly, true);
  company = false;
  await assert.rejects(invoke("send", record.payload.feedbackId, "online"), /networkChanged/);
  await invoke("refresh", record.payload.feedbackId);
  assert.equal(posts, 0);
  for (const name of ["clear-expired", "remove"]) await assert.rejects(handlers.get("feedback:" + name)({}, record.payload.feedbackId), /local window/);
});
