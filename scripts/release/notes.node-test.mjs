import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";
import { releaseHighlights, updateSections } from "../../src/lib/release-highlights.ts";
import { composeNotes, noteRow, reviewNotes, verifyDelivery, verifyNotes } from "./notes.mjs";
import { readJson, writeJson } from "./runner-io.mjs";

const items = [
  {category: "新增功能", text: "在动态里查看例行任务。", highlight: true},
  {category: "体验优化", text: "调整主题配色。"},
  {category: "问题修复", text: "修复签到工具无法加载的问题。", highlight: true},
  {category: "问题修复", text: "修复反馈窗口错误识别公司网络的问题。"},
  {category: "新增功能", text: "按会话阅读邮件。"},
  {category: "重要调整", text: "签到记录停止写入表格。", impact: "原有文件继续保留。"},
];
const compose = list => composeNotes([{releaseNotes: {items: list}}]);

test("priority and impact survive RC6 while the new client can expand and regroup the rest", () => {
  const {changes} = compose(items);
  assert.deepEqual(releaseHighlights(changes), ["签到记录停止写入表格。 原有文件继续保留。", items[0].text, items[2].text, items[4].text]);
  const {summary, all} = updateSections(changes);
  assert.equal(summary.length, 3);
  assert.equal(all.length, 4);
  assert.deepEqual(all.find(group => group.title === "问题修复").items, [items[2].text, items[3].text]);
  assert.equal(updateSections(compose(items.map(item => ({...item, highlight: true}))).changes).summary.flatMap(group => group.items).length, 6);
});

test("bad categories, duplicate text, hidden impact, empty releases and legacy truncation block generation", () => {
  for (const list of [[{text: "缺少分类。"}], [{category: "功能", text: "无效分类。"}], [items[0], {...items[0], text: " 在 动态里查看例行任务!"}],
    [{...items[5], impact: undefined}], [{...items[0], text: "x".repeat(111)}], [{...items[0], text: "- https://example.com"}]]) {
    assert.throws(() => compose(list));
  }
  assert.throws(() => composeNotes([{releaseNotes: {internalReason: "Only test coverage"}}]), /No user-facing/);
});

test("release preview, review and frozen checks cover source, requirements, cumulative RC scope and actual history", async t => {
  const parent = resolve(import.meta.dirname, "../../.aibot-scratch/verify-evidence");
  mkdirSync(parent, {recursive: true});
  const root = mkdtempSync(join(parent, "notes-test-"));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const git = (...args) => execFileSync("git", ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", ...args], {cwd: root, stdio: "pipe"});
  const file = name => join(root, name);
  const feed = file("announcements/releases.json"), version = "0.2.4-rc.7";
  git("init", "--quiet");
  writeJson(feed, {version: 1, updatedAt: "2026-12-01T00:00:00Z", releases: []});
  writeJson(file("package.json"), {version: "0.2.4-rc.6"});
  writeFileSync(file("CHANGELOG.md"), "# Releases\n\n## [0.2.4-rc.6]\n\n- Old release.\n");
  writeFileSync(file(".gitignore"), ".checks/\n");
  git("add", "."); git("commit", "-m", "baseline"); git("tag", "v0.2.3"); git("tag", "v0.2.4-rc.6");
  writeJson(file("package.json"), {version});
  writeFileSync(file("feature.ts"), "new");
  const input = file(".checks/input.json"), receipt = file(".checks/receipt.json");
  writeJson(receipt, {requirement: "REL020", scope: "Check-in", status: "passed", files: [{file: "feature.ts"}], releaseNotes: {items}});
  const data = {version, date: "2026-12-16", handoffs: [noteRow(receipt)], previous: ["此前已支持按主题查阅记忆。"]};
  await assert.rejects(reviewNotes(root, {...data, handoffs: []}, false), /feature.ts/);
  await assert.rejects(reviewNotes(root, {...data, previous: []}, false), /cumulative/);
  mkdirSync(file("docs/requirements/shared/rel003-feedback"), {recursive: true});
  writeFileSync(file("docs/requirements/shared/rel003-feedback/proposal.md"), "new");
  await assert.rejects(reviewNotes(root, data, false), /REL003/);
  data.excludedRequirements = {REL003: "Historical record only"};
  const result = await reviewNotes(root, data, false);
  writeJson(input, {...data, handoffs: ["receipt.json"]});
  const generate = (...args) => execFileSync(process.execPath, [join(import.meta.dirname, "notes.mjs"), "--input", input, ...args], {cwd: root, stdio: "pipe", encoding: "utf8"});
  assert.match(generate(), new RegExp(result.digest));
  assert.throws(() => generate("--review", "invalid"), /Review changed/);
  generate("--review", result.digest);
  git("add", "."); git("commit", "-m", "candidate");
  const changes = await verifyNotes(root, version, [receipt]);
  const body = "## 更新内容\n\n" + changes + "\n\n## 安装与数据\n\nSetup";
  assert.match(verifyDelivery(root, version, body), /<h3>问题修复/);
  assert.throws(() => verifyDelivery(root, version, body.replace(items[2].text, "漏项")), /must agree/);
  assert.throws(() => verifyDelivery(root, version, body + "x".repeat(8000)), /truncation/);
  await assert.rejects(verifyNotes(root, version, []), /differ/);
  const manifest = file("docs/operations/release-notes.json"), originalReview = readJson(manifest);
  writeJson(manifest, {...originalReview, base: "0".repeat(40)});
  await assert.rejects(verifyNotes(root, version, [receipt]), /differ/);
  writeJson(manifest, originalReview);
  for (const target of [feed, file("CHANGELOG.md")]) {
    const original = readFileSync(target, "utf8");
    writeFileSync(target, original.replace(items[3].text, "遗漏。"));
    await assert.rejects(verifyNotes(root, version, [receipt]), /differ/);
    writeFileSync(target, original);
  }
  writeJson(receipt, {...readJson(receipt), scope: "Changed"});
  await assert.rejects(verifyNotes(root, version, [receipt]), /differ/);
  const unchanged = await reviewNotes(root, data, false);
  assert.equal(unchanged.feed, result.feed);
  const revised = {...data, previous: ["此前已支持查看和更新记忆主题。"]};
  const correction = await reviewNotes(root, revised, false);
  assert.ok(Date.parse(JSON.parse(correction.feed).updatedAt) > Date.parse(JSON.parse(result.feed).updatedAt));
  writeJson(input, {...revised, handoffs: ["receipt.json"]});
  writeJson(receipt, {...readJson(receipt), scope: "Check-in"});
  generate("--review", correction.digest);
  git("add", "."); git("commit", "-m", "corrected candidate");
  await verifyNotes(root, version, [receipt]);
  assert.equal((await reviewNotes(root, revised, false)).feed, correction.feed);
});

test("a gap requires the explicit latest previous RC and never skips a newer tag", async t => {
  const parent = resolve(import.meta.dirname, "../../.aibot-scratch/verify-evidence");
  mkdirSync(parent, {recursive: true});
  const root = mkdtempSync(join(parent, "notes-test-"));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const git = (...args) => execFileSync("git", ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", ...args], {cwd: root, stdio: "pipe"});
  const file = name => join(root, name);
  const feed = file("announcements/releases.json"), version = "0.2.4-rc.7";
  git("init", "--quiet");
  writeJson(feed, {version: 1, updatedAt: "2026-12-01T00:00:00Z", releases: []});
  writeJson(file("package.json"), {version: "0.2.4-rc.6"});
  writeFileSync(file("CHANGELOG.md"), "# Releases\n\n## [0.2.4-rc.6]\n\n- Old release.\n");
  writeFileSync(file(".gitignore"), ".checks/\n");
  git("add", "."); git("commit", "-m", "baseline"); git("tag", "v0.2.3"); git("tag", "v0.2.4-rc.6");
  writeJson(file("package.json"), {version});
  writeFileSync(file("feature.ts"), "new");
  const input = file(".checks/input.json"), receipt = file(".checks/receipt.json");
  writeJson(receipt, {requirement: "REL020", scope: "Check-in", status: "passed", files: [{file: "feature.ts"}], releaseNotes: {items}});
  const data = {version, date: "2026-12-16", handoffs: [noteRow(receipt)], previous: ["此前已支持按主题查阅记忆。"]};
  const gap = {...data, version: "0.2.4-rc.8"};
  await assert.rejects(reviewNotes(root, gap, false));
  const selected = {...gap, tag: "v0.2.4-rc.6"};
  assert.equal((await reviewNotes(root, selected, false)).review.tag, selected.tag);
  git("tag", "v0.2.4-rc.7");
  await assert.rejects(reviewNotes(root, selected, false), /previous RC/);
});
