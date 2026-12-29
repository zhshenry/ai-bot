import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CdpBrowser } from "../cdp/browser.ts";
import { DriverError, isUnanswered } from "../cdp/errors.ts";
import { IDENTITY_PROBE, type Identity, type IdentityProbe } from "../cdp/identity.ts";
import type { CdpPage } from "../cdp/page.ts";
import type { HostKind } from "./flags.ts";
import { browserIdentity, isChromeIdentity } from "./identity.ts";
import { FIRST_START_MS, launchChrome } from "./launch.ts";
import { browserRoot, versionOf } from "./profile.ts";

export interface CalibratedIdentity extends Identity {
  /** The binary's fingerprint when it was read. */
  fingerprint: string;
  calibratedAt: string;
}


export function chromeFingerprint(path: string): string {
  const real = realpathSync(path);
  const stat = statSync(real);
  return createHash("sha256").update(`${real}\0${stat.size}\0${stat.mtimeMs}`).digest("hex").slice(0, 24);
}

export function identityFile(dataDir: string, executablePath: string): string {
  return join(browserRoot(dataDir), "identity", `${chromeFingerprint(executablePath)}.json`);
}

/** A blank page on an ephemeral loopback port: loopback is a secure context, where navigator.userAgentData exists. */
export async function loopbackPage(): Promise<{ url: string; close: () => void }> {
  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    response.end("<!doctype html><title>calibration</title>");
  });
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/`, close: () => server.close() };
}

export async function openLoopbackPage(tab: CdpPage, timeoutMs: number): Promise<void> {
  let page = await loopbackPage();
  try {
    await openOwnPage(tab, page.url, timeoutMs);
  } catch (error) {
    if (!(error instanceof DriverError) || error.detail?.netError !== "ERR_UNSAFE_PORT") throw error;
    // Windows can assign a dynamic port blocked by Chromium. Keep it bound until we have a different one.
    const replacement = await loopbackPage();
    page.close();
    page = replacement;
    await openOwnPage(tab, page.url, timeoutMs);
  } finally { page.close(); }
}

export async function openOwnPage(tab: CdpPage, url: string, timeoutMs: number): Promise<void> {
  try {
    await tab.navigate(url, { timeoutMs });
  } catch (error) {
    if (!lostFirstNavigation(error)) throw error;
    await tab.navigate(url, { timeoutMs });
  }
}

function lostFirstNavigation(error: unknown): boolean {
  if (!(error instanceof DriverError)) return false;
  return error.detail?.netError === "ERR_ABORTED" || (isUnanswered(error) && error.detail?.method === "Page.navigate");
}

export interface CalibrateOptions {
  shellVersion?: string;
  executablePath: string;
  host: HostKind;
  /** The browser's environment; its HOME is always the account's real one. */
  env?: NodeJS.ProcessEnv;
  /** Where the throwaway profile goes. */
  tmpRoot?: string;
  sandbox?: boolean;
  timeoutMs?: number;
  handshakeTimeoutMs?: number;
}

/** Only the pinned Shell keeps its native HeadlessChrome identity. Full Chrome uses its headed identity. */
export async function calibrateIdentity(options: CalibrateOptions): Promise<CalibratedIdentity> {
  const fingerprint = chromeFingerprint(options.executablePath);
  const userDataDir = mkdtempSync(join(options.tmpRoot ?? tmpdir(), "aibot-calibrate-"));
  const cleanup = () => rm(userDataDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
  const chrome = await launchChrome({
    executablePath: options.executablePath,
    bundledShell: !!options.shellVersion,
    userDataDir,
    mode: "headless",
    host: options.host,
    ...(options.env ? { env: options.env } : {}),
    ...(options.sandbox === undefined ? {} : { sandbox: options.sandbox }),
    handshakeTimeoutMs: options.handshakeTimeoutMs ?? FIRST_START_MS,
  }).catch(async (error: unknown) => {
    await cleanup().catch(() => console.warn("browser: unable to remove temporary calibration directory after launch failure"));
    throw error;
  });
  try {
    const browser = await CdpBrowser.connect(chrome.transport, { identity: null, headless: true, permissions: false });
    const tab = await browser.waitForPage(() => true, options.timeoutMs ?? 15_000);
    await openLoopbackPage(tab, options.timeoutMs ?? 15_000);
    const probe = await tab.evaluate(IDENTITY_PROBE) as IdentityProbe;
    const identity = browserIdentity({ userAgent: probe.userAgent, hints: probe.high }, options.shellVersion);
    if (options.shellVersion && chrome.version.product !== `HeadlessChrome/${options.shellVersion}`) throw new Error("Unexpected bundled Chromium version");
    await browser.close();
    return { ...identity, product: options.shellVersion ? chrome.version.product : chrome.version.product.replace("HeadlessChrome/", "Chrome/"), fingerprint, calibratedAt: new Date().toISOString() };
  } finally {
    await chrome.close(3_000);
    await cleanup();
  }
}

function readCalibration(file: string, fingerprint: string, shellVersion?: string): CalibratedIdentity | null {
  try {
    const stored = JSON.parse(readFileSync(file, "utf8")) as CalibratedIdentity;
    const usable = stored.fingerprint === fingerprint && typeof stored.product === "string"
      && (!shellVersion || stored.product === `HeadlessChrome/${shellVersion}`)
      && versionOf(stored.product) === stored.userAgentMetadata.fullVersion
      && isChromeIdentity({ userAgent: stored.userAgent, userAgentMetadata: stored.userAgentMetadata }, shellVersion);
    return usable ? stored : null;
  } catch {
    return null;
  }
}

/** Calibrates once per binary and version, about a second, and keeps the result in `browser/identity/`. */
export async function loadOrCalibrateIdentity(
  dataDir: string,
  options: CalibrateOptions,
  calibrate: (options: CalibrateOptions) => Promise<CalibratedIdentity> = calibrateIdentity,
): Promise<{ identity: CalibratedIdentity; file: string; calibrated: boolean }> {
  const fingerprint = chromeFingerprint(options.executablePath);
  const file = identityFile(dataDir, options.executablePath);
  const stored = readCalibration(file, fingerprint, options.shellVersion);
  if (stored) return { identity: stored, file, calibrated: false };
  const identity = { ...await calibrate(options), fingerprint };
  mkdirSync(join(browserRoot(dataDir), "identity"), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(identity, null, 2)}\n`, { mode: 0o600 });
  renameSync(temporary, file);
  return { identity, file, calibrated: true };
}
