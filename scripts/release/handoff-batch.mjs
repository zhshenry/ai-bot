import { readFileSync, writeFileSync } from "node:fs";
import { stripVTControlCharacters } from "node:util";
import { hash, readTogether } from "./runner-io.mjs";
import { capacity } from "./handoff-queue.mjs";

const prefix = ["pnpm", "exec", "vitest", "run"];
const test = /^(?:scripts|src|server|shared|electron)\/(?:[\w-][\w.-]*\/)*[\w-][\w.-]*\.test\.[cm]?[jt]sx?$/;
export const suite = argv => JSON.stringify(argv.slice(0, 4)) === JSON.stringify(prefix) &&
  argv.length > 4 && argv.slice(4).every(file => test.test(file));

export function selectCoverage(tests, groups) {
  const pending = new Set(tests), parts = [];
  for (const group of groups) {
    const selected = (group.eligible ?? group.tests).filter(file => pending.has(file) && !group.impacted.has(file) &&
      (!group.changed.length || /^(?:server|src)\//.test(file)));
    if (!selected.length) continue;
    parts.push({...group, selected});
    for (const file of selected) pending.delete(file);
    if (!pending.size) break;
  }
  return {parts, remaining: [...pending]};
}

function fileTimes(bytes) {
  const times = new Map();
  for (const line of stripVTControlCharacters(bytes.toString()).split("\n")) {
    const match = line.match(/^\s*✓\s+(\S+\.test\.\w+)\s+.*\s(\d+)ms\s*$/);
    if (match) times.set(match[1], Number(match[2]));
  }
  return times;
}

export function avoidedTime(files, bytes) {
  const times = fileTimes(bytes);
  const timed = files.filter(file => times.has(file));
  return {files: files.length, timed: timed.length, testMs: timed.reduce((sum, file) => sum + times.get(file), 0)};
}

export async function partition(root, files, count) {
  if (!files.length) return [];
  if (count === 1 || files.length === 1) return [files];
  const {loadShardWeights, planShards} = await import("../testing/duration-sequencer.ts");
  const weights = loadShardWeights(root);
  const {shardOf, loads} = planShards(files, weights, Math.min(count, files.length));
  return loads.map((_, index) => files.filter((_, i) => shardOf[i] === index)).filter(group => group.length);
}

export function contractBatch(root, requests, coordinate) {
  const files = [...new Set(requests.flatMap(argv => argv.slice(4)))].sort();
  const assigned = new Set();
  let results;
  return async (check, target, execute, saved) => {
    if (!results) {
      const {parts, remaining} = saved([...prefix, ...files], "affected-contracts", true);
      const shards = await partition(root, remaining, coordinate && !process.env.AI_BOT_TEST_PORTS ? capacity() : 1);
      const fresh = await readTogether(async ({tests, path}) => {
        writeFileSync(path, "", {flag: "wx"});
        const start = Date.now();
        await execute([...prefix, ...tests], path);
        const bytes = readFileSync(path);
        if (!bytes.length) throw new Error("Missing handoff shard log.");
        return {tests, selected: tests, path, sha256: hash(bytes), durationMs: Date.now() - start, impacted: new Set(), changed: []};
      }, shards.map((tests, i) => ({tests, path: target + ".part-" + (i + 1)})));
      results = [...parts, ...fresh];
    }
    const wanted = new Set(check.argv.slice(4)), chunks = [];
    check.coverage = [];
    check.avoided = {files: 0, timed: 0, testMs: 0};
    for (const part of results) {
      const selected = part.selected.filter(file => wanted.has(file));
      if (!selected.length) continue;
      const bytes = readFileSync(part.path).subarray(part.start, part.end);
      if (hash(bytes) !== part.sha256) throw new Error("Handoff log changed during distribution.");
      const avoided = avoidedTime(selected.filter(file => assigned.has(file) || part.receiptSha256), bytes);
      for (const field of Object.keys(avoided)) check.avoided[field] += avoided[field];
      for (const file of selected) {
        assigned.add(file);
        wanted.delete(file);
      }
      const {tests, sha256, durationMs, receiptSha256, changed, impacted} = part;
      check.coverage.push({tests, selected, sha256, durationMs, receiptSha256, changed, impacted: [...impacted], bytes: bytes.length});
      chunks.push(bytes);
    }
    if (wanted.size) throw new Error("Incomplete handoff coverage.");
    writeFileSync(target, Buffer.concat([header(check.coverage), ...chunks]));
  };
}

const marker = "AI Bot handoff coverage ";
const header = coverage => Buffer.from(marker + hash(JSON.stringify(coverage)) + "\n");

export function coverageParts(check, log) {
  if (!check.coverage) {
    if (log.subarray(0, marker.length).toString() === marker) throw new Error("Missing handoff coverage.");
    return [];
  }
  const expected = header(check.coverage), pending = new Set(check.argv.slice(4));
  if (!check.automatic || check.reused || !suite(check.argv) || !Array.isArray(check.coverage) ||
      !log.subarray(0, expected.length).equals(expected)) throw new Error("Invalid handoff coverage.");
  let offset = expected.length;
  const parts = [];
  for (const part of check.coverage) {
    const {tests, selected, changed, impacted, sha256, bytes} = part;
    const start = offset;
    offset += bytes;
    if (!Number.isSafeInteger(bytes) || bytes < 1 || !suite([...prefix, ...tests]) || !selected.length ||
        hash(log.subarray(start, offset)) !== sha256 || selected.some(file => !pending.delete(file) ||
          !tests.includes(file) || impacted.includes(file) || (changed.length && !/^(?:server|src)\//.test(file))))
      throw new Error("Incomplete handoff coverage.");
    if (!part.receiptSha256) parts.push({tests, eligible: selected, start, end: offset, sha256, durationMs: part.durationMs});
  }
  if (pending.size || offset !== log.length) throw new Error("Incomplete handoff coverage.");
  return parts;
}
