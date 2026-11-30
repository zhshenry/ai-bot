import { createHash } from "node:crypto";
import { createReadStream, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { inspectReleaseFiles, releaseFiles } from "./release-assets.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const files = releaseFiles(pkg.version).slice(0, -1);
const checksums = [];
for (const file of files) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(join(root, "release", file))) hash.update(chunk);
  checksums.push(`${hash.digest("hex")} *${file}`);
}
mkdirSync(join(root, "release/metadata"), { recursive: true });
writeFileSync(join(root, "release/SHA256SUMS.txt"), checksums.join("\n") + "\n");
const assets = await inspectReleaseFiles(join(root, "release"), pkg.version);
writeFileSync(join(root, "release/metadata/assets.json"), JSON.stringify(assets, null, 2) + "\n");
console.log(`Verified ${assets.length} AI Bot Windows release assets; no upload or publication performed.`);
