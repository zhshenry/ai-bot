import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";

import { writeFileAtomic } from "../../atomic.ts";
import { browserEngineEncryptionKey } from "../../browser-engine.ts";
import { decryptBrowserState, encryptBrowserState } from "../../secret-cipher.ts";
import type { CdpBrowser } from "../cdp/browser.ts";
import { googleCookie, writable, type WritableCookie } from "../cookies/policy.ts";
import { cdpCookie } from "../cookies/sinks.ts";
import { profileDir } from "./profile.ts";

interface ChromeCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  httpOnly: boolean;
  secure: boolean;
  session: boolean;
  sameSite?: string;
  partitionKey?: unknown;
  partitionKeyOpaque?: boolean;
}

const identity = (cookie: ChromeCookie) => JSON.stringify([cookie.domain, cookie.path, cookie.name]);
const timeout = { timeoutMs: 2_000 };

export class SessionCookies {
  readonly #file: string;
  readonly #shared: boolean;
  readonly #browser: CdpBrowser;
  readonly #dataDir: string;
  readonly #key: string;
  #timer?: NodeJS.Timeout;
  #revision = 0;
  #saved = false;

  constructor(browser: CdpBrowser, dataDir: string, key: string, state?: string) {
    this.#browser = browser;
    this.#dataDir = dataDir;
    this.#key = key;
    this.#shared = !!state;
    this.#file = state ?? join(profileDir(dataDir, key), "session-cookies.enc");
  }

  async #read(): Promise<ChromeCookie[]> {
    const result = await this.#browser.connection.root.send<{ cookies: ChromeCookie[] }>("Storage.getCookies", {}, timeout);
    return result.cookies.filter(c => c.partitionKey == null && c.partitionKeyOpaque === undefined);
  }

  #secret(): string {
    if (this.#shared) return browserEngineEncryptionKey(this.#dataDir);
    return `${browserEngineEncryptionKey(this.#dataDir)}:session:${this.#key}`;
  }

  async restore(): Promise<void> {
    if (!existsSync(this.#file)) return;
    const encrypted = readFileSync(this.#file);
    rmSync(this.#file, { force: true });
    const data = JSON.parse(decryptBrowserState(encrypted, this.#secret()));
    const saved: ChromeCookie[] = this.#shared ? data.cookies : data;
    const present = new Set((await this.#read()).map(identity));
    const missing: WritableCookie[] = [];
    for (const cookie of saved) {
      if (!cookie.session || cookie.partitionKey != null || cookie.partitionKeyOpaque !== undefined || present.has(identity(cookie))) continue;
      const value = writable({
        ...cookie, host: cookie.domain, expires: undefined,
        sameSite: cookie.sameSite === "Strict" ? "strict" : cookie.sameSite === "Lax" ? "lax" : cookie.sameSite === "None" ? "no_restriction" : "unspecified",
      });
      if (!("skip" in value)) missing.push(value);
    }
    if (missing.length) await this.#browser.connection.root.send("Storage.setCookies", { cookies: missing.map(cdpCookie) }, timeout);
  }

  invalidate(): void {
    this.cancel();
    if (!this.#saved) return;
    try {
      rmSync(this.#file, { force: true });
      this.#saved = false;
    } catch {
      // A locked backup is retried on the next input or snapshot.
    }
  }

  schedule(): void {
    this.cancel();
    if (this.#shared) return;
    this.#timer = setTimeout(() => void this.save().catch(() => undefined), 5_000);
    this.#timer.unref();
  }

  cancel(): void {
    this.#revision++;
    clearTimeout(this.#timer);
  }

  async save(): Promise<void> {
    this.invalidate();
    const revision = this.#revision;
    const cookies = (await this.#read()).filter(cookie => cookie.session && !googleCookie(cookie.domain, cookie.name));
    if (revision !== this.#revision) return;
    if (!cookies.length) return this.invalidate();
    mkdirSync(dirname(this.#file), { recursive: true, mode: 0o700 });
    writeFileAtomic(this.#file, encryptBrowserState(JSON.stringify(this.#shared ? { cookies, origins: [] } : cookies), this.#secret()), { mode: 0o600 });
    this.#saved = true;
  }
}
