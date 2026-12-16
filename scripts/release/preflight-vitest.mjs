import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { createServer } from "node:net";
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

export async function reserveFixturePorts() {
  // The Pi fixture probes 22,700–25,699 before its harness binds; Linux ephemeral ports can start at 32,768.
  const size = 256;
  for (let start = 26_624; start < 31_744; start += size) {
    const end = start + size - 1;
    const lease = createServer(socket => socket.destroy());
    try {
      lease.listen({host: "127.0.0.1", port: end, exclusive: true});
      await once(lease, "listening");
      lease.unref();
      return { range: `${start}-${end}`, release: () => lease.close() };
    } catch (error) {
      if (error.code !== "EADDRINUSE" && error.code !== "EACCES") throw error;
    }
  }
  throw new Error("No isolated port range available for the verification server.");
}

async function main() {
  const [mode, file] = process.argv.slice(2), input = JSON.parse(readFileSync(file, "utf8"));
  if (mode === "list") await discover(input);
  else if (mode === "run") {
    const parsed = parseCLI(["vitest", "run", ...(input.args ?? input.files)]);
    const lease = process.env.AI_BOT_TEST_PORTS ? undefined : await reserveFixturePorts();
    if (lease) process.env.AI_BOT_TEST_PORTS = lease.range;
    try {
      const ctx = await startVitest("test", parsed.filter, {...parsed.options, root: input.root, watch: false,
        reporters: process.env.GITHUB_ACTIONS === "true" ? ["default", "github-actions"] : ["default"]});
      if (!ctx) throw new Error("Vitest did not start.");
      await ctx.close();
    } finally { lease?.release(); }
  } else throw new Error("Expected list or run.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(error => {
  console.error(error); process.exitCode = 1;
});
