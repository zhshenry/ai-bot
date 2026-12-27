import { releaseUrl } from "./openx-url.ts";
import { gunzipSync } from "node:zlib";
import { z } from "zod";
import {
  attachedSkillDeclarationSchema,
  capabilityDeclarationSchema,
  validateAppCapabilityOperations,
  validateConnectorCapabilities,
  type CapabilityDeclaration,
} from "../../shared/app-capabilities.ts";
import { PURE_SKILL_HOST_DEPENDENCIES } from "../../shared/app-skills.ts";
import { isConnectorId, isEnterpriseConnectorId } from "../../shared/connector-packages.ts";
import { checkSignature, compatibleRelease, maxPackageBytes, sha256, signedCatalog, validHistory, type PublicSource } from "./format.ts";
import { deriveLegacyDynamicCapabilities } from "./legacy-capabilities.ts";
import { signedWebDeclaration } from "./web.ts";

const id = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const version = z.string().regex(/^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const header = z.strictObject({
  schema: z.union([z.literal(3), z.literal(4)]),
  source: z.enum(["public", "enterprise"]),
  keyId: id,
  sequence: z.int().positive(),
  issuedAt: z.int().positive(),
  expiresAt: z.int().positive(),
});

const connectorTypeV3 = z.enum(["cli", "desktop", "api", "mcp", "web", "local"]);
const connectorTypeV4 = z.enum(["cli", "desktop", "api", "mcp", "web", "local", "skill"]);

export const appDefinition = z.strictObject({
  id,
  name: z.string().trim().min(1).max(80),
  description: z.string().max(300),
  category: id,
  connectors: z.array(z.strictObject({ id, type: connectorTypeV3 })).min(1).max(12),
});

export const appDefinitionV4 = z.strictObject({
  id,
  name: z.string().trim().min(1).max(80),
  description: z.string().max(500),
  category: id,
  connectors: z.array(z.strictObject({ id, type: connectorTypeV4 })).min(1).max(12),
});

const indexV3 = header.extend({ schema: z.literal(3), catalogSha256: digest, apps: z.array(appDefinition).max(128) });
const indexV4 = header.extend({ schema: z.literal(4), catalogSha256: digest, apps: z.array(appDefinitionV4).max(128) });

export const appEntry = z.strictObject({
  url: z.string().max(2048).optional(),
  platform: z.literal("win32-x64").optional(),
  id,
  version,
  minHost: version,
  changes: z.string().min(1).max(1024),
  bytes: z.int().positive().max(maxPackageBytes),
  sha256: digest,
  signature: signedCatalog.shape.signature,
  format: z.enum(["legacy", "dynamic"]),
});
const packages = header.extend({ entries: z.array(appEntry).max(128), versions: z.array(appEntry).max(512).optional(), revoked: z.array(digest).max(512) });
export type AppEntry = z.infer<typeof appEntry>;
export const pair = z.strictObject({ apps: z.string().max(262144), catalog: z.string().max(262144) });
export type Pair = z.infer<typeof pair>;

function verifiedBody(text: string, source: PublicSource) {
  const envelope = signedCatalog.parse(JSON.parse(text));
  if (Buffer.byteLength(envelope.body) > 131072) throw Error("Catalog too large");
  checkSignature(Buffer.from(envelope.body), envelope.signature, source);
  return JSON.parse(envelope.body);
}

export function readPair(data: Pair, source: PublicSource, now = Date.now()) {
  const rawApps = verifiedBody(data.apps, source) as { schema?: unknown };
  const meta = rawApps?.schema === 4 ? indexV4.parse(rawApps) : indexV3.parse(rawApps);
  const catalog = packages.parse(verifiedBody(data.catalog, source));
  if (meta.catalogSha256 !== sha256(Buffer.from(data.catalog)) || meta.source !== (source.kind ?? "public")
    || meta.keyId !== source.keyId || meta.issuedAt >= meta.expiresAt || meta.issuedAt > now + 300000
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
    const hasLegacy = app.connectors.some(link => isConnectorId(link.id));
    if (!hasLegacy && (isConnectorId(app.id) || ["cursor", "workbuddy", "codeai", "officeace"].includes(app.id)))
      throw Error("Reserved application");
    if (meta.schema === 3) {
      const legacy = isConnectorId(app.connectors[0].id);
      for (const link of app.connectors) {
        const entry = entries.get(link.id);
        if (seen.has(link.id) || !entry || catalog.revoked.includes(entry.sha256)
          || legacy !== (entry.format === "legacy") || legacy !== isConnectorId(link.id)
          || (legacy && isEnterpriseConnectorId(link.id) !== (meta.source === "enterprise"))
          || (!legacy && link.type !== "mcp" && link.type !== "web")) throw Error("Invalid connector reference");
        seen.add(link.id);
      }
      continue;
    }
    // Schema 4 allows mixing legacy and dynamic connectors (including skill packages) inside one application.
    for (const link of app.connectors) {
      const entry = entries.get(link.id);
      const isLegacyId = isConnectorId(link.id);
      if (seen.has(link.id) || !entry || catalog.revoked.includes(entry.sha256)
        || isLegacyId !== (entry.format === "legacy")
        || (isLegacyId && isEnterpriseConnectorId(link.id) !== (meta.source === "enterprise"))
        || (!isLegacyId && link.type !== "mcp" && link.type !== "web" && link.type !== "skill"))
        throw Error("Invalid connector reference");
      seen.add(link.id);
    }
  }
  if (seen.size !== entries.size) throw Error("Unreferenced package");
  if (catalog.versions) {
    if (meta.schema !== 4 || meta.source !== "public"
      || !validHistory(catalog.entries, catalog.versions, catalog.revoked, item => item)
      || catalog.versions.some(e => e.url !== undefined || e.platform !== undefined || entries.get(e.id)?.format !== e.format))
      throw Error("Invalid public application versions");
    const releases = [...catalog.entries, ...catalog.versions];
    for (const id of entries.keys()) {
      const selected = compatibleRelease(releases, id, source.hostVersion, item => item);
      if (selected) entries.set(id, selected);
    }
  }
  return { ...meta, entries, revoked: catalog.revoked, versions: catalog.versions };
}

function unescapeJsonPointer(segment: string): string {
  return segment.replaceAll("~1", "/").replaceAll("~0", "~");
}

const SCHEMA_MAP_KEYS = new Set(["properties", "patternProperties", "dependentSchemas", "$defs", "definitions"]);
const SINGLE_SUBSCHEMA_KEYS = new Set([
  "additionalProperties", "additionalItems", "contains", "not", "if", "then", "else",
  "propertyNames", "unevaluatedProperties", "unevaluatedItems",
]);
const SUBSCHEMA_LIST_KEYS = new Set(["allOf", "anyOf", "oneOf", "prefixItems"]);

function validateSchemaRefsAndDepth(
  node: unknown,
  defs: Record<string, Record<string, unknown>>,
  definitions: Record<string, Record<string, unknown>>,
  depth: number,
  issues: string[],
): void {
  if (depth > 16) {
    issues.push("Tool inputSchema nesting depth exceeds 16");
    return;
  }
  if (!node || typeof node !== "object" || Array.isArray(node)) return;
  const record = node as Record<string, unknown>;
  if ("$dynamicRef" in record || "$recursiveRef" in record || "$dynamicAnchor" in record || "$recursiveAnchor" in record) {
    issues.push("Unsupported dynamic JSON Schema reference keyword");
    return;
  }
  if ("$id" in record) {
    if (typeof record.$id !== "string" || !record.$id.trim()) {
      issues.push("Invalid non-string or empty $id in inputSchema");
      return;
    }
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(record.$id) || record.$id.startsWith("//")) {
      issues.push(`Unsupported external $id in inputSchema: ${record.$id}`);
      return;
    }
  }
  if (depth > 0 && ("$defs" in record || "definitions" in record)) {
    issues.push("Unsupported nested $defs or definitions in inputSchema");
    return;
  }
  if ("$ref" in record) {
    if (typeof record.$ref !== "string") {
      issues.push("Invalid non-string $ref in inputSchema");
      return;
    }
    const ref = record.$ref;
    if (ref.startsWith("#/$defs/")) {
      const target = unescapeJsonPointer(ref.slice("#/$defs/".length));
      if (!target || target.includes("/") || !Object.prototype.hasOwnProperty.call(defs, target)) {
        issues.push(`Unresolved local $ref in inputSchema: ${ref}`);
      }
    } else if (ref.startsWith("#/definitions/")) {
      const target = unescapeJsonPointer(ref.slice("#/definitions/".length));
      if (!target || target.includes("/") || !Object.prototype.hasOwnProperty.call(definitions, target)) {
        issues.push(`Unresolved local $ref in inputSchema: ${ref}`);
      }
    } else {
      issues.push(`Unsupported non-local or invalid $ref in inputSchema: ${ref}`);
    }
  }
  for (const [key, value] of Object.entries(record)) {
    if (!value || typeof value !== "object") continue;
    if (SCHEMA_MAP_KEYS.has(key) && !Array.isArray(value)) {
      for (const child of Object.values(value as Record<string, unknown>)) {
        validateSchemaRefsAndDepth(child, defs, definitions, depth + 1, issues);
      }
    } else if (key === "dependencies" && !Array.isArray(value)) {
      for (const child of Object.values(value as Record<string, unknown>)) {
        if (child && typeof child === "object" && !Array.isArray(child)) {
          validateSchemaRefsAndDepth(child, defs, definitions, depth + 1, issues);
        }
      }
    } else if (key === "items") {
      if (Array.isArray(value)) {
        for (const item of value) validateSchemaRefsAndDepth(item, defs, definitions, depth + 1, issues);
      } else {
        validateSchemaRefsAndDepth(value, defs, definitions, depth + 1, issues);
      }
    } else if (SINGLE_SUBSCHEMA_KEYS.has(key) && !Array.isArray(value)) {
      validateSchemaRefsAndDepth(value, defs, definitions, depth + 1, issues);
    } else if (SUBSCHEMA_LIST_KEYS.has(key) && Array.isArray(value)) {
      for (const item of value) validateSchemaRefsAndDepth(item, defs, definitions, depth + 1, issues);
    }
  }
}

export const toolInputSchema = z.strictObject({
  $schema: z.string().max(256).optional(),
  type: z.literal("object"),
  properties: z.record(z.string(), z.unknown()).optional(),
  required: z.array(z.string().min(1).max(128)).max(64).optional(),
  additionalProperties: z.union([z.boolean(), z.record(z.string(), z.unknown())]).optional(),
  description: z.string().max(500).optional(),
  $defs: z.record(z.string().min(1).max(128), z.record(z.string(), z.unknown())).optional(),
  definitions: z.record(z.string().min(1).max(128), z.record(z.string(), z.unknown())).optional(),
}).superRefine((value, ctx) => {
  if (Buffer.byteLength(JSON.stringify(value), "utf8") > 8192) {
    ctx.addIssue({ code: "custom", message: "Tool inputSchema exceeds 8KB limit" });
    return;
  }
  const issues: string[] = [];
  validateSchemaRefsAndDepth(value, value.$defs ?? {}, value.definitions ?? {}, 0, issues);
  for (const message of issues) {
    ctx.addIssue({ code: "custom", message });
  }
});

const tools = z.array(z.strictObject({
  name: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/),
  description: z.string().min(1).max(500),
  inputSchema: toolInputSchema.optional(),
})).min(1).max(32).refine(items => new Set(items.map(tool => tool.name)).size === items.length);

const appServiceUrl = z.url().refine(value => {
  const u = new URL(value);
  return ["https:", "http:"].includes(u.protocol) && !value.includes("#") && !u.username && !u.password && !u.hash && !u.search && !value.includes("?");
});

const originString = z.url().refine(value => {
  const u = new URL(value);
  return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password && value === u.origin;
});

const originsSchema = z.strictObject({
  business: z.array(originString).min(1).max(16),
  sso: z.array(originString).max(16).optional(),
  asset: z.array(originString).max(16).optional(),
});

const v4MetadataFields = {
  description: z.string().trim().min(1).max(1000).optional(),
  routingHint: z.string().max(400).optional(),
  capabilities: z.array(capabilityDeclarationSchema).max(64).optional(),
  attachedSkills: z.array(attachedSkillDeclarationSchema).max(32).optional(),
  origins: originsSchema.optional(),
  accountScope: z.enum(["personal", "shared", "none"]).optional(),
};

const capabilityIdPattern = z.string().regex(/^[a-z][a-z0-9._-]{0,63}$/);

const skillConfig = z.strictObject({
  skillId: id,
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(500),
  content: z.string().min(1).max(32768),
  requiresCapabilities: z.array(capabilityIdPattern).max(16).optional(),
  optionalCapabilities: z.array(capabilityIdPattern).max(16).optional(),
  requiredDependencies: z.array(z.string().trim().min(1).max(80)).max(8).optional(),
});

export const dynamicPackage = z.discriminatedUnion("type", [
  z.strictObject({ id, version, type: z.literal("mcp"), config: z.strictObject({ url: appServiceUrl, tools }), ...v4MetadataFields }),
  z.strictObject({ id, version, type: z.literal("web"), config: signedWebDeclaration, ...v4MetadataFields }),
  z.strictObject({ id, version, type: z.literal("skill"), config: skillConfig, ...v4MetadataFields }),
]);
export type DynamicPackage = z.infer<typeof dynamicPackage>;

export function packageOrigins(pkg: DynamicPackage): string[] {
  if (pkg.type === "skill") return [];
  const actualOrigin = new URL(pkg.config.url).origin;
  if (pkg.origins) {
    return [...new Set([actualOrigin, ...pkg.origins.business, ...(pkg.origins.sso ?? []), ...(pkg.origins.asset ?? [])])];
  }
  return [actualOrigin];
}

export function validateDynamicPackageOrigins(pkg: DynamicPackage): void {
  if (pkg.type === "skill") return;
  const actualOrigin = new URL(pkg.config.url).origin;
  if (!pkg.origins && actualOrigin.startsWith("http:")) throw Error("HTTP requires explicit signed business origins");
  if (pkg.origins && !pkg.origins.business.includes(actualOrigin)) {
    throw Error(`Service URL origin ${actualOrigin} is outside declared business origins`);
  }
  const businessOrigins = new Set(pkg.origins ? pkg.origins.business : [actualOrigin]);
  if (pkg.type === "web" && pkg.config.network) {
    const { pages, reads, graphql, write } = pkg.config.network;
    const targets = [...Object.values(pages ?? {}), ...(reads ?? []), ...(graphql ?? []), ...(write ? [write.endpoint] : [])];
    if (!pkg.origins || targets.some(t => !businessOrigins.has(new URL(t).origin))
      || write && (graphql?.includes(write.endpoint) || reads?.includes(write.endpoint))) throw Error("Invalid Web request scope");
  }
  for (const cap of pkg.capabilities ?? []) {
    for (const endpoint of cap.endpoints ?? []) {
      const parsed = URL.parse(endpoint);
      if (!parsed || (parsed.protocol !== "https:" && parsed.protocol !== "http:")
        || parsed.username || parsed.password || !businessOrigins.has(parsed.origin)) {
        throw Error(`Capability ${cap.id} endpoint origin is outside declared business origins`);
      }
    }
    if (pkg.type === "web" && cap.operation === "read" && cap.actions?.some(a => a === "fill" || a === "submit")) {
      throw Error(`Read capability ${cap.id} cannot declare write web actions`);
    }
  }
}

export function packageCapabilities(pkg: DynamicPackage) {
  return deriveLegacyDynamicCapabilities(pkg);
}

export function validateDynamicPackageCapabilities(pkg: DynamicPackage): void {
  validateDynamicPackageOrigins(pkg);
  if (pkg.attachedSkills) {
    const seenAttachedIds = new Set<string>();
    for (const sk of pkg.attachedSkills) {
      if (seenAttachedIds.has(sk.id)) {
        throw Error(`Duplicate attached skill id "${sk.id}" in connector "${pkg.id}"`);
      }
      seenAttachedIds.add(sk.id);
    }
  }
  if (!pkg.capabilities || pkg.capabilities.length === 0) return;
  const exposedTools = pkg.type === "mcp" ? pkg.config.tools.map(t => t.name) : [];
  validateConnectorCapabilities(pkg.capabilities, exposedTools);
  if (pkg.attachedSkills) {
    const capIds = new Set(pkg.capabilities.map(c => c.id));
    for (const sk of pkg.attachedSkills) {
      for (const req of sk.requiresCapabilities) {
        if (!capIds.has(req)) throw Error(`Attached skill ${sk.id} requires undeclared capability ${req}`);
      }
      for (const opt of sk.optionalCapabilities ?? []) {
        if (!capIds.has(opt)) throw Error(`Attached skill ${sk.id} references undeclared optional capability ${opt}`);
      }
    }
  }
}

export interface SiblingConnectorValidationContext {
  id: string;
  type: string;
  capabilities?: readonly CapabilityDeclaration[];
  tools?: readonly string[];
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesExclusiveToken(content: string, token: string): boolean {
  const escaped = escapeRegex(token);
  const re = new RegExp(`(?<![A-Za-z0-9_.:-])${escaped}(?![A-Za-z0-9_.:-])`);
  return re.test(content);
}

function matchesBacktickedToken(content: string, token: string): boolean {
  const escaped = escapeRegex(token);
  const re = new RegExp(`\`[^\`\\n]*?(?<![A-Za-z0-9_.:-])${escaped}(?![A-Za-z0-9_.:-])[^\`\\n]*?\``);
  return re.test(content);
}

/**
 * Validates app-wide invariants across dynamic packages (and any legacy sibling connectors):
 * 1. Overlapping capability IDs across connectors agree on operation risk class.
 * 2. Pure-skill v1 apps forbid cross-app dependencies (only host built-ins or empty list allowed) and undeclared capabilities.
 * 3. Top-level app skills cannot require undeclared capabilities or hard-reference a single-channel exclusive tool/command.
 */
export function validateApplicationPackages(
  pkgs: readonly DynamicPackage[],
  options?: { siblingConnectors?: readonly SiblingConnectorValidationContext[] },
): void {
  const extraCaps = (options?.siblingConnectors ?? []).map(s => s.capabilities ?? []);
  validateAppCapabilityOperations([...pkgs.map(packageCapabilities), ...extraCaps]);

  const dynamicConnectors = pkgs.filter(p => p.type !== "skill");
  const legacyConnectors = (options?.siblingConnectors ?? []).filter(s => s.type !== "skill");
  const skillPkgs = pkgs.filter((p): p is Extract<DynamicPackage, { type: "skill" }> => p.type === "skill");
  if (skillPkgs.length === 0) return;

  const seenAppSkillIds = new Set<string>();
  for (const sk of skillPkgs) {
    if (seenAppSkillIds.has(sk.config.skillId)) {
      throw Error(`Duplicate app-level skillId "${sk.config.skillId}" in application`);
    }
    seenAppSkillIds.add(sk.config.skillId);
  }

  const isPureSkillApp = dynamicConnectors.length === 0 && legacyConnectors.length === 0;
  if (isPureSkillApp) {
    for (const sk of skillPkgs) {
      for (const dep of sk.config.requiredDependencies ?? []) {
        if (!PURE_SKILL_HOST_DEPENDENCIES.has(dep)) {
          throw Error(`Pure-skill app v1 cannot declare cross-app or unknown dependency: ${dep}`);
        }
      }
      if ((sk.config.requiresCapabilities?.length ?? 0) > 0 || (sk.config.optionalCapabilities?.length ?? 0) > 0) {
        throw Error(`Pure-skill app ${sk.config.skillId} cannot require connector capabilities`);
      }
    }
    return;
  }

  const allSiblingCapIds = new Set<string>();
  const toolOwners = new Map<string, Set<string>>();
  const recordTool = (tool: string, connectorId: string) => {
    let owners = toolOwners.get(tool);
    if (!owners) {
      owners = new Set<string>();
      toolOwners.set(tool, owners);
    }
    owners.add(connectorId);
  };

  for (const conn of dynamicConnectors) {
    const caps = packageCapabilities(conn);
    for (const cap of caps) {
      allSiblingCapIds.add(cap.id);
      for (const tool of cap.tools ?? []) recordTool(tool, conn.id);
    }
    if (conn.type === "mcp") {
      for (const tool of conn.config.tools) recordTool(tool.name, conn.id);
    }
  }
  for (const sib of legacyConnectors) {
    for (const cap of sib.capabilities ?? []) {
      allSiblingCapIds.add(cap.id);
      for (const tool of cap.tools ?? []) recordTool(tool, sib.id);
    }
    for (const tool of sib.tools ?? []) recordTool(tool, sib.id);
  }

  const exclusiveToolsByConnector = new Map<string, string[]>();
  for (const [tool, owners] of toolOwners.entries()) {
    if (owners.size !== 1) continue;
    const owner = [...owners][0]!;
    const list = exclusiveToolsByConnector.get(owner) ?? [];
    list.push(tool);
    exclusiveToolsByConnector.set(owner, list);
  }
  const connectorIds = [...dynamicConnectors.map(c => c.id), ...legacyConnectors.map(c => c.id)];

  for (const sk of skillPkgs) {
    for (const capId of [...(sk.config.requiresCapabilities ?? []), ...(sk.config.optionalCapabilities ?? [])]) {
      if (!allSiblingCapIds.has(capId)) {
        throw Error(`App skill ${sk.config.skillId} references undeclared capability ${capId}`);
      }
    }
    for (const [connectorId, exclusiveTools] of exclusiveToolsByConnector.entries()) {
      for (const tool of exclusiveTools) {
        if (matchesExclusiveToken(sk.config.content, tool)) {
          throw Error(
            `Top-level app skill ${sk.config.skillId} references single-channel tool "${tool}" exclusive to connector "${connectorId}"; move it to ${connectorId} attachedSkills`,
          );
        }
      }
    }
    for (const connectorId of connectorIds) {
      if (matchesBacktickedToken(sk.config.content, connectorId)) {
        throw Error(
          `Top-level app skill ${sk.config.skillId} references single-channel connector command "${connectorId}"; move it to ${connectorId} attachedSkills`,
        );
      }
    }
  }
}

export function unpack(bytes: Buffer, entry: AppEntry, source: PublicSource) {
  if (entry.bytes !== bytes.length || entry.format !== "dynamic" || sha256(bytes) !== entry.sha256) throw Error("Package mismatch");
  checkSignature(bytes, entry.signature, source);
  const pkg = dynamicPackage.parse(JSON.parse(gunzipSync(bytes, { maxOutputLength: maxPackageBytes }).toString()));
  if (entry.id !== pkg.id || entry.version !== pkg.version) throw Error("Package identity changed");
  validateDynamicPackageCapabilities(pkg);
  return pkg;
}
