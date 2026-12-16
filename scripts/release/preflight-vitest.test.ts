import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, expect, it } from "vitest";
import { packageResolutionUnchanged, reserveFixturePorts } from "./preflight-vitest.mjs";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, {recursive: true, force: true}); });

it("assigns non-overlapping server and webhook ranges to concurrent handoffs", async () => {
  const leases: Awaited<ReturnType<typeof reserveFixturePorts>>[] = [];
  try {
    for (let i = 0; i < 6; i++) leases.push(await reserveFixturePorts());
    let previousEnd = 25_699 + 31;
    const ranges = leases.map(({range}) => range.split("-").map(Number)).sort(([a], [b]) => a - b);
    for (const [left, right] of ranges) {
      expect(left).toBeGreaterThan(previousEnd);
      expect(right).toBeLessThan(32_768);
      expect(left % 32).toBe(0);
      expect((right + 1) % 32).toBe(0);
      expect(right - left).toBeGreaterThanOrEqual(64);
      previousEnd = right;
    }
  } finally { for (const lease of leases) lease.release(); }
});

it("keeps dependency and module changes global while version and command changes use the dependency graph", () => {
  const before = {version: "1.0.0", scripts: {test: "vitest"}, dependencies: {vitest: "4.1.11"}, type: "module"};
  expect(packageResolutionUnchanged(before, {...before, version: "1.0.1", scripts: {test: "vitest run"}})).toBe(true);
  expect(packageResolutionUnchanged(before, {...before, dependencies: {vitest: "5.0.0"}})).toBe(false);
  expect(packageResolutionUnchanged(before, {...before, type: "commonjs"})).toBe(false);
});

it.each([true, false])("runs a file-backed selection beyond the Windows command limit and propagates success=%s", passed => {
  const root = mkdtempSync(join(tmpdir(), "aibot-vitest-input-")); roots.push(root);
  writeFileSync(join(root, "vite.config.mjs"), "export default {test:{globals:true,include:['selected.test.ts']}};");
  writeFileSync(join(root, "selected.test.ts"), `test('selected assertion',()=>expect(true).toBe(${passed}));`);
  const files = Array.from({length: 4_000}, () => "selected.test.ts");
  expect(files.join(" ").length).toBeGreaterThan(32_767);
  const input = join(root, "input.json"); writeFileSync(input, JSON.stringify({root, files}));
  const env = {...process.env}; delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, [resolve("scripts/release/preflight-vitest.mjs"), "run", input], {env, encoding: "utf8"});
  expect(result.error).toBeUndefined();
  expect(result.status, result.stdout + result.stderr).toBe(passed ? 0 : 1);
  expect(result.stdout + result.stderr).toMatch(/1 (?:passed|failed)/);
});

it("preserves the named-test filter when arguments arrive through a file", () => {
  const root = mkdtempSync(join(tmpdir(), "aibot-vitest-filter-")); roots.push(root);
  writeFileSync(join(root, "vite.config.mjs"), "export default {test:{globals:true,include:['selected.test.ts']}};");
  writeFileSync(join(root, "selected.test.ts"), "test('selected',()=>expect(true).toBe(true));test('other',()=>expect.fail('not selected'));");
  const input = join(root, "input.json"); writeFileSync(input, JSON.stringify({root, args: ["selected.test.ts", "--testNamePattern", "^selected$"]}));
  const env = {...process.env}; delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, [resolve("scripts/release/preflight-vitest.mjs"), "run", input], {env, encoding: "utf8"});
  expect(result.status, result.stdout + result.stderr).toBe(0);
  expect(result.stdout + result.stderr).toMatch(/1 passed/);
  expect(result.stdout + result.stderr).toMatch(/1 skipped/);
});
