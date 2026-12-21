import { execFileSync } from "node:child_process";
import { createPublicKey } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { isPublicConnectorId, publicConnectorIds } from "../../shared/connector-packages.ts";
import { validateAdapter } from "../../server/connector-packages/adapter.ts";
import { archive, packagePath } from "../../server/connector-packages/format.ts";
import { publicConnectorSource } from "../../server/connector-packages/source.ts";
import { stageCatalog } from "./connector-catalog.ts";
import { sources, stageApps } from "./connector-apps.ts";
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
  const { folders } = sources();
  if (selected?.some(id => !folders.has(id))) throw Error("Missing public connector");
  const ids = selected?.filter(isPublicConnectorId) ?? publicConnectorIds;
  const packages = ids.map(id => {
    if (!isPublicConnectorId(id) || !folders.has(id)) throw Error("Missing public connector");
    return readSource(folders.get(id)!, id);
  });
  const key = publisherKey();
  const { publicKey, keyId } = publicConnectorSource;
  if (createPublicKey(key).export({ type: "spki", format: "pem" }) !== publicKey) throw new Error("Unexpected publisher key");
  if (existsSync(dist)) cpSync(dist, output, { recursive: true });
  if (!existsSync(join(output, "connectors.json")) && ids.length !== publicConnectorIds.length)
    throw new Error("Initial catalog must include all public connectors");
  const catalog = stageCatalog({ output, key, keyId, packages, dualPublicCatalog: true, revoke: values.revoke });
  writeFileSync(join(output, "public.pem"), publicKey);
  const extra = stageApps(output, key, catalog, undefined, selected);
  const paths = [...extra.map(file => "dist/" + file), "dist/connectors.json", "dist/connectors-v2.json", "dist/public.pem", ...catalog.entries.map(item => "dist/" + packagePath(item))];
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
