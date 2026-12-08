// Bundle electron-updater into one self-contained file the packaged app can
// require: it ships no node_modules. `electron` stays external. The bundle is
import { build } from "esbuild";
import { createRequire } from "node:module";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join, sep } from "node:path";

import { patchOrganizationUpdater } from "./patch-organization-updater.mjs";
import { patchRcUpdater } from "./patch-rc-updater.mjs";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outfile = join(root, "electron/vendor/electron-updater.cjs");
const entryPoint = require.resolve("electron-updater");

const result = await build({
  entryPoints: [entryPoint],
  // Keep source labels reproducible when an isolated worktree reuses the
  // identical node_modules tree through a symlink.
  absWorkingDir: entryPoint.split(`${sep}node_modules${sep}`)[0],
  bundle: true,
  platform: "node",
  target: "node20",
  format: "cjs",
  external: ["electron"],
  outfile,
  write: false,
  logLevel: "info",
});

const bundled = patchRcUpdater(patchOrganizationUpdater(result.outputFiles[0].text));
const previous = await readFile(outfile, "utf8");
if (previous.replaceAll("\r\n", "\n") !== bundled.replaceAll("\r\n", "\n")) await writeFile(outfile, bundled);
console.log("patched one-shot organisation relaunch");
