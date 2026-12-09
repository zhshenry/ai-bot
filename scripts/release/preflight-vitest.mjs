import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createVitest, parseCLI, startVitest } from "vitest/node";

export function packageResolutionUnchanged(before, after) {
  const resolution = value => Object.fromEntries(Object.entries(value).filter(([key]) => key !== "version" && key !== "scripts"));
  return JSON.stringify(resolution(before)) === JSON.stringify(resolution(after));
}

export async function discover({root, base, output, files}) {
  const previous = JSON.parse(execFileSync("git", ["show", `${base}:package.json`], {cwd: root, encoding: "utf8"}));
  const current = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
  const ctx = await createVitest("test", {root, ...(files ? {related: files.map(file => resolve(root, file))} : {changed: base}), watch: false});
  try {
    if (packageResolutionUnchanged(previous, current)) {
      ctx.config.forceRerunTriggers = ctx.config.forceRerunTriggers.filter(trigger => !trigger.includes("package.json"));
    }
    const files = (await ctx.getRelevantTestSpecifications()).map(spec => spec.moduleId);
    writeFileSync(output, JSON.stringify(files));
    return files;
  } finally { await ctx.close(); }
}

async function main() {
  const [mode, file] = process.argv.slice(2), input = JSON.parse(readFileSync(file, "utf8"));
  if (mode === "list") await discover(input);
  else if (mode === "run") {
    const parsed = parseCLI(["vitest", "run", ...(input.args ?? input.files)]);
    const ctx = await startVitest("test", parsed.filter, {...parsed.options, root: input.root, watch: false,
      reporters: process.env.GITHUB_ACTIONS === "true" ? ["default", "github-actions"] : ["default"]});
    if (!ctx) throw new Error("Vitest did not start.");
    await ctx.close();
  } else throw new Error("Expected list or run.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(error => {
  console.error(error); process.exitCode = 1;
});
