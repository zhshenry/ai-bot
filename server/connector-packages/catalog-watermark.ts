import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { writeFileAtomic } from "../atomic.ts";

export type CatalogSchemaVersion = 0 | 1 | 2 | 3 | 4;

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const watermarkSchema = z.strictObject({
  version: z.literal(1),
  source: z.enum(["public", "enterprise"]),
  highestSeenCatalogVersion: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  revoked: z.array(digest).max(2048),
  updatedAt: z.int().nonnegative(),
});
export type CatalogWatermark = z.infer<typeof watermarkSchema>;

/** Per-source persistent monotonic catalog version watermark and revocation latch. */
export class CatalogWatermarkStore {
  private readonly file: string;
  private readonly source: "public" | "enterprise";

  constructor(directory: string, source: "public" | "enterprise") {
    this.source = source;
    this.file = join(directory, `${source}-catalog-watermark.json`);
  }

  read(): CatalogWatermark {
    if (!existsSync(this.file)) {
      return { version: 1, source: this.source, highestSeenCatalogVersion: 0, revoked: [], updatedAt: 0 };
    }
    const parsed = watermarkSchema.parse(JSON.parse(readFileSync(this.file, "utf8")));
    if (parsed.source !== this.source) throw new Error("Catalog watermark source mismatch");
    return parsed;
  }

  highestVersion(): CatalogSchemaVersion {
    return this.read().highestSeenCatalogVersion;
  }

  /** Checks whether a candidate catalog version is allowed under monotonic anti-downgrade rules. */
  allowsVersion(candidate: Exclude<CatalogSchemaVersion, 0>): boolean {
    const highest = this.highestVersion();
    if (highest === 0) return true;
    return candidate >= highest;
  }

  /** Ensures no previously revoked package hash is ever dropped or resurrected by an older catalog. */
  allowsRevokedSet(nextRevoked: readonly string[]): boolean {
    const prev = this.read().revoked;
    return prev.every(hash => nextRevoked.includes(hash));
  }

  isRevoked(sha256: string): boolean {
    return this.read().revoked.includes(sha256);
  }

  /** Monotonically advances the accepted catalog version and merges the revoked hash set. */
  record(acceptedVersion: Exclude<CatalogSchemaVersion, 0>, nextRevoked: readonly string[] = []): CatalogWatermark {
    const prev = this.read();
    if (acceptedVersion < prev.highestSeenCatalogVersion) {
      throw new Error(`Catalog downgrade refused for ${this.source}: ${acceptedVersion} < ${prev.highestSeenCatalogVersion}`);
    }
    if (!prev.revoked.every(hash => nextRevoked.includes(hash))) {
      throw new Error(`Catalog revocation rollback refused for ${this.source}`);
    }
    const mergedRevoked = [...new Set([...prev.revoked, ...nextRevoked])];
    const next: CatalogWatermark = {
      version: 1,
      source: this.source,
      highestSeenCatalogVersion: acceptedVersion,
      revoked: mergedRevoked,
      updatedAt: Date.now(),
    };
    mkdirSync(join(this.file, ".."), { recursive: true });
    writeFileAtomic(this.file, JSON.stringify(next), { mode: 0o600 });
    return next;
  }
}
