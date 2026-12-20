import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { inspectHandoffs } from "./handoff.mjs";
import { verifyNotes } from "./notes.mjs";
import { requireCheck } from "./release-assets.mjs";
import { validatePlan } from "./run-release.mjs";
import { hash, inside, readJson } from "./runner-io.mjs";

export const repo = "zhshenry/ai-bot";
export const workflow = "ai-bot-cloud-rc.yml";

export function seal(bytes, key, context) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from(context));
  return Buffer.concat([nonce, cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
}

export function unseal(bytes, key, context) {
  const cipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from(context));
  cipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]);
}

export function bundleKey() {
  const value = process.env.AI_BOT_CLOUD_KEY;
  requireCheck(/^[0-9a-f]{64}$/i.test(value ?? ""), "Provide the release environment's 32-byte hex AI_BOT_CLOUD_KEY.");
  delete process.env.AI_BOT_CLOUD_KEY;
  return Buffer.from(value, "hex");
}

export function packagePlan(file) {
  const plan = readJson(file), directory = dirname(file), files = {};
  validatePlan(plan);
  const add = (path, bytes, expected) => {
    requireCheck(hash(bytes) === expected, "Release input changed: " + path);
    files[path] = bytes.toString("base64");
    return path;
  };
  plan.handoffs = plan.handoffs.map((name, index) => {
    const path = resolve(directory, name), bytes = readFileSync(path);
    const receipt = JSON.parse(bytes);
    for (const check of receipt.checks) {
      requireCheck(/^check-\d+\.log$/.test(check.log), "Unexpected handoff log name.");
      add("receipts/" + index + "/" + check.log, readFileSync(inside(dirname(path), check.log)), check.sha256);
    }
    return add("receipts/" + index + "/receipt.json", bytes, hash(bytes));
  });
  for (const [i, doc] of plan.closing.documents.entries()) {
    doc.template = add("templates/" + i + ".md", readFileSync(inside(directory, doc.template)), doc.templateSha256);
    if (doc.expectedSha256 !== null) {
      add("originals/" + i + ".md", readFileSync(inside(plan.closing.root, doc.path)), doc.expectedSha256);
    }
  }
  plan.closing.root = "dev";
  return gzipSync(JSON.stringify({plan, files}));
}

export function readPacket(bytes, candidate) {
  const {plan, files} = JSON.parse(gunzipSync(bytes, {maxOutputLength: 128 * 1024 * 1024}));
  validatePlan(plan);
  requireCheck(plan.candidate === candidate && plan.closing.root === "dev", "Cloud plan differs from the checkout.");
  return {plan, files};
}

export function unpackPlan(bytes, directory, candidate) {
  const {plan, files} = readPacket(bytes, candidate);
  for (const [name, content] of Object.entries(files)) {
    requireCheck(/^(?:receipts\/\d+\/(?:receipt\.json|check-\d+\.log)|(?:templates|originals)\/\d+\.md)$/.test(name), "Unexpected release input.");
    const target = inside(directory, name);
    mkdirSync(dirname(target), {recursive: true});
    writeFileSync(target, Buffer.from(content, "base64"), {flag: "wx"});
  }
  for (const file of plan.handoffs) requireCheck(existsSync(inside(directory, file)), "Missing cloud receipt.");
  return plan;
}

export function closingOriginals(root, plan, directory) {
  const originals = [];
  const lines = bytes => bytes.toString("latin1").replaceAll("\r\n", "\n");
  for (const [i, doc] of plan.closing.documents.entries()) {
    const path = inside(root, doc.path);
    const message = "Reviewed closing document changed: " + doc.path;
    requireCheck(hash(readFileSync(inside(directory, doc.template))) === doc.templateSha256, message);
    if (doc.expectedSha256 === null) {
      requireCheck(!existsSync(path), message);
      continue;
    }
    const original = readFileSync(inside(directory, "originals/" + i + ".md"));
    const checkout = readFileSync(path);
    requireCheck(hash(original) === doc.expectedSha256 && lines(original) === lines(checkout), message);
    if (!checkout.equals(original)) originals.push({path: doc.path, checkout, original});
  }
  return originals;
}

export function scopeStatus(scope, rows) {
  requireCheck(["listed", "all"].includes(scope?.wait) && Array.isArray(scope.items) && scope.items.length > 0 &&
    scope.items.every(item => /^REL\d{3}$/.test(item?.requirement) && typeof item.scope === "string" && item.scope.trim()),
    "Record the agreed RC scope and wait condition first.");
  const key = item => JSON.stringify([item.requirement, item.scope]);
  const requested = new Set(scope.items.map(key));
  requireCheck(requested.size === scope.items.length, "Use one unique scope per independent change.");
  const ready = new Set(rows.map(key));
  return {waiting: scope.items.filter(item => !ready.has(key(item))), outside: rows.filter(row => !requested.has(key(row)))};
}

export function verifyScope(scope, rows) {
  const {waiting, outside} = scopeStatus(scope, rows);
  requireCheck(!waiting.length && !outside.length && rows.length === scope.items.length,
    "Candidate handoffs differ from the reviewed RC scope.");
}

export async function checkInputs(root, plan, directory) {
  const receipts = plan.handoffs.map(file => inside(directory, file));
  await verifyNotes(root, plan.tag.slice(1), receipts);
  const rows = await inspectHandoffs({root, candidate: plan.candidate, base: plan.base, receipts});
  verifyScope(plan.releaseScope, rows);
  const reviewed = readJson(join(root, "docs/operations/release-notes.json"));
  for (const tag of new Set([reviewed.stable, reviewed.tag])) {
    requireCheck(plan.fromVersions.includes(tag.slice(1)), "Missing upgrade source: " + tag);
  }
  return closingOriginals(root, plan, directory);
}
