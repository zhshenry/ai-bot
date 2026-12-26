import { execFileSync } from "node:child_process";
import { createPublicKey, type KeyObject } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { isPublicConnectorId, publicConnectorIds } from "../../shared/connector-packages.ts";
import { validateAdapter } from "../../server/connector-packages/adapter.ts";
import { archive, packagePath, verifyCatalog } from "../../server/connector-packages/format.ts";
import { publicCatalogChannel, publicConnectorSource } from "../../server/connector-packages/source.ts";
import { stageCatalog } from "./connector-catalog.ts";
import { applicationRoot, sources, stagePublicAppsV4 } from "./connector-apps.ts";
import { publisherKey } from "./connector-key.ts";

export function readConnector(repo: string, id: string) {
  if (!isPublicConnectorId(id)) throw new Error("Unknown public connector");
  const root = join(repo, "connectors", id);
  return readSource(root, id);
}

export function readSource(root: string, id: string) {
  const source = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const script = join(root, "adapter.js");
  const code = existsSync(script) ? readFileSync(script, "utf8").replaceAll("\r\n", "\n").trim().replace(/^export default /, "") : undefined;
  const files = archive.parse({ ...source.files, "adapter.js": code });
  const manifest = files["manifest.json"];
  if (manifest.id !== id || (manifest.runtime === "hosted-mcp") !== !code)
    throw new Error("Incorrect package or missing adapter: " + id);
  const changes = source.changes;
  if (/https?:\/\/|private key|bearer\s|[a-z]:\\|\b(?:welink|codehub|weclaw)\b/i.test([code, changes].join("\n")))
    throw new Error("Review non-public content: " + id);
  if (code) validateAdapter(code);
  return { files, changes };
}

export function stagePublicRelease(options: {
  output: string;
  key: KeyObject;
  keyId?: string;
  root?: string;
  selected?: readonly string[];
  revoke?: string[];
  minimumSequence?: number;
  /** Skip checking connector-sources/apps has all 30 built-in public connectors when using a custom fixture root. */
  allowPartialInitial?: boolean;
}) {
  const { output, key, selected, revoke } = options;
  const root = options.root ?? applicationRoot;
  const keyId = options.keyId ?? publicConnectorSource.keyId;
  const publicKeyPem = createPublicKey(key).export({ type: "spki", format: "pem" }).toString();
  const { folders } = sources(root);
  if (selected?.some(id => !folders.has(id))) throw Error("Missing public connector");
  const hasExistingCatalog = existsSync(join(output, "connectors.json"));
  const effectiveSelected = selected === undefined && revoke?.length && hasExistingCatalog ? [] : selected;
  const ids = effectiveSelected?.filter(isPublicConnectorId) ?? publicConnectorIds.filter(id => folders.has(id));
  if (!hasExistingCatalog && !options.allowPartialInitial && ids.length !== publicConnectorIds.length) {
    throw new Error("Initial catalog must include all public connectors");
  }
  const packages = ids.map(id => {
    if (!isPublicConnectorId(id) || !folders.has(id)) throw Error("Missing public connector");
    return readSource(folders.get(id)!, id);
  });
  const catalog = stageCatalog({ output, key, keyId, packages, dualPublicCatalog: true, revoke, minimumSequence: options.minimumSequence });
  writeFileSync(join(output, "public.pem"), publicKeyPem);
  const extra = stagePublicAppsV4(output, key, catalog, root, effectiveSelected);
  const files = [
    ...new Set([
      ...extra,
      "connectors.json",
      "connectors-v2.json",
      "public.pem",
      ...catalog.entries.map(item => packagePath(item)),
    ]),
  ];
  return { catalog, files };
}

export function stagePublicDistribution(options: {
  dist: string;
  output: string;
  key: KeyObject;
  keyId: string;
  selected?: readonly string[];
  revoke?: string[];
}) {
  const { dist, output, key, keyId, selected, revoke } = options;
  const current = join(output, publicCatalogChannel);
  const previous = join(dist, publicCatalogChannel);
  const legacy = existsSync(join(dist, "connectors-v2.json"));
  const files: string[] = [];
  if (legacy) {
    for (const name of ["connectors.json", "connectors-v2.json"])
      cpSync(join(dist, name), join(output, name));
    const primary = verifyCatalog(JSON.parse(readFileSync(join(output, "connectors-v2.json"), "utf8")),
      { key: createPublicKey(key), keyId, base: "", hostVersion: "0.3.0", platform: "win32-x64" });
    for (const item of primary.entries) {
      const name = packagePath(item);
      cpSync(join(dist, name), join(output, name));
    }
    if (!existsSync(previous)) {
      const { folders } = sources(applicationRoot);
      if (selected && publicConnectorIds.some(id => !selected.includes(id) &&
        readSource(folders.get(id)!, id).files["manifest.json"].runtime === "local-app"))
        throw Error("Incomplete initial local application upgrade");
      cpSync(dist, current, { recursive: true });
    }
  }
  if (existsSync(previous)) {
    for (const name of ["connectors.json", "connectors-v2.json", "applications.json", "connectors-v3.json", "applications-v4.json", "connectors-v4.json"])
      if (!existsSync(join(previous, name))) throw Error("Incomplete public channel: " + name);
    cpSync(previous, current, { recursive: true });
  }
  const old = legacy ? stageCatalog({ output, key, keyId, packages: [], dualPublicCatalog: true, revoke }) : undefined;
  if (old) files.push("connectors.json", "connectors-v2.json");
  const next = stagePublicRelease({ output: current, key, keyId, selected, revoke: [...new Set([...(old?.revoked ?? []), ...(revoke ?? [])])],
    minimumSequence: old ? old.sequence + 2 : undefined });
  files.push(...next.files.map(path => publicCatalogChannel + "/" + path));
  return { catalog: next.catalog, files };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    repo: { type: "string" }, publish: { type: "boolean" }, revoke: { type: "string", multiple: true },
  } });
  if (!values.repo) throw new Error("Expected --repo <connector directory>");
  const cwd = resolve(values.repo);
  const git = (...args: string[]) => execFileSync("git", args, { cwd, windowsHide: true, encoding: "utf8" }).trim();
  const dist = join(cwd, "dist");
  mkdirSync(resolve(".aibot-scratch/verify-evidence"), { recursive: true });
  const output = mkdtempSync(resolve(".aibot-scratch/verify-evidence/public-catalog-"));
  const url = "https://github.com/zhshenry/ai_bot_connectors.git";
  if (values.publish && (git("remote", "get-url", "--push", "origin") !== url ||
    git("branch", "--show-current") !== "main" || git("diff", "--cached", "--name-only") ||
    git("ls-remote", "origin", "HEAD").split(/\s/)[0] !== git("rev-parse", "HEAD") || git("diff", "--name-only", "--", "dist")))
    throw new Error("Expected clean public distribution at origin/main");
  const selected = positionals.length || values.revoke?.length ? positionals : undefined;
  const key = publisherKey();
  const { publicKey, keyId } = publicConnectorSource;
  if (createPublicKey(key).export({ type: "spki", format: "pem" }) !== publicKey) throw new Error("Unexpected publisher key");
  const { catalog, files } = stagePublicDistribution({ dist, output, key, keyId, selected, revoke: values.revoke });
  const paths = files.map(file => "dist/" + file);
  console.log(output, "catalog", catalog.sequence, catalog.entries.length, "connectors", new Date(catalog.expiresAt).toISOString());
  if (values.publish) {
    for (const path of paths) cpSync(join(output, path.slice(5)), join(cwd, path));
    git("-c", "core.autocrlf=false", "add", "-f", "--", ...paths);
    const changed = git("diff", "--cached", "--name-only").split("\n");
    if (changed.some(path => !paths.includes(path))) throw new Error("Unexpected staged file");
    git("-c", "core.autocrlf=false", "-c", "user.name=zhshenry", "-c", "user.email=54107847+zhshenry@users.noreply.github.com",
      "commit", "--only", "-m", "Update signed connector catalog " + catalog.sequence, "--", ...paths);
    console.log(git("rev-parse", "HEAD"));
    git("push", "origin", "HEAD:refs/heads/main");
  }
}
