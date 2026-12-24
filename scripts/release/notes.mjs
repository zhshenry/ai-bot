import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import { releaseNotesText } from "../../electron/updater-coordinator.mjs";
import { z } from "zod";
import { releaseHighlights, updateSections } from "../../src/lib/release-highlights.ts";
import { releaseFromMarkdown, RELEASES_FILE } from "../../shared/release-notes.ts";
import { withRelease } from "../release-notes-feed.mjs";
import { compareReleaseVersions, releaseVersion } from "./release-version.mjs";
import { git, hash, readJson, versionFiles, versionlessHash, writeJson } from "./runner-io.mjs";

const manifest = "docs/operations/release-notes.json";
const categories = ["重要调整", "新增功能", "体验优化", "问题修复"];
const line = z.string().trim().min(3).max(110).regex(/^[^\r\n<>*`]+$/);
const entry = z.strictObject({category: z.enum(categories), text: line, highlight: z.boolean().optional(), impact: line.optional()})
  .refine(item => (item.category === "重要调整") === !!item.impact, "Important changes must describe their impact.");
export const releaseNotes = z.union([
  z.strictObject({items: z.array(entry).min(1)}),
  z.strictObject({internalReason: z.string().trim().min(4)}),
]);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const normalize = value => value.replaceAll("\r\n", "\n").trim();
const read = file => normalize(readFileSync(file, "utf8"));

export function composeNotes(handoffs, previous = []) {
  const items = handoffs.flatMap(row => releaseNotes.parse(row.releaseNotes).items ?? []);
  if (!items.length) throw new Error("No user-facing release notes.");
  const priority = item => item.category === "重要调整" || item.highlight;
  if (!items.some(priority)) items[0].highlight = true;
  const group = entries => categories.flatMap(title => {
    const lines = entries.filter(item => item.category === title).map(item => item.impact ? item.text + " " + item.impact : item.text);
    return lines.length ? [{title, items: lines}] : [];
  });
  const first = group(items.filter(priority)), rest = group(items.filter(item => !priority(item)));
  if (previous.length) rest.push({title: "此前 RC 已提供", items: z.array(line).parse(previous)});
  const sections = [...first, ...rest];
  const bullets = sections.flatMap(section => section.items);
  const keys = bullets.map(text => text.normalize("NFKC").toLowerCase().replace(/[\s。.!！]+/g, ""));
  if (new Set(keys).size !== keys.length) throw new Error("Duplicate release notes.");
  const render = groups => groups.map(({title, items}) => "### " + title + "\n\n- " + items.join("\n- ")).join("\n\n");
  const changes = [render(first), ...(rest.length ? ["## 更多更新", render(rest)] : [])].join("\n\n");
  if (!same(releaseHighlights(changes), bullets.slice(0, 4))) throw new Error("RC6 would truncate or change a highlight.");
  const merged = [...new Set(sections.map(group => group.title))].map(title => ({
    title, items: sections.filter(group => group.title === title).flatMap(group => group.items),
  }));
  if (!same(releaseFromMarkdown(changes, {version: "", date: ""}).sections, sections) ||
      !same(updateSections(changes), {summary: first, all: merged})) throw new Error("Client would drop or change a release note.");
  return {changes, sections};
}

export function noteRow(receipt) {
  const report = readJson(receipt);
  if (report.status !== "passed" || !/^REL\d{3}$/.test(report.requirement) || !report.files?.length) throw new Error("Incomplete handoff: " + receipt);
  return {requirement: report.requirement, scope: report.scope, receiptSha256: hash(readFileSync(receipt)),
    files: report.files.map(item => item.file), releaseNotes: releaseNotes.parse(report.releaseNotes)};
}

async function baseline(root, version, selected) {
  const {base, rc} = releaseVersion(version);
  if (!rc) throw new Error("Generate notes on the RC, then promote its frozen content.");
  const stable = (await git(root, ["tag", "--list", "v*"])).split("\n").filter(tag => /^v\d+\.\d+\.\d+$/.test(tag))
    .map(tag => tag.slice(1)).filter(name => compareReleaseVersions(name, base) < 0).sort(compareReleaseVersions).at(-1);
  if (!stable) throw new Error("Fetch the previous stable release tag.");
  const tag = "v" + (rc === "1" ? stable : base + "-rc." + (Number(rc) - 1));
  if (selected !== undefined && selected !== tag) {
    const earlier = (await git(root, ["tag", "--list", "v" + base + "-rc.*"])).split("\n")
      .filter(name => /-rc\.[1-9]\d*$/.test(name) && compareReleaseVersions(name.slice(1), version) < 0)
      .map(name => name.slice(1)).sort(compareReleaseVersions).at(-1);
    if (!earlier || selected !== "v" + earlier) throw new Error("Select the latest previous RC tag.");
  }
  const previous = selected ?? tag;
  return {tag: previous, base: await git(root, ["rev-parse", "--verify", previous + "^{commit}"]), stable: "v" + stable};
}

export async function reviewNotes(root, data, frozen = true) {
  const {version, date, handoffs, previous, excludedRequirements} = data;
  const source = await baseline(root, version, data.tag);
  const diff = async base => (await git(root, ["diff", "--name-only", "--no-renames", "-z", base, ...(frozen ? ["HEAD"] : []), "--"])).split("\0").filter(Boolean);
  const files = await diff(source.base);
  const untracked = frozen ? [] : (await git(root, ["ls-files", "--others", "--exclude-standard", "-z"])).split("\0").filter(Boolean);
  files.push(...untracked);
  const covered = new Set(handoffs.flatMap(row => row.files));
  const excluded = z.record(z.string().regex(/^REL\d{3}$/), z.string().trim().min(4)).parse(excludedRequirements ?? {});
  const missing = [];
  for (const file of files) {
    const rel = file.match(/^docs\/requirements\/[^/]+\/(rel\d{3})-[^/]+\/(?:proposal|tasks)\.md$/i)?.[1].toUpperCase();
    if (rel && !handoffs.some(row => row.requirement === rel) && !excluded[rel]) missing.push(rel);
    if (covered.has(file) || file.startsWith("docs/") || ["CHANGELOG.md", RELEASES_FILE].includes(file)) continue;
    if (versionFiles.has(file) && versionlessHash(await git(root, ["show", source.base + ":" + file])) === versionlessHash(read(join(root, file)))) continue;
    missing.push(file);
  }
  if (missing.length) throw new Error("Missing release notes or handoff: " + missing.join(", "));
  if (source.tag !== source.stable && !previous?.length) throw new Error("Review cumulative changes since " + source.stable);
  const {changes, sections} = composeNotes(handoffs, previous);
  const cumulative = [...await diff(source.stable), ...untracked].filter(file => ![manifest, "CHANGELOG.md", RELEASES_FILE].includes(file)).sort();
  const review = {version, date: z.iso.date().parse(date), ...source, handoffs, previous, excludedRequirements: excluded,
    cumulativeSha256: hash(JSON.stringify(cumulative))};
  const prior = async file => normalize(await git(root, ["show", source.base + ":" + file]));
  const old = await prior("CHANGELOG.md");
  const at = old.search(/^## \[/m);
  if (at < 0 || old.includes("## [" + version + "]")) throw new Error("Invalid baseline changelog.");
  const changelog = old.slice(0, at) + "## [" + version + "] - " + date + "\n\n" + changes + "\n\n" + old.slice(at);
  const timestamp = date + "T00:00:00Z";
  const history = await prior(RELEASES_FILE);
  const entry = {version, date: timestamp, sections};
  let feed = withRelease(history, entry, {now: Date.parse(timestamp)});
  const initial = JSON.parse(feed);
  let updatedAt = Date.parse(data.feedUpdatedAt ?? initial.updatedAt);
  if (!frozen) {
    const current = JSON.parse(await git(root, ["show", "HEAD:" + RELEASES_FILE]));
    const changed = !same(current.releases, initial.releases);
    updatedAt = Date.parse(current.updatedAt) + (changed ? 1000 : 0);
  }
  if (updatedAt > Date.parse(initial.updatedAt)) {
    feed = withRelease(history, entry, {now: updatedAt});
    review.feedUpdatedAt = JSON.parse(feed).updatedAt;
  }
  return {review, cumulative, digest: hash(JSON.stringify(review)), changes, changelog, feed};
}

export async function verifyNotes(root, version, receipts) {
  const saved = readJson(join(root, manifest));
  const {review, digest, changes, changelog, feed} = await reviewNotes(root, saved);
  if (!same(saved, {...review, reviewed: digest}) || version !== review.version || (receipts && !same(receipts.map(noteRow), review.handoffs)) ||
      read(join(root, "CHANGELOG.md")) !== changelog || read(join(root, RELEASES_FILE)) !== feed.trim()) {
    throw new Error("Reviewed release notes, handoffs, CHANGELOG or in-app history differ.");
  }
  return changes;
}

export function verifyDelivery(root, version, notes) {
  const html = renderToStaticMarkup(createElement(Markdown, null, notes));
  const history = readJson(join(root, RELEASES_FILE)).releases[0];
  if (history?.version !== version || !same(history.sections, releaseFromMarkdown(notes, {version, date: history?.date}).sections) ||
      releaseNotesText(html) !== html || !same(updateSections(html), updateSections(notes)) ||
      !same(releaseHighlights(html), releaseHighlights(notes))) throw new Error("GitHub, RC6, update card and release history must agree without truncation.");
  return html;
}

async function main() {
  const root = process.cwd();
  const {values} = parseArgs({options: {input: {type: "string"}, review: {type: "string"}}});
  const input = resolve(values.input), data = readJson(input);
  const version = readJson(join(root, "package.json")).version;
  if (await git(root, ["tag", "--list", "v" + version])) throw new Error("Do not rewrite a tagged version.");
  const result = await reviewNotes(root, {...data, version, handoffs: data.handoffs.map(file => noteRow(resolve(dirname(input), file)))}, false);
  console.log("Cumulative paths since " + result.review.stable + "\n" + result.cumulative.join("\n"));
  console.log(JSON.stringify(result.review, null, 2), "\n\n" + result.changes + "\n\nReview SHA256 " + result.digest);
  if (!values.review) return;
  if (values.review !== result.digest) throw new Error("Review changed. Recheck the preview.");
  writeJson(join(root, manifest), {...result.review, reviewed: result.digest});
  writeFileSync(join(root, "CHANGELOG.md"), result.changelog + "\n");
  writeFileSync(join(root, RELEASES_FILE), result.feed);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(error => { console.error(error.message); process.exitCode = 1; });
