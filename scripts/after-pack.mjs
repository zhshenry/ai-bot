import { chmod, lstat } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { verifyBrowserBundle } from "./prepare-browser.mjs";
import { pinnedDuckdbVersion, pinnedResvgVersion, verifyDuckdbTree } from "./prepare-duckdb.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

async function requireRealDirectory(directory, mode = 0o755) {
  const details = await lstat(directory);
  if (!details.isDirectory() || details.isSymbolicLink()) {
    throw new Error(`Package resource must be a real directory: ${directory}`);
  }
  if (mode !== undefined) await chmod(directory, mode);
}

async function validateDuckdb(resources, platform, arch, required) {
  const duckdb = path.join(resources, "duckdb");
  const present = await lstat(duckdb).then(() => true, (error) => {
    if (error?.code === "ENOENT") return false;
    throw error;
  });
  // Unit fixtures carry only the resources they test; a real build fails
  // closed because electron-builder only warns about a missing `from`.
  if (!present && !required) return;
  if (!arch) throw new Error(`Unsupported DuckDB package architecture: ${arch}`);
  await requireRealDirectory(duckdb, platform === "win32" ? undefined : 0o755);
  await verifyDuckdbTree(duckdb, platform, arch, pinnedDuckdbVersion(root), pinnedResvgVersion(root));
}

// electron-builder normalizes copied resource directories to 0775. That is
// unsafe for a root-owned executable path after DEB/AppImage installation, so
// repair and revalidate the exact tree after resources are copied and before
// either artifact target is assembled.
export default async function afterPack(context) {
  if (context.electronPlatformName === "linux") throw new Error("Linux packaging has been retired.");
  const resources = context.packager?.getResourcesDir?.(context.appOutDir) ?? (
    path.join(context.appOutDir, "resources")
  );
  if (existsSync(path.join(resources, "cloudflared")) || existsSync(path.join(resources, "server", "prepare-cloudflared.js"))) {
    throw new Error("Unexpected cloudflared resource in desktop package");
  }
  const browserRoot = path.join(resources, "browser-engine");
  const hasBrowser = await lstat(browserRoot).then(() => true, (error) => {
    if (error?.code === "ENOENT") return false;
    throw error;
  });
  const arch = { 1: "x64", 3: "arm64" }[context.arch];
  // electron-builder warns and skips missing extraResources. A real package
  // must fail here, before signing, rather than silently ship without Chrome.
  if (hasBrowser || context.packager) {
    if (!arch) throw new Error(`Unsupported desktop browser package architecture: ${context.arch}`);
    await verifyBrowserBundle(browserRoot, `${context.electronPlatformName}-${arch}`);
    if (context.electronPlatformName === "win32" && context.packager) {
      const builder = createRequire(createRequire(import.meta.url).resolve("electron-builder"));
      const { extractFile } = createRequire(builder.resolve("app-builder-lib"))("@electron/asar");
      const pin = extractFile(path.join(resources, "app.asar"), "browser-pins/manifest.json");
      if (!pin.equals(readFileSync(path.join(browserRoot, "manifest.json")))) throw new Error("Packaged browser manifest differs from its application pin");
    }
  }
  await validateDuckdb(resources, context.electronPlatformName, arch, Boolean(context.packager));


}
