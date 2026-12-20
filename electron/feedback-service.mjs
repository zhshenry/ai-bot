import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { arch, platform, release } from "node:os";
import { feedbackEvents, feedbackSummary, redactFeedback } from "../shared/feedback.mjs";
import { feedbackImageBytes, feedbackImageLimit, feedbackImageName, feedbackImageProblem, feedbackImageType } from "../shared/feedback-images.mjs";
import { bmpToPng, zipStore } from "./feedback-files.mjs";
const FEEDBACK_ORIGIN = "https://139.224.232.131";
const validId = (value) => typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
let recorder;
function recordFeedbackEvent(event) {
  try {
    recorder?.(event);
  } catch {
  }
}
class FeedbackService {
  constructor(directory, product, version, request = fetch) {
    this.product = product;
    this.version = version;
    this.request = request;
    this.directory = directory;
    mkdirSync(directory, { recursive: true });
    this.historyPath = join(directory, "feedback-history.json");
    this.eventsPath = join(directory, "feedback-events.json");
    this.records = this.read(this.historyPath);
    this.events = this.read(this.eventsPath).slice(-100);
    recorder = (event) => this.record(event);
    this.record({ stage: "application-start", status: "ready" });
  }
  product;
  version;
  request;
  records;
  events;
  active = /* @__PURE__ */ new Map();
  historyPath;
  eventsPath;
  read(path) {
    if (!existsSync(path)) return [];
    const value = JSON.parse(readFileSync(path, "utf8"));
    if (!Array.isArray(value)) throw new Error("\u65E0\u6CD5\u8BFB\u53D6\u672C\u673A\u53CD\u9988\u8BB0\u5F55\uFF0C\u8BF7\u4FDD\u7559\u539F\u6587\u4EF6\u540E\u91CD\u8BD5\u3002");
    return value;
  }
  write(path, value) {
    writeFileSync(path + ".tmp", JSON.stringify(value), { mode: 384 });
    renameSync(path + ".tmp", path);
  }
  record(event) {
    const clean = { time: (/* @__PURE__ */ new Date()).toISOString() };
    for (const key of ["stage", "status", "errorCode", "messageId", "operationId", "toolCallId", "tool", "targetId", "itemId"]) {
      if (typeof event[key] === "string") clean[key] = redactFeedback(event[key].slice(0, 160));
    }
    if (Array.isArray(event.selectedItemIds)) clean.selectedItemIds = event.selectedItemIds.slice(0, 20).filter((id) => typeof id === "string").map((id) => id.slice(0, 160));
    this.events = [...this.events.slice(-99), clean];
    this.write(this.eventsPath, this.events);
  }
  list() {
    return structuredClone(this.records);
  }
  async delete(id) {
    this.get(id);
    for (;;) {
      const inflight = this.active.get(id);
      if (inflight) {
        await inflight.then(() => undefined, () => undefined);
        continue;
      }
      let ran = false;
      const result = await this.exclusive(id, async () => {
        ran = true;
        this.get(id);
        const next = this.records.filter((item) => item.payload.feedbackId !== id);
        this.write(this.historyPath, next);
        this.records = next;
        return this.list();
      });
      if (ran) return result;
    }
  }
  prepare(description, page, images = []) {
    if (typeof description !== "string" || !description.trim() || description.length > 4e3 || typeof page !== "string" || page.length > 160) throw new Error("\u8BF7\u586B\u5199 1\u20134000 \u5B57\u7684\u95EE\u9898\u63CF\u8FF0\u3002");
    if (this.records.length >= 100) throw new Error("\u672C\u673A\u5DF2\u4FDD\u5B58 100 \u6761\u53CD\u9988\uFF0C\u8BF7\u5148\u5907\u4EFD\u5E76\u6574\u7406\u53CD\u9988\u5386\u53F2\u3002");
    const attachments = this.incomingImages(images);
    const record = {
      payload: {
        feedbackId: randomUUID(),
        product: this.product,
        appVersion: this.version,
        description: redactFeedback(description.trim()).slice(0, 4e3),
        diagnostics: {
          platform: platform(),
          arch: arch(),
          osVersion: release(),
          electronVersion: process.versions.electron ?? "",
          nodeVersion: process.versions.node,
          page: redactFeedback(page),
          events: feedbackEvents(this.events)
        }
      },
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      status: "local",
      ...(attachments.length ? { attachments: attachments.map(({ data, ...metadata }) => ({ ...metadata, bytes: data.length })) } : {})
    };
    while (Buffer.byteLength(JSON.stringify(record.payload, null, 2), "utf8") > 64e3 && record.payload.diagnostics.events.length) record.payload.diagnostics.events.shift();
    const next = [record, ...this.records];
    let attachmentFolder;
    try {
      if (attachments.length) {
        const directory = this.attachmentDirectory(record.payload.feedbackId);
        mkdirSync(join(this.directory, "attachments"), { recursive: true, mode: 0o700 });
        mkdirSync(directory, { mode: 0o700 });
        attachmentFolder = directory;
        for (const image of attachments) writeFileSync(join(directory, image.name), image.data, { mode: 0o600, flag: "wx" });
      }
      this.write(this.historyPath, next);
    } catch (error) {
      if (attachmentFolder) rmSync(this.attachmentDirectory(record.payload.feedbackId), { recursive: true, force: true });
      throw error;
    }
    this.records = next;
    return structuredClone(record);
  }
  incomingImages(images) {
    if (!Array.isArray(images) || images.length > feedbackImageLimit) throw new Error("feedback.imageInvalid");
    return images.map((image, index) => {
      if (!image || !["file", "paste"].includes(image.source) || !(image.data instanceof Uint8Array)) throw new Error("feedback.imageInvalid");
      let data = Buffer.from(image.data);
      if (data.length > feedbackImageBytes) throw new Error("feedback.imageSize");
      if (image.source === "paste" && data[0] === 0x42 && data[1] === 0x4d) {
        try { data = bmpToPng(data); } catch { throw new Error("feedback.imageBitmap"); }
      }
      if (feedbackImageProblem(data, index)) throw new Error("feedback.imageInvalid");
      const type = feedbackImageType(data), name = feedbackImageName(index, type);
      const label = redactFeedback(typeof image.name === "string" ? image.name.split(/[/\\]/).at(-1) : "").replace(/[\r\n\t]+/g, " ").slice(0, 80) || name;
      return { name, label, type, data };
    });
  }
  attachmentDirectory(id) {
    if (!validId(id)) throw new Error("feedback.imageInvalid");
    const root = join(this.directory, "attachments"), directory = join(root, id);
    if (relative(root, directory) !== id) throw new Error("feedback.imageInvalid");
    for (const path of [root, directory]) if (existsSync(path) && lstatSync(path).isSymbolicLink()) throw new Error("feedback.imageInvalid");
    return directory;
  }
  images(id) {
    const record = this.get(id), directory = this.attachmentDirectory(id);
    return (record.attachments ?? []).map(image => {
      if (!/^0[1-5]\.(png|jpg|webp|gif)$/.test(image.name)) throw new Error("feedback.imageInvalid");
      const path = join(directory, image.name);
      if (lstatSync(path).isSymbolicLink() || lstatSync(path).size > feedbackImageBytes) throw new Error("feedback.imageInvalid");
      const data = readFileSync(path);
      if (feedbackImageProblem(data) || feedbackImageType(data) !== image.type || data.length !== image.bytes) throw new Error("feedback.imageInvalid");
      return { ...image, data };
    });
  }
  packageFile(id) {
    const record = this.get(id), name = `${this.product}-feedback-${id}.json`, data = Buffer.from(this.payload(id));
    if (!record.attachments?.length) return { name, data };
    return { name: `${this.product}-feedback-${id}.zip`, data: zipStore([{ name, data }, ...this.images(id).map(image => ({ name: image.name, data: image.data }))]) };
  }
  get(id) {
    if (!validId(id)) throw new Error("\u53CD\u9988\u7F16\u53F7\u65E0\u6548\u3002");
    const record = this.records.find((item) => item.payload.feedbackId === id);
    if (!record) throw new Error("\u627E\u4E0D\u5230\u672C\u673A\u53CD\u9988\u8BB0\u5F55\u3002");
    return record;
  }
  payload(id) {
    return JSON.stringify(this.get(id).payload, null, 2);
  }
  summary(id, receiver) {
    const record = this.get(id);
    return feedbackSummary(record.payload, receiver, record.attachments ?? []);
  }
  savePackage(id, directory, receiver) {
    return this.exclusive(id, async () => this.package(id, directory, receiver));
  }
  package(id, directory, receiver) {
    const record = structuredClone(this.get(id));
    mkdirSync(directory, { recursive: true });
    const file = this.packageFile(id), path = join(directory, file.name);
    writeFileSync(path + ".tmp", file.data, { mode: 0o600 });
    renameSync(path + ".tmp", path);
    record.handoff = { ...record.handoff, state: record.handoff?.state ?? "saved", receiver, packagePath: path };
    return this.save(record);
  }
  handoff(id, directory, receiver, welink) {
    return this.exclusive(id, async () => {
      let record = this.package(id, directory, receiver);
      if (record.status !== "local" || record.handoff.state !== "saved") return record;
      const error = await welink.check();
      if (error) {
        record.handoff.error = error;
        return this.save(record);
      }
      record.handoff.state = "sending";
      record.handoff.error = void 0;
      this.save(record);
      const result = await welink.send(receiver, this.summary(id, receiver)).catch(() => ({ state: "unknown" }));
      record = structuredClone(this.get(id));
      record.handoff.state = result.state === "sent" ? "sent" : result.state === "failed" ? "saved" : "unconfirmed";
      record.handoff.sentParts = result.sentParts;
      record.handoff.totalParts = result.totalParts;
      record.handoff.error = result.error ?? (result.state === "unknown" ? "\u6458\u8981\u662F\u5426\u9001\u8FBE\u5C1A\u672A\u786E\u8BA4\u3002\u4E3A\u907F\u514D\u91CD\u590D\uFF0C\u672A\u81EA\u52A8\u91CD\u53D1\uFF0C\u8BF7\u5728 WeLink \u6838\u5BF9\u3002" : void 0);
      return this.save(record);
    });
  }
  save(record) {
    const next = this.records.map((item) => item.payload.feedbackId === record.payload.feedbackId ? record : item);
    this.write(this.historyPath, next);
    this.records = next;
    return structuredClone(record);
  }
  send(id) {
    return this.run(id, true);
  }
  refresh(id) {
    return this.run(id, false);
  }
  run(id, send) {
    return this.exclusive(id, () => this.deliver(id, send));
  }
  exclusive(id, action) {
    const active = this.active.get(id);
    if (active) return active;
    const pending = action().finally(() => this.active.delete(id));
    this.active.set(id, pending);
    return pending;
  }
  async deliver(id, send) {
    let record = structuredClone(this.get(id));
    try {
      let response;
      if (record.status !== "local" || record.handoff) {
        response = await this.request(FEEDBACK_ORIGIN + "/api/feedback/" + id, { signal: AbortSignal.timeout(25e3), redirect: "error" });
        if (response.status === 404 && !send && record.handoff) {
          record.error = "\u5C1A\u672A\u67E5\u8BE2\u5230\u7EF4\u62A4\u4EBA\u8F6C\u4EA4\u7684\u53CD\u9988\uFF0C\u53CD\u9988\u5305\u4ECD\u4FDD\u5B58\u5728\u672C\u673A\u3002";
          return this.save(record);
        }
        if (response.status !== 404 || !send) {
          record = await this.accept(record, response);
          if (!send || !response.ok || record.status === "failed" || !record.attachments?.length || record.images && record.images.status !== "failed") return record;
        }
      } else if (!send) return record;
      if (record.status !== "submitted") record.status = "pending";
      record.error = void 0;
      this.save(record);
      if (record.attachments?.length) {
        const form = new FormData();
        form.set("feedback", JSON.stringify(record.payload));
        for (const image of this.images(id)) form.append("images", new Blob([image.data], { type: image.type }), image.name);
        response = await this.request(FEEDBACK_ORIGIN + "/api/feedback/with-images", { method: "POST", body: form, signal: AbortSignal.timeout(120000), redirect: "error" });
      } else response = await this.request(FEEDBACK_ORIGIN + "/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(record.payload),
        signal: AbortSignal.timeout(25e3),
        redirect: "error"
      });
      return await this.accept(record, response);
    } catch {
      record.error = send ? "\u6682\u65F6\u65E0\u6CD5\u786E\u8BA4\u9001\u8FBE\u3002\u53CD\u9988\u5DF2\u4FDD\u5B58\u5728\u672C\u673A\uFF0C\u53EF\u91CD\u8BD5\u6216\u4FDD\u5B58\u53CD\u9988\u5305\u3002" : "\u6682\u65F6\u65E0\u6CD5\u67E5\u8BE2\u5904\u7406\u72B6\u6001\u3002\u5DF2\u4FDD\u7559\u4E0A\u6B21\u8BB0\u5F55\uFF0C\u53EF\u7A0D\u540E\u67E5\u8BE2\u6216\u5C06\u53CD\u9988\u5305\u4EA4\u7ED9\u7EF4\u62A4\u4EBA\u3002";
      return this.save(record);
    }
  }
  async accept(record, response) {
    if (response.status === 413 || response.status === 507) {
      record.error = response.status === 413 ? "feedback.imageServerLimit" : "feedback.imageStorageFull";
      return this.save(record);
    }
    if (![200, 202].includes(response.status)) {
      record.error = response.status === 429 ? "\u63D0\u4EA4\u6B21\u6570\u8F83\u591A\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002" : response.status === 409 ? "\u53CD\u9988\u7F16\u53F7\u4E0E\u670D\u52A1\u5668\u8BB0\u5F55\u4E0D\u4E00\u81F4\uFF0C\u8BF7\u4FDD\u7559\u53CD\u9988\u5305\u4EA4\u7ED9\u7EF4\u62A4\u4EBA\u3002" : "\u6682\u65F6\u65E0\u6CD5\u786E\u8BA4\u9001\u8FBE\uFF0C\u53EF\u7A0D\u540E\u91CD\u8BD5\u6216\u4FDD\u5B58\u53CD\u9988\u5305\u3002";
      return this.save(record);
    }
    const receipt = await response.json();
    if (!receipt || typeof receipt !== "object") throw new Error("Invalid receipt");
    const value = receipt;
    if (value.feedbackId !== record.payload.feedbackId || !["pending", "submitted", "failed"].includes(String(value.status))) throw new Error("Invalid receipt");
    if (value.images !== undefined) {
      const images = value.images;
      if (!images || !Number.isInteger(images.count) || images.count !== record.attachments?.length || !["pending", "submitted", "failed", "expired"].includes(images.status) || typeof images.expiresAt !== "string" || !Number.isFinite(Date.parse(images.expiresAt))) throw new Error("Invalid image receipt");
      record.images = { count: images.count, status: images.status, expiresAt: images.expiresAt };
    }
    record.status = value.status;
    record.error = value.status === "failed" ? "\u63A5\u6536\u7AEF\u672A\u80FD\u8F6C\u4EA4\uFF0C\u8BF7\u4FDD\u5B58\u53CD\u9988\u5305\u4EA4\u7ED9\u7EF4\u62A4\u4EBA\u3002" : void 0;
    record.progress = ["received", "in-progress", "waiting-release", "resolved", "closed"].includes(String(value.progress)) ? value.progress : void 0;
    record.fixVersion = typeof value.fixVersion === "string" && /^[0-9A-Za-z.+_-]{1,80}$/.test(value.fixVersion) ? value.fixVersion : void 0;
    return this.save(record);
  }
}
export {
  FEEDBACK_ORIGIN,
  FeedbackService,
  recordFeedbackEvent
};
