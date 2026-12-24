import { releaseUrl } from "./openx-url.ts";
import { gunzipSync } from "node:zlib";
import { z } from "zod";
import { isConnectorId, isEnterpriseConnectorId } from "../../shared/connector-packages.ts";
import { checkSignature, maxPackageBytes, sha256, signedCatalog, type PublicSource } from "./format.ts";
import { webDeclaration } from "./web.ts";

const id = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const version = z.string().regex(/^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const header = z.strictObject({
  schema: z.literal(3), source: z.enum(["public", "enterprise"]), keyId: id,
  sequence: z.int().positive(), issuedAt: z.int().positive(), expiresAt: z.int().positive(),
});
export const appDefinition = z.strictObject({
  id, name: z.string().trim().min(1).max(80), description: z.string().max(300), category: id,
  connectors: z.array(z.strictObject({ id, type: z.enum(["cli", "desktop", "api", "mcp", "web", "local"]) })).min(1).max(12),
});
const index = header.extend({ catalogSha256: digest, apps: z.array(appDefinition).max(128) });
export const appEntry = z.strictObject({
  url: z.string().max(2048).optional(), platform: z.literal("win32-x64").optional(),
  id, version, minHost: version, changes: z.string().min(1).max(1024), bytes: z.int().positive().max(maxPackageBytes),
  sha256: digest, signature: signedCatalog.shape.signature, format: z.enum(["legacy", "dynamic"]),
});
const packages = header.extend({ entries: z.array(appEntry).max(128), revoked: z.array(digest).max(512) });
export type AppEntry = z.infer<typeof appEntry>;
export const pair = z.strictObject({ apps: z.string().max(262144), catalog: z.string().max(262144) });
export type Pair = z.infer<typeof pair>;

function verifiedBody(text: string, source: PublicSource) {
  const envelope = signedCatalog.parse(JSON.parse(text));
  if (Buffer.byteLength(envelope.body) > 131072) throw Error("Catalog too large");
  checkSignature(Buffer.from(envelope.body), envelope.signature, source);
  return JSON.parse(envelope.body);
}

export function readPair(data: Pair, source: PublicSource) {
  const meta = index.parse(verifiedBody(data.apps, source));
  const catalog = packages.parse(verifiedBody(data.catalog, source));
  if (meta.catalogSha256 !== sha256(Buffer.from(data.catalog)) || meta.source !== (source.kind ?? "public")
    || meta.keyId !== source.keyId || meta.issuedAt >= meta.expiresAt || meta.issuedAt > Date.now() + 300000
    || Object.keys(header.shape).some(field => meta[field as keyof typeof header.shape] !== catalog[field as keyof typeof header.shape]))
    throw Error("Invalid application catalog pair");
  const entries = new Map(catalog.entries.map(entry => [entry.id, entry]));
  for (const entry of catalog.entries) {
    if (entry.url === undefined && entry.platform === undefined) continue;
    if (source.kind !== "enterprise" || (!source.mode && !source.base.startsWith("file:"))) throw Error("Unexpected Release metadata");
    if (entry.url !== undefined) releaseUrl(entry.url);
  }
  const seen = new Set<string>();
  if (new Set(meta.apps.map(app => app.id)).size !== meta.apps.length || entries.size !== catalog.entries.length)
    throw Error("Duplicate application or connector");
  for (const app of meta.apps) {
    const legacy = isConnectorId(app.connectors[0].id);
    if (!legacy && (isConnectorId(app.id) || ["cursor", "workbuddy", "codeai", "officeace"].includes(app.id)))
      throw Error("Reserved application");
    for (const link of app.connectors) {
      const entry = entries.get(link.id);
      if (seen.has(link.id) || !entry || catalog.revoked.includes(entry.sha256)
        || legacy !== (entry.format === "legacy") || legacy !== isConnectorId(link.id)
        || (legacy && isEnterpriseConnectorId(link.id) !== (meta.source === "enterprise"))
        || (!legacy && link.type !== "mcp" && link.type !== "web")) throw Error("Invalid connector reference");
      seen.add(link.id);
    }
  }
  if (seen.size !== entries.size) throw Error("Unreferenced package");
  return { ...meta, entries, revoked: catalog.revoked };
}

const tools = z.array(z.strictObject({
  name: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/), description: z.string().min(1).max(500),
})).min(1).max(32).refine(items => new Set(items.map(tool => tool.name)).size === items.length);
const url = z.url().refine(value => {
  const u = new URL(value);
  return u.protocol === "https:" && !u.username && !u.password && !u.hash && !u.search && !value.includes("?");
});
export const dynamicPackage = z.discriminatedUnion("type", [
  z.strictObject({ id, version, type: z.literal("mcp"), config: z.strictObject({ url, tools }) }),
  z.strictObject({ id, version, type: z.literal("web"), config: webDeclaration }),
]);
export type DynamicPackage = z.infer<typeof dynamicPackage>;

export function unpack(bytes: Buffer, entry: AppEntry, source: PublicSource) {
  if (entry.bytes !== bytes.length || entry.format !== "dynamic" || sha256(bytes) !== entry.sha256) throw Error("Package mismatch");
  checkSignature(bytes, entry.signature, source);
  const pkg = dynamicPackage.parse(JSON.parse(gunzipSync(bytes, { maxOutputLength: maxPackageBytes }).toString()));
  if (entry.id !== pkg.id || entry.version !== pkg.version) throw Error("Package identity changed");
  return pkg;
}
