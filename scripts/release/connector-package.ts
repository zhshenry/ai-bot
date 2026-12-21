import { sign, type KeyObject } from "node:crypto";
import { gzipSync } from "node:zlib";
import { archive, catalog, maxPackageBytes, packagePath, sha256, type PackageEntry } from "../../server/connector-packages/format.ts";

function signature(data: Uint8Array, key: KeyObject) {
  if (key.type !== "private" || key.asymmetricKeyType !== "ed25519") throw new Error("Expected connector signing key");
  return sign(null, data, key).toString("base64");
}

export function buildConnector(input: unknown, changes: string, key: KeyObject) {
  const files = archive.parse(input);
  const json = Buffer.from(JSON.stringify(files));
  const bytes = gzipSync(json);
  if (json.length > maxPackageBytes || bytes.length > maxPackageBytes) throw new Error("Connector too large");
  const item: PackageEntry = { manifest: files["manifest.json"], bytes: bytes.length,
    sha256: sha256(bytes), signature: signature(bytes, key), changes };
  return { item, path: packagePath(item), bytes };
}

export function signCatalog(input: unknown, key: KeyObject) {
  const body = JSON.stringify(catalog.parse(input));
  return { body, signature: signature(Buffer.from(body), key) };
}
