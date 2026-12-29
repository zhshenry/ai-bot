import { execFileSync } from "node:child_process";
import { createPublicKey, type KeyObject } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { isPublicConnectorId, publicConnectorIds } from "../../shared/connector-packages.ts";
import { validateAdapter } from "../../server/connector-packages/adapter.ts";
import { sessionMapping } from "../../server/native-session-mapping.ts";
import { archive, packagePath, type PackageEntry } from "../../server/connector-packages/format.ts";
import { publicConnectorSource } from "../../server/connector-packages/source.ts";
import { projectDistribution, seedDistribution, stagePublicRenewal } from "./connector-distribution.ts";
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
  if (code && manifest.runtime === "local-app" && id !== "codex" && id !== "codex-desktop") sessionMapping(code);
  return { files, changes };
}

export function stagePublicRelease(options: {
  output: string;
  key: KeyObject;
  keyId?: string;
  root?: string;
  selected?: readonly string[];
  revoke?: string[];
  previousRevocations?: readonly string[];
  retired?: import("../../server/connector-packages/format.ts").RetiredVersion[];
  minimumSequence?: number;
  history?: readonly PackageEntry[];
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
  const catalog = stageCatalog({ output, key, keyId, packages, dualPublicCatalog: true,
    revoke: [...options.previousRevocations ?? [], ...revoke ?? []], minimumSequence: options.minimumSequence, history: options.history, retired: options.retired });
  writeFileSync(join(output, "public.pem"), publicKeyPem);
  const extra = stagePublicAppsV4(output, key, catalog, root, effectiveSelected);
  const files = [
    ...new Set([
      ...extra,
      "connectors.json",
      "connectors-v2.json",
      "public.pem",
      ...[...catalog.entries, ...catalog.versions ?? []].map(item => packagePath(item)),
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
  const seed = seedDistribution(dist, output, key, keyId);
  if (seed.initialUpgrade && selected) {
    const { folders } = sources(applicationRoot);
    if (publicConnectorIds.some(id => !selected.includes(id) &&
      readSource(folders.get(id)!, id).files["manifest.json"].runtime === "local-app"))
      throw Error("Incomplete initial local application upgrade");
  }
  const next = stagePublicRelease({ output: seed.current, key, keyId, selected, history: seed.history,
    retired: seed.dynamic.filter(item => seed.revoked.has(item.sha256) || revoke?.includes(item.sha256)),
    revoke, previousRevocations: [...seed.revoked], minimumSequence: seed.sequence + 6 });
  return { catalog: next.catalog, files: projectDistribution(output, next.catalog, key, seed, next.files) };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    repo: { type: "string" }, publish: { type: "boolean" }, revoke: { type: "string", multiple: true }, renew: { type: "boolean" },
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
  if (values.renew && selected) throw Error("Renewal cannot also publish or revoke a package");
  const { catalog, files } = values.renew ? stagePublicRenewal({ dist, output, key, keyId })
    : stagePublicDistribution({ dist, output, key, keyId, selected, revoke: values.revoke });
  const paths = files.map(file => "dist/" + file);
  console.log(output, "catalog", catalog.sequence, catalog.entries.length, "connectors", new Date(catalog.expiresAt).toISOString());
  if (values.publish && files.length) {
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
