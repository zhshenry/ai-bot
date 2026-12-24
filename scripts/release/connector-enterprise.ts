import { createPrivateKey, createPublicKey, generateKeyPairSync, type KeyObject } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { enterpriseConnectorIds, type EnterpriseConnectorId } from "../../shared/connector-packages.ts";
import { validateAdapter } from "../../server/connector-packages/adapter.ts";
import { packagePath, profile, verifyCatalog, verifyPackage } from "../../server/connector-packages/format.ts";
import { stageCatalog } from "./connector-catalog.ts";
import { builtInEnterprise } from "../../server/connector-packages/source.ts";

function json(file: string) {
  return JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
}

function readPackage(root: string, id: EnterpriseConnectorId) {
  const folder = join(root, "connectors", id);
  const { version, changes } = json(join(folder, "package.json"));
  const script = readFileSync(join(folder, "adapter.js"), "utf8").replaceAll("\r\n", "\n").trim();
  validateAdapter(script);
  return { files: {
    "manifest.json": { id, version, source: "enterprise", minHost: "0.3.0", platform: "win32-x64", api: 1,
      entry: "connector.json", ...profile(id) },
    "connector.json": { service: id, transport: "native" },
    "adapter.js": script,
  }, changes };
}

export function verifyEnterprise(output: string, key: KeyObject, keyId: string) {
  const source = { kind: "enterprise" as const, key, keyId, platform: "win32-x64", hostVersion: "0.3.0", base: "" };
  const catalog = verifyCatalog(json(join(output, "connectors.json")), source);
  if (catalog.issuedAt > Date.now() || catalog.expiresAt <= Date.now()) throw new Error("Catalog outside validity period");
  for (const item of catalog.entries) {
    const files = verifyPackage(readFileSync(join(output, packagePath(item))), item, source);
    validateAdapter(files["adapter.js"]!);
    console.log(item.manifest.id, item.manifest.version, item.bytes, item.sha256);
  }
  console.log("Catalog", catalog.sequence, "expires", new Date(catalog.expiresAt).toISOString());
  return catalog;
}

async function probe(dist: string, base: string, catalog: ReturnType<typeof verifyEnterprise>) {
  const root = new URL(base);
  if (root.protocol !== "https:" || root.username || root.password || root.search || root.hash || !root.pathname.endsWith("/"))
    throw new Error("Expected a trusted enterprise HTTPS directory");
  for (const path of ["connectors.json", ...catalog.entries.map(packagePath)]) {
    const expected = readFileSync(join(dist, path));
    const response = await fetch(new URL(path, root), {
      redirect: "error", credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(30000),
    });
    if (response.status !== 200 || !response.body) throw new Error("Download failed: " + path);
    let offset = 0;
    for await (const part of response.body) {
      if (!expected.subarray(offset, offset + part.length).equals(part)) throw new Error("Remote mismatch: " + path);
      offset += part.length;
    }
    if (offset !== expected.length) throw new Error("Short download: " + path);
    console.log("Matched", path);
  }
}

async function run() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    key: { type: "string" }, output: { type: "string" }, base: { type: "string" }, revoke: { type: "string", multiple: true },
    root: { type: "string" }, "key-id": { type: "string" },
  } });
  const [action] = positionals;
  if (positionals.length !== 1 || !["init", "trial", "build", "renew", "verify", "probe", "configure"].includes(action))
    throw new Error("Expected init, trial, build, renew, verify, probe or configure");
  const root = resolve(values.root ?? ".");
  const output = resolve(values.output ?? join(root, action === "trial" ? "trial" : "release"));
  const dist = join(output, "dist");
  const config = join(output, "enterprise.json");
  const path = values.key && resolve(values.key);
  const requested = values["key-id"];
  const saved = existsSync(config) ? json(config) : undefined;
  if (requested !== undefined && (action !== "build" || saved)) throw Error("Use a new output for a new identity");
  const keyId = action === "trial" ? "enterprise-trial-v1" : saved?.keyId ?? requested ?? "enterprise-v1";
  const production = keyId === builtInEnterprise.keyId;
  const productionKey = createPublicKey(builtInEnterprise.publicKey);
  if (saved && production !== createPublicKey(saved.publicKey).equals(productionKey))
    throw Error("Production public key mismatch");
  if (production && (action === "configure" || action === "probe" || saved?.mode))
    throw Error("Use the enterprise OpenX publisher for online production catalogs");
  if (action === "verify" || action === "probe") {
    const spec = json(config);
    const catalog = verifyEnterprise(dist, createPublicKey(spec.publicKey), spec.keyId);
    if (action === "probe") await probe(dist, spec.base, catalog);
    return;
  }
  const trial = action === "trial";
  if (!trial && !production && keyId !== "enterprise-v1") throw Error("Invalid signing identity");
  if (action === "configure") {
    const spec = json(config);
    verifyEnterprise(dist, createPublicKey(spec.publicKey), spec.keyId);
    const url = values.base ? new URL(values.base) : undefined;
    if (url && (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || !url.pathname.endsWith("/")))
      throw new Error("Use an enterprise HTTPS directory ending in /");
    writeFileSync(config, JSON.stringify({ ...spec, base: url?.href ?? "./dist/" }, null, 2));
    return;
  }
  const passphrase = process.env.AIBOT_SIGNING_PASSPHRASE;
  if (!trial && (!path || !passphrase || passphrase.length < 16 ||
    [root, output].some(folder => !relative(folder, path).startsWith(".." + sep) && !isAbsolute(relative(folder, path)))))
    throw new Error("Use --key outside the kit and output with AIBOT_SIGNING_PASSPHRASE (16+ characters)");
  if (action === "init") {
    mkdirSync(dirname(path!), { recursive: true });
    const key = generateKeyPairSync("ed25519").privateKey;
    writeFileSync(path!, key.export({ format: "pem", type: "pkcs8", cipher: "aes-256-cbc", passphrase: passphrase! }),
      { flag: "wx", mode: 0o600 });
    return;
  }
  const key = trial ? generateKeyPairSync("ed25519").privateKey : createPrivateKey({ key: readFileSync(path!), passphrase });
  const publicKey = createPublicKey(key);
  if (production !== publicKey.equals(productionKey)) throw Error("Production public key mismatch");
  const catalog = join(dist, "connectors.json");
  if (trial && existsSync(output)) throw new Error("Trial requires a new directory");
  if (existsSync(config) && (!publicKey.equals(createPublicKey(json(config).publicKey)) || !existsSync(catalog)))
    throw new Error("Publisher identity or prior catalog missing");
  if (action === "renew" && !existsSync(catalog)) throw new Error("No prior catalog to renew");
  const packages = action === "renew" ? [] : enterpriseConnectorIds.map(id => readPackage(root, id));
  stageCatalog({ output: dist, key, keyId, source: "enterprise", packages, revoke: values.revoke,
    minimumSequence: production ? builtInEnterprise.minimumSequence : undefined });
  verifyEnterprise(dist, publicKey, keyId);
  if (!existsSync(config)) writeFileSync(config, JSON.stringify({
    keyId, publicKey: publicKey.export({ format: "pem", type: "spki" }), base: "./dist/",
  }, null, 2), { flag: "wx" });
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await run();
