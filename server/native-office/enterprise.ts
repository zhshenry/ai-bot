import { lstatSync, readFileSync } from "node:fs";
import { basename, dirname, isAbsolute, normalize } from "node:path";
import { gunzipSync } from "node:zlib";
import { z } from "zod";
import { archive, catalog, maxCatalogBytes, maxPackageBytes, sha256 } from "../connector-packages/format.ts";
import { isWelinkSend } from "../../shared/welink-send.ts";
import { welinkMailTool } from "../../shared/welink-mail.ts";
import { activeConnector, connectorAllows, switchConnector } from "../connector-packages/runtime.ts";
import { SPAWNED_PROXIES } from "../proxy-paths.ts";

export type EnterpriseOffice = "welink" | "weclaw";

export function officeAvailable(id: EnterpriseOffice) {
  return connectorAllows(id, id === "welink" ? "read" : "discover");
}

export function officeToolAllowed(id: EnterpriseOffice, name: string, args?: unknown, listing = false) {
  if (!officeAvailable(id)) return false;
  if (id === "weclaw") return name === "WECLAW_AGENT_MODELS" || connectorAllows(id, "session");
  const mail = welinkMailTool(name, args);
  if (mail === "WELINK_MAIL_SEND_MESSAGE" || isWelinkSend(name, args)) return connectorAllows(id, "send");
  if (mail === "WELINK_MAIL_SAVE_ATTACHMENT" || name === "WELINK_WRITE")
    return connectorAllows(id, "write") || listing && connectorAllows(id, "send");
  return true;
}

export const officePackagePrefix = "--office-package=";
const binding = z.strictObject({
  instance: z.uuid(), file: z.string().min(1).max(4096), sha256: z.string().regex(/^[a-f0-9]{64}$/),
  tools: z.array(z.string()).min(1).max(3),
});

export function enterpriseOfficeArgs(id: EnterpriseOffice, server: { command: string; args: string[] }) {
  const current = activeConnector(id);
  if (!officeAvailable(id)) return;
  const args = server.args.filter(arg => !arg.startsWith(officePackagePrefix));
  if (!current) return args;
  if (server.command !== process.execPath || args[0] !== SPAWNED_PROXIES.nativeOffice || args[1] !== id || !current.stateFile || !current.sha256) return;
  const descriptor = { tools: current.tools, instance: current.instance, file: current.stateFile, sha256: current.sha256 };
  return [...args, officePackagePrefix + Buffer.from(JSON.stringify(descriptor)).toString("base64url")];
}

export function loadOfficePackage(id: EnterpriseOffice, args: string[]) {
  const marker = args.find(arg => arg.startsWith(officePackagePrefix));
  if (!marker) return;
  const bound = binding.parse(JSON.parse(Buffer.from(marker.slice(officePackagePrefix.length), "base64url").toString()));
  const { file, tools, instance } = bound;
  if (!isAbsolute(file) || normalize(file) !== file || basename(file) !== id + ".json" || basename(dirname(file)) !== "connector-packages")
    throw new Error("Invalid office package location");
  // The host pins the digest of its verified package. Recheck the live instance even in persistent external MCP processes.
  const check = () => {
    const stat = lstatSync(file);
    if (!stat.isFile() || lstatSync(dirname(file)).isSymbolicLink() || stat.size > 8 * maxCatalogBytes) throw new Error("Invalid office package file");
    const state = JSON.parse(readFileSync(file, "utf8"));
    const installed = state.installed, latest = catalog.parse(JSON.parse(state.latest.body));
    if (state.removed || installed?.enabled !== true || installed.instance !== instance || typeof installed.bytes !== "string" ||
        !Array.isArray(state.approved) || !tools.every(tool => state.approved.includes(tool)) ||
        latest.source !== "enterprise" || latest.revoked.includes(bound.sha256)) throw new Error("Office package no longer active");
    const bytes = Buffer.from(installed.bytes, "base64");
    if (bytes.length > maxPackageBytes || sha256(bytes) !== bound.sha256) throw new Error("Office package changed");
    return bytes;
  };
  const files = archive.parse(JSON.parse(gunzipSync(check(), { maxOutputLength: maxPackageBytes }).toString()));
  const manifest = files["manifest.json"];
  if (manifest.id !== id || manifest.source !== "enterprise" || !tools.every(tool => manifest.tools.some(allowed => allowed === tool)))
    throw new Error("Invalid office package");
  switchConnector(id, { config: files["connector.json"], tools, instance, adapter: files["adapter.js"], version: manifest.version });
  return check;
}
