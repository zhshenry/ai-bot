import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CLOUDFLARED_ASSETS, CLOUDFLARED_VERSION } from "../prepare-cloudflared.mjs";

const ROOT = join(import.meta.dirname, "..", "..");
const assets = Object.values(CLOUDFLARED_ASSETS);
const cloudflaredDigests = new Set(assets.flatMap(asset => [asset.sha256, asset.binarySha256]));
const pinnedCloudflared = (source: string) => source.split("\n").filter(line => {
  if (/^\s*-?\s*uses:/.test(line)) return false;
  const digests = line.match(/\b[0-9a-f]{64}\b/g) ?? [];
  return digests.some(digest => cloudflaredDigests.has(digest)) || /cloudflared/i.test(line) && digests.length > 0
    || /https:\/\/github\.com\/cloudflare\/cloudflared\/releases\//.test(line);
});

describe("cloudflared pins have one source", () => {
  it("no workflow hard-codes a digest; they read scripts/prepare-cloudflared.mjs", () => {
    const dir = join(ROOT, ".github", "workflows");
    const pinned = readdirSync(dir).filter((name) => /\.ya?ml$/.test(name)).flatMap((name) =>
      pinnedCloudflared(readFileSync(join(dir, name), "utf8")).map((line) => `${name}: ${line.trim()}`));
    expect(pinned).toEqual([]);
  });

  it("allows other tools' checksums while rejecting duplicated or inline cloudflared pins", () => {
    expect(pinnedCloudflared(`actionlint checksum: ${"a".repeat(64)}`)).toEqual([]);
    expect(pinnedCloudflared(`digest: ${assets[0]!.sha256}`)).toHaveLength(1);
    expect(pinnedCloudflared(`cloudflared checksum: ${"a".repeat(64)}`)).toHaveLength(1);
    expect(pinnedCloudflared("curl https://github.com/cloudflare/cloudflared/releases/download/v1/asset")).toHaveLength(1);
  });

  it("the third-party README lists the version and every asset's digests", () => {
    const readme = readFileSync(join(ROOT, "third_party", "cloudflared", "README.md"), "utf8");
    expect(readme).toContain(`\`cloudflared\` ${CLOUDFLARED_VERSION}`);
    for (const asset of assets) {
      const row = readme.split("\n").find((line) => line.includes(`\`${asset.name}\``));
      expect(row, asset.name).toBeDefined();
      expect(row).toContain(asset.sha256);
      if (asset.binarySha256 !== asset.sha256) expect(row).toContain(asset.binarySha256);
    }
  });
});
