import { createPublicKey, sign, type KeyObject } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { z } from "zod";
import { writeFileAtomic } from "../../server/atomic.ts";
import {
  appDefinition,
  appDefinitionV4,
  dynamicPackage,
  packageOrigins,
  readPair,
  unpack,
  validateApplicationPackages,
  validateDynamicPackageOrigins,
  type AppEntry,
  type DynamicPackage,
  type Pair,
} from "../../server/connector-packages/app-catalog.ts";
import { catalog, compareVersions, sha256 } from "../../server/connector-packages/format.ts";
import { resolveLegacyConnectorCapabilities } from "../../server/connector-packages/legacy-capabilities.ts";
import { releaseUrl } from "../../server/connector-packages/openx-url.ts";
import { isConnectorId, isEnterpriseConnectorId, isPublicConnectorId } from "../../shared/connector-packages.ts";

export const applicationRoot = join(import.meta.dirname, "../../connector-sources/apps");

function isV3CompatiblePackage(pkg: DynamicPackage): boolean {
  const hasMcpInputSchema = pkg.type === "mcp" && pkg.config.tools.some(t => t.inputSchema !== undefined);
  return pkg.type !== "skill"
    && !hasMcpInputSchema
    && !pkg.capabilities
    && !pkg.attachedSkills
    && !pkg.origins
    && !pkg.description
    && !pkg.routingHint
    && !pkg.accountScope;
}

const MAX_SKILL_CONTENT_CHARS = 32768;

function assertSafeRelativeSkillPath(relPath: string): string {
  const trimmed = relPath.trim();
  if (!trimmed || trimmed.includes("\0") || isAbsolute(trimmed) || /^[A-Za-z]:/.test(trimmed)) {
    throw Error(`Invalid skill file path: ${relPath}`);
  }
  const normalized = trimmed.replaceAll("\\", "/");
  const segments = normalized.split("/");
  if (segments.some(seg => seg === "" || seg === "." || seg === "..") || !normalized.toLowerCase().endsWith(".md")) {
    throw Error(`Skill path must stay within source directory and end with .md: ${relPath}`);
  }
  return normalized;
}

function readControlledSkillFile(relPath: string, searchRoots: readonly string[]): string {
  const safeRel = assertSafeRelativeSkillPath(relPath);
  for (const rootDir of searchRoots) {
    if (!existsSync(rootDir)) continue;
    const realRoot = realpathSync(rootDir);
    const candidate = resolve(realRoot, safeRel);
    const relCheck = relative(realRoot, candidate);
    if (relCheck.startsWith("..") || isAbsolute(relCheck)) {
      throw Error(`Skill file escapes controlled source root: ${relPath}`);
    }
    if (!existsSync(candidate)) continue;
    const realCandidate = realpathSync(candidate);
    const realRel = relative(realRoot, realCandidate);
    if (realRel.startsWith("..") || isAbsolute(realRel)) {
      throw Error(`Skill file symlink escapes controlled source root: ${relPath}`);
    }
    const rawText = readFileSync(realCandidate, "utf8").replace(/^\uFEFF/, "");
    const trimmed = rawText.trim();
    if (!trimmed || rawText.length > MAX_SKILL_CONTENT_CHARS) {
      throw Error(`Skill file content is empty or exceeds limit: ${relPath}`);
    }
    if (trimmed.startsWith("---")) {
      const closing = trimmed.indexOf("\n---", 3);
      if (closing === -1 || !trimmed.slice(closing + 4).trim()) {
        throw Error(`Skill file has unclosed frontmatter or empty body: ${relPath}`);
      }
    }
    return rawText;
  }
  throw Error(`Declared skill file not found in controlled source directory: ${relPath}`);
}

/** Reads declared SKILL.md bodies from controlled source directories into the package before signing. */
export function hydratePackageSkillFiles(
  raw: Record<string, unknown>,
  connectorDir: string,
  appDir: string,
): Record<string, unknown> {
  const roots = [connectorDir, appDir];
  const next: Record<string, unknown> = { ...raw };
  if (Array.isArray(raw.attachedSkills)) {
    next.attachedSkills = raw.attachedSkills.map(entry => {
      if (!entry || typeof entry !== "object") return entry;
      const sk = entry as Record<string, unknown>;
      if (typeof sk.content === "string" && sk.content.trim().length > 0) return sk;
      if (typeof sk.path !== "string") throw Error("Attached skill is missing path");
      return { ...sk, content: readControlledSkillFile(sk.path, roots) };
    });
  }
  if (raw.type === "skill" && raw.config && typeof raw.config === "object") {
    const cfg = { ...(raw.config as Record<string, unknown>) };
    if ((typeof cfg.content !== "string" || !cfg.content.trim()) && typeof cfg.path === "string") {
      cfg.content = readControlledSkillFile(cfg.path, roots);
      delete cfg.path;
    }
    next.config = cfg;
  }
  return next;
}

export function sources(root = applicationRoot) {
  const folders = new Map<string, string>();
  const apps = readdirSync(root).sort().map(folder => {
    const app = appDefinitionV4.parse(JSON.parse(readFileSync(join(root, folder, "app.json"), "utf8")));
    if (folder !== app.id || new Set(app.connectors.map(c => c.type)).size !== app.connectors.length)
      throw Error("Application folder or connector type mismatch");
    for (const link of app.connectors) {
      if (folders.has(link.id) || (isConnectorId(link.id) && !isPublicConnectorId(link.id))) throw Error("Invalid public connector");
      folders.set(link.id, join(root, folder, "connectors", link.type));
    }
    return app;
  });
  return { apps, folders };
}

export function stageApps(output: string, key: KeyObject, legacy: z.infer<typeof catalog>, root = applicationRoot, selected?: readonly string[]) {
  if (legacy.source !== "public") throw Error("Public source required");
  const { apps, folders } = sources(root);
  const trust = { base: "", keyId: legacy.keyId, key: createPublicKey(key), hostVersion: "0.3.0", platform: "win32-x64" };
  const files = ["applications.json", "connectors-v3.json"];
  const [appFile, catalogFile] = files.map(file => join(output, file));
  const old = existsSync(appFile) || existsSync(catalogFile) ? readPair({
    apps: readFileSync(appFile, "utf8"), catalog: readFileSync(catalogFile, "utf8"),
  }, trust) : undefined;
  if (old && old.sequence >= legacy.sequence) throw Error("Catalog sequence must increase");
  const entries: AppEntry[] = legacy.entries.map(({ manifest: { id, version, minHost }, ...rest }) =>
    ({ id, version, minHost, ...rest, format: "legacy" }));
  const signature = (data: Buffer) => sign(null, data, key).toString("base64");
  const builds = new Map<string, Buffer>();
  for (const app of apps) for (const link of app.connectors) {
    if (isPublicConnectorId(link.id)) continue;
    if (selected && !selected.includes(link.id)) {
      const previous = old?.entries.get(link.id);
      if (previous && !legacy.revoked.includes(previous.sha256)) {
        const file = join(output, link.id, link.id + "-" + previous.version + ".aibot");
        const pkg = unpack(readFileSync(file), previous, trust);
        if (pkg.type !== link.type) throw Error("Changed application type");
        entries.push(previous);
      }
      continue;
    }
    const { minHost, changes, ...raw } = JSON.parse(readFileSync(join(folders.get(link.id)!, "package.json"), "utf8"));
    const pkg = dynamicPackage.parse(raw);
    if (pkg.type !== "skill" && !process.env.AI_BOT_PUBLIC_APP_ORIGINS?.split(",").map(value => value.trim()).includes(new URL(pkg.config.url).origin))
      throw Error("Review the public service origin before signing");
    if (pkg.id !== link.id || pkg.type !== link.type) throw Error("Mismatched application");
    const bytes = gzipSync(Buffer.from(JSON.stringify(pkg)));
    const sha = sha256(bytes);
    if (legacy.revoked.includes(sha)) continue;
    const item: AppEntry = { id: link.id, version: pkg.version, minHost, changes, bytes: bytes.length, sha256: sha,
      signature: signature(bytes), format: "dynamic" };
    const previous = old?.entries.get(link.id);
    if (previous && compareVersions(pkg.version, previous.version) <= 0 && sha !== previous.sha256) throw Error("Immutable application version");
    unpack(bytes, item, trust);
    entries.push(item);
    const path = link.id + "/" + link.id + "-" + pkg.version + ".aibot";
    if (existsSync(join(output, path)) && sha256(readFileSync(join(output, path))) !== sha) throw Error("Asset already exists");
    builds.set(path, bytes);
  }
  const signed = (value: object) => {
    const body = JSON.stringify(value);
    return JSON.stringify({ body, signature: signature(Buffer.from(body)) });
  };
  const { sequence, source, keyId, issuedAt, expiresAt, revoked } = legacy;
  const common = { schema: 3, sequence, source, keyId, issuedAt, expiresAt };
  const data = signed({ ...common, entries, revoked });
  const available = apps.map(app => ({ ...app, connectors: app.connectors.filter(link => entries.some(e => e.id === link.id)) }))
    .filter(app => app.connectors.length);
  if (old) for (const [id, entry] of old.entries) {
    if (entry.format === "dynamic" && !revoked.includes(entry.sha256) && !entries.some(item => item.id === id))
      throw Error("Revoke retired packages explicitly");
  }
  const index = signed({ ...common, catalogSha256: sha256(Buffer.from(data)), apps: available });
  readPair({ apps: index, catalog: data }, trust);
  for (const [path, bytes] of builds) {
    const target = join(output, path);
    mkdirSync(dirname(target), { recursive: true });
    if (!existsSync(target)) writeFileSync(target, bytes, { flag: "wx" });
  }
  writeFileAtomic(catalogFile, data);
  writeFileAtomic(appFile, index);
  return [...files, ...builds.keys()];
}

export interface StageV4AppInput {
  id: string;
  name: string;
  description: string;
  category: string;
  connectors: ReadonlyArray<
    | { id: string; type: "cli" | "desktop" | "api" | "mcp" | "web" | "local"; format: "legacy"; url?: string; platform?: "win32-x64" }
    | {
        id: string;
        type: "mcp" | "web" | "skill";
        format: "dynamic";
        minHost: string;
        changes: string;
        pkg: DynamicPackage;
        url?: string;
        platform?: "win32-x64";
        /** Omit from V4 while still evaluating independent V3 retention of an unrevoked prior V3 version. */
        v4Omitted?: boolean;
      }
  >;
}

/**
 * Generates V3 (applications.json + connectors-v3.json) and V4 (applications-v4.json + connectors-v4.json)
 * from one unified artifact manifest and shared revocation set.
 * - Preserves the last V3-compatible unrevoked connector version in V3 when upgrading an existing app to V4
 *   so older V3 clients never lose enabled connectors or existing grants.
 * - Supports signed OpenX Release URLs (`releaseUrls` or per-connector `url`) for legacy native connectors,
 *   dynamic connectors, and standalone skill packages on enterprise catalogs.
 */
export function stageAppsV4(options: {
  output: string;
  key: KeyObject;
  legacy: z.infer<typeof catalog>;
  apps: readonly StageV4AppInput[];
  revoke?: readonly string[];
  allowAnyOrigin?: boolean;
  releaseUrls?: Readonly<Record<string, string>>;
  v3ReleaseUrls?: Readonly<Record<string, string>>;
  previousV3?: Pair;
  history?: readonly AppEntry[];
}) {
  const { output, key, legacy, apps } = options;
  const source = legacy.source;
  const trust = {
    kind: source,
    base: source === "enterprise" ? "file:///local/" : "",
    keyId: legacy.keyId,
    key: createPublicKey(key),
    hostVersion: "99999999.0.0",
    platform: "win32-x64",
  };
  const signature = (data: Buffer) => sign(null, data, key).toString("base64");
  const signed = (value: object) => {
    const body = JSON.stringify(value);
    return JSON.stringify({ body, signature: signature(Buffer.from(body)) });
  };

  const v3AppFile = join(output, "applications.json");
  const v3CatFile = join(output, "connectors-v3.json");
  const prevV3 = options.previousV3
    ? readPair(options.previousV3, trust, legacy.issuedAt)
    : (existsSync(v3AppFile) && existsSync(v3CatFile)
        ? readPair({ apps: readFileSync(v3AppFile, "utf8"), catalog: readFileSync(v3CatFile, "utf8") }, trust, legacy.issuedAt)
        : undefined);

  const attachReleaseMeta = (id: string, explicitUrl?: string, explicitPlatform?: "win32-x64"): Pick<AppEntry, "url" | "platform"> => {
    const url = explicitUrl ?? options.releaseUrls?.[id];
    if (!url) return explicitPlatform ? { platform: explicitPlatform } : {};
    if (source !== "enterprise") throw Error(`Release URL is enterprise-only: ${id}`);
    releaseUrl(url);
    return { url, ...(explicitPlatform ? { platform: explicitPlatform } : {}) };
  };

  const revoked = [...new Set([...legacy.revoked, ...(options.revoke ?? [])])];
  const legacyEntries = new Map<string, AppEntry>(
    legacy.entries.map(({ manifest: { id, version, minHost }, ...rest }) => [
      id,
      { id, version, minHost, ...rest, format: "legacy" as const },
    ]),
  );

  const builds = new Map<string, Buffer>();
  const v4Entries = new Map<string, AppEntry>();
  const v4Apps: z.infer<typeof appDefinitionV4>[] = [];
  const v3Entries = new Map<string, AppEntry>();
  type V3Link = { id: string; type: "cli" | "desktop" | "api" | "mcp" | "web" | "local" };
  type V3AppSpec = { id: string; name: string; description: string; category: string };
  const v3AppMap = new Map<string, { spec: V3AppSpec; connectors: V3Link[] }>();
  const prevV3ParentByConnector = new Map<string, V3AppSpec>();
  if (prevV3) {
    for (const prevApp of prevV3.apps) {
      const spec: V3AppSpec = { id: prevApp.id, name: prevApp.name, description: prevApp.description, category: prevApp.category };
      for (const link of prevApp.connectors) {
        prevV3ParentByConnector.set(link.id, spec);
      }
    }
  }
  const addToV3App = (spec: V3AppSpec, items: ReadonlyArray<{ link: V3Link; entry: AppEntry }>) => {
    let bucket = v3AppMap.get(spec.id);
    if (!bucket) {
      bucket = { spec: { ...spec, description: spec.description.slice(0, 300) }, connectors: [] };
      v3AppMap.set(spec.id, bucket);
    }
    for (const { link, entry } of items) {
      if (!bucket.connectors.some(c => c.id === link.id)) bucket.connectors.push(link);
      v3Entries.set(entry.id, entry);
    }
  };

  const allowedOrigins = (source === "public"
    ? process.env.AI_BOT_PUBLIC_APP_ORIGINS
    : process.env.AI_BOT_ENTERPRISE_APP_ORIGINS
  )?.split(",").map(v => v.trim()).filter(Boolean) ?? [];

  for (const app of apps) {
    const dynamicPkgsInApp: DynamicPackage[] = [];
    const legacySiblingsInApp: Array<{ id: string; type: string; capabilities: ReturnType<typeof resolveLegacyConnectorCapabilities> }> = [];
    const appV4Links: Array<{ id: string; type: "cli" | "desktop" | "api" | "mcp" | "web" | "local" | "skill" }> = [];
    const appV3LegacyItems: Array<{ link: V3Link; entry: AppEntry }> = [];
    const appV3DynamicItems: Array<{ link: V3Link; entry: AppEntry; hadPrevV3: boolean }> = [];

    for (const link of app.connectors) {
      if (link.format === "legacy") {
        const baseEntry = legacyEntries.get(link.id);
        if (!baseEntry || revoked.includes(baseEntry.sha256)) continue;
        if (source === "enterprise" && !isEnterpriseConnectorId(link.id)) throw Error(`Invalid enterprise legacy id: ${link.id}`);
        if (source === "public" && !isPublicConnectorId(link.id)) throw Error(`Invalid public legacy id: ${link.id}`);
        const entry: AppEntry = { ...baseEntry, ...attachReleaseMeta(link.id, link.url, link.platform) };
        v4Entries.set(entry.id, entry);
        appV4Links.push({ id: link.id, type: link.type });
        legacySiblingsInApp.push({ id: link.id, type: link.type, capabilities: resolveLegacyConnectorCapabilities(link.id) });
        if (!isConnectorId(link.id)) throw Error(`Unknown legacy id: ${link.id}`);
        appV3LegacyItems.push({ link: { id: link.id, type: link.type }, entry });
        continue;
      }

      const pkg = dynamicPackage.parse(link.pkg);
      if (pkg.id !== link.id || pkg.type !== link.type) throw Error(`Mismatched package ${link.id}`);
      if (pkg.attachedSkills) {
        for (const sk of pkg.attachedSkills) {
          if (!sk.content || !sk.content.trim()) {
            throw Error(`Attached skill "${sk.id}" in "${pkg.id}" is missing packaged SKILL.md content (${sk.path})`);
          }
        }
      }
      validateDynamicPackageOrigins(pkg);
      if (!options.allowAnyOrigin && pkg.type !== "skill" && allowedOrigins.length > 0) {
        for (const origin of packageOrigins(pkg)) {
          if (!allowedOrigins.includes(origin)) throw Error(`Origin not allowlisted for signing: ${origin}`);
        }
      }
      const bytes = gzipSync(Buffer.from(JSON.stringify(pkg)));
      const sha = sha256(bytes);
      const v4Revoked = link.v4Omitted === true || revoked.includes(sha);
      let v4Entry: AppEntry | undefined;
      if (!v4Revoked) {
        v4Entry = {
          id: link.id,
          version: pkg.version,
          minHost: link.minHost,
          changes: link.changes,
          bytes: bytes.length,
          sha256: sha,
          signature: signature(bytes),
          format: "dynamic",
          ...attachReleaseMeta(link.id, link.url, link.platform),
        };
        unpack(bytes, v4Entry, trust);
        dynamicPkgsInApp.push(pkg);
        v4Entries.set(v4Entry.id, v4Entry);
        appV4Links.push({ id: link.id, type: link.type });
        const relPath = `${link.id}/${link.id}-${pkg.version}.aibot`;
        if (existsSync(join(output, relPath)) && sha256(readFileSync(join(output, relPath))) !== sha) {
          throw Error(`Immutable package conflict: ${relPath}`);
        }
        builds.set(relPath, bytes);
      }

      // Evaluate V3 compatibility independently of V4 revocation so revoking a V4 version never harms an unrevoked V3 version.
      if (link.type !== "skill") {
        const prevEntry = prevV3?.entries.get(link.id);
        if (!v4Revoked && v4Entry && isV3CompatiblePackage(pkg)) {
          appV3DynamicItems.push({ link: { id: link.id, type: link.type }, entry: v4Entry, hadPrevV3: Boolean(prevEntry) });
        } else if (prevEntry && prevEntry.format === "dynamic" && !revoked.includes(prevEntry.sha256)) {
          const prevAssetPath = join(output, prevEntry.id, `${prevEntry.id}-${prevEntry.version}.aibot`);
          if (!existsSync(prevAssetPath)) {
            throw Error(`Previous V3-compatible asset missing: ${prevEntry.id}-${prevEntry.version}.aibot`);
          }
          const prevPkg = unpack(readFileSync(prevAssetPath), prevEntry, trust);
          if (prevPkg.type !== link.type) throw Error(`Incompatible retained V3 type for ${link.id}`);
          const retainedUrl = options.v3ReleaseUrls?.[link.id] ?? prevEntry.url;
          if (retainedUrl) releaseUrl(retainedUrl);
          const retained: AppEntry = retainedUrl ? { ...prevEntry, url: retainedUrl } : prevEntry;
          appV3DynamicItems.push({ link: { id: link.id, type: link.type }, entry: retained, hadPrevV3: true });
        }
      }
    }

    if (dynamicPkgsInApp.length > 0) {
      validateApplicationPackages(dynamicPkgsInApp, { siblingConnectors: legacySiblingsInApp });
    }
    if (appV4Links.length > 0) {
      v4Apps.push(appDefinitionV4.parse({
        id: app.id, name: app.name, description: app.description, category: app.category, connectors: appV4Links,
      }));
    }

    // Emit strictly schema-3 compliant V3 app entries while preserving existing V3 parent app IDs for dynamic connectors.
    if (appV3LegacyItems.length > 0 && appV3DynamicItems.length === 0) {
      addToV3App(app, appV3LegacyItems);
    } else if (appV3LegacyItems.length === 0 && appV3DynamicItems.length > 0) {
      addToV3App(app, appV3DynamicItems);
    } else if (appV3LegacyItems.length > 0 && appV3DynamicItems.length > 0) {
      const prevAppAtId = prevV3?.apps.find(a => a.id === app.id);
      const idWasDynamicInV3 = Boolean(prevAppAtId && !isConnectorId(prevAppAtId.connectors[0].id))
        || (!isConnectorId(app.id) && appV3DynamicItems.some(item => prevV3ParentByConnector.get(item.link.id)?.id === app.id));
      if (idWasDynamicInV3) {
        // Keep app.id as pure-dynamic V3 app so V3 clients preserve parent app ID & grants; place legacy connectors in their own V3 legacy apps.
        addToV3App(app, appV3DynamicItems);
        for (const leg of appV3LegacyItems) {
          const prevLegacyApp = prevV3ParentByConnector.get(leg.link.id);
          const legacySpec: V3AppSpec = prevLegacyApp && prevLegacyApp.id !== app.id
            ? { id: prevLegacyApp.id, name: prevLegacyApp.name, description: prevLegacyApp.description, category: prevLegacyApp.category }
            : { id: leg.link.id, name: leg.link.id, description: app.description, category: app.category };
          addToV3App(legacySpec, [leg]);
        }
      } else {
        // Keep app.id as pure-legacy V3 app; retain any previously-published dynamic connectors under their original V3 parent app IDs.
        addToV3App(app, appV3LegacyItems);
        for (const dyn of appV3DynamicItems) {
          if (!dyn.hadPrevV3) continue;
          const prevDynApp = prevV3ParentByConnector.get(dyn.link.id);
          if (prevDynApp && prevDynApp.id !== app.id) {
            addToV3App({ id: prevDynApp.id, name: prevDynApp.name, description: prevDynApp.description, category: prevDynApp.category }, [dyn]);
          }
        }
      }
    }
  }

  const v3Apps: z.infer<typeof appDefinition>[] = [...v3AppMap.values()].map(({ spec, connectors }) =>
    appDefinition.parse({ ...spec, connectors }),
  );

  const { sequence, keyId, issuedAt, expiresAt } = legacy;
  const commonV3 = { schema: 3 as const, sequence, source, keyId, issuedAt, expiresAt };
  const commonV4 = { schema: 4 as const, sequence, source, keyId, issuedAt, expiresAt };

  const v3CatalogText = signed({ ...commonV3, entries: [...v3Entries.values()], revoked });
  const v3AppsText = signed({ ...commonV3, catalogSha256: sha256(Buffer.from(v3CatalogText)), apps: v3Apps });
  readPair({ apps: v3AppsText, catalog: v3CatalogText }, trust, issuedAt);

  const versions = options.history?.filter(item => {
    const head = v4Entries.get(item.id);
    return head && head.sha256 !== item.sha256 && !revoked.includes(item.sha256);
  });
  const v4CatalogText = signed({ ...commonV4, entries: [...v4Entries.values()], versions, revoked });
  const v4AppsText = signed({ ...commonV4, catalogSha256: sha256(Buffer.from(v4CatalogText)), apps: v4Apps });
  readPair({ apps: v4AppsText, catalog: v4CatalogText }, trust, issuedAt);

  mkdirSync(output, { recursive: true });
  for (const [relPath, bytes] of builds) {
    const target = join(output, relPath);
    mkdirSync(dirname(target), { recursive: true });
    if (!existsSync(target)) writeFileSync(target, bytes, { flag: "wx" });
  }
  writeFileAtomic(v3CatFile, v3CatalogText);
  writeFileAtomic(v3AppFile, v3AppsText);
  writeFileAtomic(join(output, "connectors-v4.json"), v4CatalogText);
  writeFileAtomic(join(output, "applications-v4.json"), v4AppsText);

  return {
    v3: { apps: v3AppsText, catalog: v3CatalogText },
    v4: { apps: v4AppsText, catalog: v4CatalogText },
    files: ["applications.json", "connectors-v3.json", "applications-v4.json", "connectors-v4.json", ...builds.keys()],
  };
}

/**
 * Stages public V3 + V4 application catalogs directly from `connector-sources/apps/`
 * alongside `connectors.json` + `connectors-v2.json` (total up to 6 signed public catalogs).
 */
export function stagePublicAppsV4(
  output: string,
  key: KeyObject,
  legacy: z.infer<typeof catalog>,
  root = applicationRoot,
  selected?: readonly string[],
) {
  if (legacy.source !== "public") throw Error("Public source required");
  const { apps, folders } = sources(root);
  const trust = { base: "", keyId: legacy.keyId, key: createPublicKey(key), hostVersion: "99999999.0.0", platform: "win32-x64" };
  const v3AppFile = join(output, "applications.json");
  const v3CatFile = join(output, "connectors-v3.json");
  const v4AppFile = join(output, "applications-v4.json");
  const v4CatFile = join(output, "connectors-v4.json");
  const oldV3 = existsSync(v3AppFile) && existsSync(v3CatFile)
    ? readPair({ apps: readFileSync(v3AppFile, "utf8"), catalog: readFileSync(v3CatFile, "utf8") }, trust, legacy.issuedAt)
    : undefined;
  const oldV4 = existsSync(v4AppFile) && existsSync(v4CatFile)
    ? readPair({ apps: readFileSync(v4AppFile, "utf8"), catalog: readFileSync(v4CatFile, "utf8") }, trust, legacy.issuedAt)
    : undefined;
  if ((oldV3 && oldV3.sequence >= legacy.sequence) || (oldV4 && oldV4.sequence >= legacy.sequence)) {
    throw Error("Catalog sequence must increase");
  }

  const allowedOrigins = process.env.AI_BOT_PUBLIC_APP_ORIGINS?.split(",").map(v => v.trim()).filter(Boolean) ?? [];
  const v4AppInputs: StageV4AppInput[] = [];
  const activeV4DynamicIds = new Set<string>();
  const activeV3DynamicIds = new Set<string>();

  for (const app of apps) {
    const connectors: StageV4AppInput["connectors"][number][] = [];
    for (const link of app.connectors) {
      if (isPublicConnectorId(link.id)) {
        if (link.type === "skill") throw Error(`Legacy connector cannot be skill: ${link.id}`);
        connectors.push({ id: link.id, type: link.type, format: "legacy" });
        continue;
      }
      if (link.type !== "mcp" && link.type !== "web" && link.type !== "skill") {
        throw Error(`Unsupported dynamic connector type: ${link.type}`);
      }
      // Keep V3 and V4 histories strictly independent once V4 exists so a revoked V4 connector never resurrects V3 into V4.
      const prevV4Entry = oldV4 ? oldV4.entries.get(link.id) : oldV3?.entries.get(link.id);
      const prevV3Entry = oldV3?.entries.get(link.id);
      if (selected && !selected.includes(link.id)) {
        if (prevV4Entry && prevV4Entry.format === "dynamic" && !legacy.revoked.includes(prevV4Entry.sha256)) {
          const prevFile = join(output, prevV4Entry.id, `${prevV4Entry.id}-${prevV4Entry.version}.aibot`);
          const prevPkg = unpack(readFileSync(prevFile), prevV4Entry, trust);
          if (prevPkg.type !== link.type) throw Error("Changed application type");
          connectors.push({
            id: link.id, type: link.type, format: "dynamic",
            minHost: prevV4Entry.minHost, changes: prevV4Entry.changes, pkg: prevPkg,
          });
          activeV4DynamicIds.add(link.id);
          if ((link.type !== "skill" && isV3CompatiblePackage(prevPkg))
            || (prevV3Entry && prevV3Entry.format === "dynamic" && link.type !== "skill" && !legacy.revoked.includes(prevV3Entry.sha256))) {
            activeV3DynamicIds.add(link.id);
          }
        } else if (prevV3Entry && prevV3Entry.format === "dynamic" && link.type !== "skill" && !legacy.revoked.includes(prevV3Entry.sha256)) {
          const prevFile = join(output, prevV3Entry.id, `${prevV3Entry.id}-${prevV3Entry.version}.aibot`);
          const prevPkg = unpack(readFileSync(prevFile), prevV3Entry, trust);
          if (prevPkg.type !== link.type) throw Error("Changed application type");
          connectors.push({
            id: link.id, type: link.type, format: "dynamic", v4Omitted: true,
            minHost: prevV3Entry.minHost, changes: prevV3Entry.changes, pkg: prevPkg,
          });
          activeV3DynamicIds.add(link.id);
        }
        continue;
      }
      const connectorDir = folders.get(link.id)!;
      const appDir = join(root, app.id);
      const { minHost, changes, ...raw } = JSON.parse(readFileSync(join(connectorDir, "package.json"), "utf8"));
      const pkg = dynamicPackage.parse(hydratePackageSkillFiles(raw, connectorDir, appDir));
      validateDynamicPackageOrigins(pkg);
      if (pkg.type !== "skill") {
        for (const origin of packageOrigins(pkg)) {
          if (!allowedOrigins.includes(origin)) throw Error("Review the public service origin before signing");
        }
      }
      const bytes = gzipSync(Buffer.from(JSON.stringify(pkg)));
      const sha = sha256(bytes);
      if (legacy.retired?.some(item => item.id === link.id && compareVersions(pkg.version, item.version) <= 0))
        throw Error("Retired application version is immutable");
      for (const prev of [prevV4Entry, prevV3Entry]) {
        if (prev && compareVersions(pkg.version, prev.version) <= 0 && sha !== prev.sha256) {
          throw Error("Immutable application version");
        }
      }
      const assetDir = join(output, link.id);
      if (existsSync(assetDir)) {
        const prefix = `${link.id}-`;
        for (const file of readdirSync(assetDir)) {
          if (!file.startsWith(prefix) || !file.endsWith(".aibot")) continue;
          const diskVersion = file.slice(prefix.length, -".aibot".length);
          const diskSha = sha256(readFileSync(join(assetDir, file)));
          if (compareVersions(pkg.version, diskVersion) <= 0 && sha !== diskSha) {
            throw Error("Immutable application version");
          }
        }
      }
      connectors.push({ id: link.id, type: link.type, format: "dynamic", minHost, changes, pkg });
      if (!legacy.revoked.includes(sha)) activeV4DynamicIds.add(link.id);
      if ((link.type !== "skill" && !legacy.revoked.includes(sha) && isV3CompatiblePackage(pkg))
        || (prevV3Entry && prevV3Entry.format === "dynamic" && link.type !== "skill" && !legacy.revoked.includes(prevV3Entry.sha256))) {
        activeV3DynamicIds.add(link.id);
      }
    }
    if (connectors.length) {
      v4AppInputs.push({ id: app.id, name: app.name, description: app.description, category: app.category, connectors });
    }
  }

  if (oldV4) {
    for (const [id, entry] of oldV4.entries) {
      if (entry.format === "dynamic" && !legacy.revoked.includes(entry.sha256) && !activeV4DynamicIds.has(id)) {
        throw Error("Revoke retired packages explicitly");
      }
    }
  }
  if (oldV3) {
    for (const [id, entry] of oldV3.entries) {
      if (entry.format === "dynamic" && !legacy.revoked.includes(entry.sha256) && !activeV3DynamicIds.has(id)) {
        throw Error("Revoke retired packages explicitly");
      }
    }
  }

  const history: AppEntry[] | undefined = legacy.versions?.map(({ manifest: { id, version, minHost }, ...item }) =>
    ({ ...item, id, version, minHost, format: "legacy" }));
  if (history && oldV4) {
    for (const entry of [...oldV4.entries.values(), ...oldV4.versions ?? []]) {
      if (entry.format === "dynamic" && !legacy.revoked.includes(entry.sha256)) {
        unpack(readFileSync(join(output, entry.id, `${entry.id}-${entry.version}.aibot`)), entry, trust);
        history.push(entry);
      }
    }
  }
  return stageAppsV4({ output, key, legacy, apps: v4AppInputs, allowAnyOrigin: true, history }).files;
}
