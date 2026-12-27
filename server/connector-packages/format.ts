import { createHash, verify, type KeyObject } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { ConnectorFailure } from "./problem.ts";
import { connectorIds, enterpriseConnectorIds, isEnterpriseConnectorId, publicConnectorIds, type ConnectorId } from "../../shared/connector-packages.ts";
import { HOSTED_MCP_ENDPOINTS } from "../../shared/hosted-mcp.ts";

const version = z.string().regex(/^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/);
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const signature = z.string().regex(/^[A-Za-z0-9+/]{86}==$/);
export type GithubRead = "get_me" | "search_repositories";
const tool = z.enum(["get_me", "search_repositories", "read", "write", "receive", "reply", "schedule", "send", "table", "group", "session", "checkin", "discover"]);
export function profile(id: ConnectorId): { runtime: string; tools: string[]; dependencies: string[] } {
  if (isEnterpriseConnectorId(id)) return { runtime: "enterprise", dependencies: [id],
    tools: id === "codehub" ? ["read"] : id === "welink" ? ["read", "send", "write"] : ["discover", "session"] };
  if (Object.hasOwn(HOSTED_MCP_ENDPOINTS, id)) return { runtime: "hosted-mcp", dependencies: [],
    tools: id === "github" ? ["get_me", "search_repositories", "read", "write"] : id === "amap" ? ["read"] : ["read", "write"] };
  if (id === "tmeet") return { runtime: "meeting", tools: ["read", "write"], dependencies: ["tmeet"] };
  if (id === "email") return { runtime: "mail", tools: ["read", "send"], dependencies: [] };
  if (id === "feishu" || id === "qq" || id === "weixin") return { runtime: "channel", dependencies: [],
    tools: ["receive", "reply", ...id === "feishu" ? ["schedule", "send", "table"] : id === "qq" ? ["schedule", "group"] : []] };
  const checkin = ["workbuddy-desktop", "qoder-cn-desktop", "trae-cn-desktop"].includes(id);
  return { runtime: "local-app", tools: ["discover", "session", ...checkin ? ["checkin"] : []], dependencies: [id] };
}
export const maxPackageBytes = 64 * 1024;
export const maxCatalogBytes = 128 * 1024;

export const manifest = z.strictObject({
  id: z.enum(connectorIds),
  source: z.enum(["public", "enterprise"]),
  version,
  minHost: version,
  api: z.literal(1),
  platform: z.literal("win32-x64"),
  runtime: z.enum(["hosted-mcp", "meeting", "mail", "channel", "local-app", "enterprise"]),
  entry: z.literal("connector.json"),
  dependencies: z.array(z.enum(connectorIds)).max(1),
  tools: z.array(tool).min(1).max(5),
}).refine(value => {
  const expected = profile(value.id);
  return (value.source === "enterprise") === isEnterpriseConnectorId(value.id)
    && value.runtime === expected.runtime && isDeepStrictEqual(value.dependencies, expected.dependencies)
    && value.tools.includes(expected.tools[0] as typeof value.tools[number])
    && (value.runtime !== "channel" || value.tools.includes("reply"))
    && new Set(value.tools).size === value.tools.length && value.tools.every(name => expected.tools.includes(name));
});

const service = z.enum(publicConnectorIds);
const declaration = z.union([
  z.strictObject({ service: z.enum(enterpriseConnectorIds), transport: z.literal("native") }),
  z.strictObject({ service, transport: z.literal("http"), authentication: z.literal("host") }),
  z.strictObject({ service: z.literal("tmeet"), meetingDataKeys: z.array(z.enum(["data", "payload", "result"])).min(1).max(3) }),
  z.strictObject({ service: z.literal("email"), pageLimit: z.int().min(1).max(100) }),
  z.strictObject({ service: z.enum(["feishu", "weixin", "qq"]), textField: z.enum(["text", "content"]), replyLimit: z.int().min(1000).max(3000) }),
  z.strictObject({ service, source: z.enum(["desktop", "cli"]), versionFields: z.array(z.enum(["version", "appVersion"])).min(1).max(2).optional() }),
]);
export type Declaration = z.infer<typeof declaration>;

export const archive = z.strictObject({
  "manifest.json": manifest,
  "connector.json": declaration,
  "adapter.js": z.string().min(1).max(32768).refine(code => Buffer.byteLength(code) <= 32768).optional(),
}).refine(files => {
  const { id, runtime } = files["manifest.json"];
  const config = files["connector.json"];
  if (id !== config.service) return false;
  switch (runtime) {
    case "enterprise": return "transport" in config && config.transport === "native" && !!files["adapter.js"];
    case "hosted-mcp": return "transport" in config && files["adapter.js"] === undefined;
    case "meeting": return "meetingDataKeys" in config;
    case "mail": return "pageLimit" in config;
    case "channel": return "textField" in config;
    case "local-app": return "source" in config && config.source === (id.endsWith("-desktop") ? "desktop" : "cli");
  }
});

const entry = z.strictObject({
  manifest,
  bytes: z.int().positive().max(maxPackageBytes),
  sha256: digest,
  signature,
  changes: z.string().trim().min(1).max(1024),
});
export type PackageEntry = z.infer<typeof entry>;
const retiredVersion = z.strictObject({ id: z.string().regex(/^[a-z0-9-]{1,128}$/), version, minHost: version, sha256: digest });
export type RetiredVersion = z.infer<typeof retiredVersion>;

export const catalog = z.strictObject({
  source: z.enum(["public", "enterprise"]),
  keyId: z.string().regex(/^[a-z0-9-]{1,64}$/),
  sequence: z.int().positive(),
  issuedAt: z.int().nonnegative(),
  expiresAt: z.int().positive(),
  entries: z.array(entry).max(128),
  versions: z.array(entry).max(512).optional(),
  retired: z.array(retiredVersion).max(512).optional(),
  revoked: z.array(digest).max(512),
}).refine(c => c.issuedAt < c.expiresAt && new Set(c.entries.map(e => e.manifest.id)).size === c.entries.length
  && c.entries.every(e => e.manifest.source === c.source)
  && !c.entries.some(e => c.revoked.includes(e.sha256))
  && (!c.retired || (c.versions && c.retired.every(item => c.revoked.includes(item.sha256))))
  && (!c.versions || (c.source === "public" && validHistory(c.entries, c.versions, c.revoked, e => e.manifest))));

type Versioned = { id: string; version: string; minHost: string };

export function validHistory<T extends { sha256: string }>(heads: T[], history: T[], revoked: string[],
  metadata: (entry: T) => Versioned & { source?: string }) {
  const latest = new Map(heads.map(item => [metadata(item).id, metadata(item).version]));
  const seen = new Set(heads.map(item => item.sha256));
  const releases = new Set<string>();
  for (const item of history) {
    const { id, version, source } = metadata(item);
    const head = latest.get(id);
    const key = id + "@" + version;
    if (!head || (source !== undefined && source !== "public") || compareVersions(version, head) >= 0
      || releases.has(key) || seen.has(item.sha256) || revoked.includes(item.sha256)) return false;
    seen.add(item.sha256);
    releases.add(key);
  }
  return true;
}

export function compatibleRelease<T>(items: readonly T[], id: string, host: string, metadata: (entry: T) => Versioned) {
  const version = host.replace(/-rc\.\d+$/, "");
  let best: T | undefined;
  for (const item of items) {
    const candidate = metadata(item);
    if (candidate.id === id && compareVersions(version, candidate.minHost) >= 0
      && (!best || compareVersions(candidate.version, metadata(best).version) > 0)) best = item;
  }
  return best;
}
export const signedCatalog = z.strictObject({ body: z.string().max(maxCatalogBytes), signature });
export type SignedCatalog = z.infer<typeof signedCatalog>;
export interface PublicSource {
  unified?: boolean;
  minimumSequence?: number;
  kind?: "public" | "enterprise";
  mode?: "openx";
  company?: () => Promise<boolean>;
  base: string;
  keyId: string;
  key: KeyObject;
  hostVersion: string;
  platform: string;
}

export function compareVersions(a: string, b: string) {
  const other = version.parse(b).split(".").map(Number);
  return version.parse(a).split(".").reduce((order, part, i) => order || Number(part) - other[i], 0);
}

export function sha256(data: Uint8Array) {
  return createHash("sha256").update(data).digest("hex");
}

export function checkSignature(data: Uint8Array, value: string, source: PublicSource) {
  if (source.key.type !== "public" || source.key.asymmetricKeyType !== "ed25519"
    || !verify(null, data, source.key, Buffer.from(signature.parse(value), "base64"))) {
    throw new ConnectorFailure("signature", "Invalid connector signature");
  }
}

export function verifyCatalog(input: unknown, source: PublicSource) {
  const signed = signedCatalog.parse(input);
  const data = Buffer.from(signed.body);
  if (data.length > maxCatalogBytes) throw new Error("Connector catalog too large");
  checkSignature(data, signed.signature, source);
  const result = catalog.parse(JSON.parse(signed.body));
  if (result.source !== (source.kind ?? "public") || result.keyId !== source.keyId) throw new ConnectorFailure("signature", "Unexpected connector signing key");
  return result;
}

export function checkCompatibility(item: PackageEntry, source: PublicSource) {
  if ((source.kind ?? "public") !== item.manifest.source || source.platform !== item.manifest.platform || compareVersions(source.hostVersion.replace(/-rc\.\d+$/, ""), item.manifest.minHost) < 0) {
    throw new Error("Incompatible connector");
  }
}

export function verifyPackage(data: Buffer, item: PackageEntry, source: PublicSource) {
  if (data.length !== item.bytes || sha256(data) !== item.sha256) throw new ConnectorFailure("integrity", "Connector content changed");
  checkSignature(data, item.signature, source);
  // Never extract paths or import connector code into Node.
  const json = gunzipSync(data, { maxOutputLength: maxPackageBytes });
  const content = archive.parse(JSON.parse(json.toString("utf8")));
  if (!isDeepStrictEqual(content["manifest.json"], item.manifest)) throw new Error("Connector manifest mismatch");
  checkCompatibility(item, source);
  return content;
}

export function packagePath(item: PackageEntry) {
  const { id, version } = item.manifest;
  return id + "/" + id + "-" + version + ".aibot";
}
