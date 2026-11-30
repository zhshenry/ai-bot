// The servers `ai-bot login` signed in to, like kubectl's contexts: servers.json names each server and which one is

// ever printed. Paths come from the environment the command runs with, never from the process's own home.
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { CLI_CONFIG_DIRECTORY_NAMES } from "../../shared/storage-identity.mjs";

import { writeFileAtomic } from "../atomic.ts";
import { workspaceCredentials } from "../credential-store.ts";
import type { CredentialScope } from "../credential-scope.ts";
import { HeadlessError, EXIT } from "./args.ts";
import { inBotShell } from "./bot-shell.ts";

export interface SavedServer {
  url: string;
  environmentId: string;
  label: string;
  sessionId: string;
  scopes: string[];
  expiresAt: number;
  store: "keychain" | "file";
}

interface SavedFile {
  current?: string;
  servers: Record<string, SavedServer>;
}

export interface SavedServersOptions {
  env: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
}

const NAME = /^[\w.-]{1,80}$/;

export function cliConfigDir(env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): string | null {
  if (env.XDG_CONFIG_HOME?.trim()) return join(env.XDG_CONFIG_HOME.trim(), CLI_CONFIG_DIRECTORY_NAMES[0]);
  if (platform === "win32" && env.APPDATA?.trim()) return join(env.APPDATA.trim(), CLI_CONFIG_DIRECTORY_NAMES[0]);
  const home = env.HOME?.trim() || env.USERPROFILE?.trim();
  return home ? join(home, ".config", CLI_CONFIG_DIRECTORY_NAMES[0]) : null;
}

/** `security -i` reads its command from stdin, so the session never appears in a process list. */

export class SavedServers {
  readonly dir: string | null;
  private readonly platform: NodeJS.Platform;

  constructor(options: SavedServersOptions) {
    this.platform = options.platform ?? process.platform;
    this.dir = cliConfigDir(options.env, this.platform);
    if (this.dir && !existsSync(this.dir)) {
      const previous = join(dirname(this.dir), CLI_CONFIG_DIRECTORY_NAMES[1]);
      if (existsSync(previous)) renameSync(previous, this.dir);
    }
  }

  private get file(): string | null {
    return this.dir ? join(this.dir, "servers.json") : null;
  }

  private read(): SavedFile {
    const file = this.file;
    if (!file || !existsSync(file)) return { servers: {} };
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8")) as SavedFile;
      return { ...(typeof parsed.current === "string" ? { current: parsed.current } : {}), servers: parsed.servers && typeof parsed.servers === "object" ? parsed.servers : {} };
    } catch {
      throw new HeadlessError(`${file} could not be read`, EXIT.failed, "fix or remove it, then run ai-bot login again");
    }
  }

  private write(saved: SavedFile): void {
    const file = this.file;
    if (!file || !this.dir) throw new HeadlessError("no home folder to keep the sign-in in", EXIT.failed, "set HOME");
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const temporary = `${file}.${process.pid}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(saved, null, 2)}\n`, { mode: 0o600 });
    if (this.platform !== "win32") chmodSync(temporary, 0o600);
    renameSync(temporary, file);
  }

  list(): { current: string | null; servers: Array<SavedServer & { name: string }> } {
    const saved = this.read();
    return { current: saved.current ?? null, servers: Object.entries(saved.servers).map(([name, server]) => ({ name, ...server })) };
  }

  get(name: string): SavedServer | null {
    return this.read().servers[name] ?? null;
  }

  current(): (SavedServer & { name: string }) | null {
    const saved = this.read();
    const server = saved.current ? saved.servers[saved.current] : undefined;
    return server && saved.current ? { name: saved.current, ...server } : null;
  }

  /** The saved server at exactly this origin, so a session goes only where it was made. */
  at(origin: string): (SavedServer & { name: string }) | null {
    return this.list().servers.find((server) => server.url === origin) ?? null;
  }

  use(name: string): void {
    const saved = this.read();
    if (!saved.servers[name]) throw new HeadlessError(`no saved server named "${name}"`, EXIT.notFound, "ai-bot servers lists them");
    this.write({ ...saved, current: name });
  }

  /** Keeps the session and makes this server current; says where the session went. */
  save(name: string, server: Omit<SavedServer, "store">, token: string): SavedServer["store"] {
    if (!NAME.test(name)) throw new HeadlessError(`"${name}" is not a usable name: letters, digits, dots and dashes`, EXIT.usage);
    const saved = this.read();
    const store = this.putToken(name, server, token);
    this.write({ current: name, servers: { ...saved.servers, [name]: { ...server, store } } });
    return store;
  }

  forget(name: string): void {
    const saved = this.read();
    const server = saved.servers[name];
    if (!server) return;
    this.removeToken(name, server.store);
    const { [name]: _gone, ...rest } = saved.servers;
    this.write({ ...(saved.current && saved.current !== name ? { current: saved.current } : {}), servers: rest });
  }

  token(name: string): string | null {
    const server = this.get(name);
    if (!server) return null;
    if (server.store !== "file") return null;
    const file = this.tokenFile(name);
    try {
      const value = readFileSync(file, "utf8").trim();
      if (!value) return null;
      const credentials = workspaceCredentials(join(this.dir!, "credentials"));
      if (value.startsWith("credential:")) return credentials.read(value, this.scope(name, server));
      this.putToken(name, server, value);
      return value;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw new HeadlessError("the saved sign-in could not be opened", EXIT.failed, "restore the CLI credential store or sign in again");
    }
  }

  private tokenFile(name: string): string {
    if (!NAME.test(name)) throw new HeadlessError("invalid saved server name", EXIT.usage);
    return join(this.dir!, "sessions", name);
  }

  private scope(name: string, server: Omit<SavedServer, "store">): CredentialScope {
    return { kind: "cli-session", owner: name, target: JSON.stringify([new URL(server.url).origin, server.environmentId, server.sessionId]), field: "token" };
  }

  private putToken(name: string, server: Omit<SavedServer, "store">, token: string): SavedServer["store"] {

    if (!this.dir) throw new HeadlessError("no home folder to keep the sign-in in", EXIT.failed, "set HOME");
    mkdirSync(join(this.dir, "sessions"), { recursive: true, mode: 0o700 });
    const file = this.tokenFile(name);
    const ref = workspaceCredentials(join(this.dir, "credentials")).save(token, this.scope(name, server));
    writeFileAtomic(file, `${ref}\n`, { mode: 0o600 });
    if (this.platform !== "win32") chmodSync(file, 0o600);
    return "file";
  }

  private removeToken(name: string, store: SavedServer["store"]): void {
    if (store === "file" && this.dir) {
      rmSync(this.tokenFile(name), { force: true });
      workspaceCredentials(join(this.dir, "credentials")).forget("cli-session", name);
    }
  }
}

const classicHeaders = new Map<string, Promise<Record<string, string>>>();

/** For the classic commands (pair, devices): the saved sign-in for exactly this origin, while the server there is still
 * the one it was made for; never in a bot's shell. */
export function savedSessionHeaders(origin: string, env: NodeJS.ProcessEnv = process.env): Promise<Record<string, string>> {
  if (inBotShell(env)) return Promise.resolve({});
  const known = classicHeaders.get(origin);
  if (known) return known;
  const looked = (async (): Promise<Record<string, string>> => {
    const saved = new SavedServers({ env });
    const server = saved.at(origin);
    if (!server) return {};
    const live = await fetch(`${origin}/.well-known/ai-bot/environment`, { signal: AbortSignal.timeout(3_000) })
      .then((response) => response.json() as Promise<{ environmentId?: unknown }>, () => null);
    const token = live?.environmentId === server.environmentId ? saved.token(server.name) : null;
    return token ? { authorization: `Bearer ${token}` } : {};
  })().catch(() => ({}));
  classicHeaders.set(origin, looked);
  return looked;
}
