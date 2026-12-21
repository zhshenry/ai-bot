import { execFileSync } from "node:child_process";
import { createPrivateKey, createPublicKey, generateKeyPairSync } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

function directory() {
  if (process.platform !== "win32" || !process.env.LOCALAPPDATA) throw new Error("Windows profile required");
  return join(process.env.LOCALAPPDATA, "AI Bot Connector Publisher");
}

function dpapi(action: "Protect" | "Unprotect", input: Buffer) {
  const ps = join(process.env.SystemRoot!, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const script = `$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$inBytes=[Convert]::FromBase64String([Console]::In.ReadToEnd())
$result=[Security.Cryptography.ProtectedData]::${action}($inBytes,$null,'CurrentUser')
[Console]::Out.Write([Convert]::ToBase64String($result))`;
  const result = execFileSync(ps, ["-NoProfile", "-NonInteractive", "-Command", script], {
    input: input.toString("base64"), windowsHide: true, timeout: 30000,
  });
  return Buffer.from(result.toString(), "base64");
}

export function publisherKey() {
  const der = dpapi("Unprotect", readFileSync(join(directory(), "public-v1.dpapi")));
  try {
    return createPrivateKey({ key: der, format: "der", type: "pkcs8" });
  } finally { der.fill(0); }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  if (process.argv[2] === "--init") {
    const dir = directory();
    mkdirSync(dir, { recursive: true });
    const der = generateKeyPairSync("ed25519").privateKey.export({ format: "der", type: "pkcs8" });
    try {
      writeFileSync(join(dir, "public-v1.dpapi"), dpapi("Protect", der), { flag: "wx" });
    } finally { der.fill(0); }
  }
  console.log(createPublicKey(publisherKey()).export({ format: "pem", type: "spki" }));
}
