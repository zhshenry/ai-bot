import { promises as fs, type Stats } from "node:fs";
import path from "node:path";
import { CLI_CONFIG_DIRECTORY_NAMES, PRIVATE_APP_DIRECTORY_NAMES } from "../shared/storage-identity.mjs";

export const PRIVATE_FILE_REFUSAL = "This file belongs to AI Bot's private credential storage. Use the app's connection and recovery tools instead.";
const canonical = (value: string) => process.platform === "win32" ? path.resolve(value).toLowerCase() : path.resolve(value);
const below = (root: string, value: string) => { const relative = path.relative(root, value); return relative === "" || !path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`); };
const privateDataPath = (relative: string) => /^(?:(?:logins|member-secrets|email)\.json\.enc|logins-key(?:\.bin)?|email-key|webhook-key|webhooks\.json|config\.json|mcp-oauth\.json|folder-access\.json|\.credential-recovery\.enc)(?:$|[.:])/iu.test(relative)
  || /^(?:people-connections|providers|engine-homes|github|file-recovery|native-protected)(?:[\\/]|$)/iu.test(relative);

async function resolved(value: string): Promise<string> {
  try { return await fs.realpath(value); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    const parent = path.dirname(value);
    if (parent === value) throw error;
    return path.join(await resolved(parent), path.basename(value));
  }
}

export class ApplicationPrivateFiles {
  private readonly dataDirs: string[];
  private readonly credentialDirs: string[];
  constructor(home: string, dataDirs: string[] = []) {
    this.dataDirs = [...new Set([...PRIVATE_APP_DIRECTORY_NAMES.map(name => path.join(home, name)), ...dataDirs].map(canonical))];
    this.credentialDirs = CLI_CONFIG_DIRECTORY_NAMES.flatMap(name => [path.join(home, ".config", name), path.join(home, "AppData", "Roaming", name)]);
  }
  private matches(value: string): boolean {
    const named = canonical(value);
    if (this.dataDirs.some(root => below(root, named) && privateDataPath(path.relative(root, named)))) return true;
    if (this.credentialDirs.some(root => below(canonical(root), named) && /^(?:credentials|sessions)(?:[\\/]|$)/iu.test(path.relative(canonical(root), named)))) return true;
    return /(?:[\\/]AI Bot[\\/])credentials\.bin(?:$|\.)/iu.test(named);
  }
  async privatePath(value: string): Promise<boolean> {
    if (this.matches(value)) return true;
    const real = canonical(await resolved(path.resolve(value)));
    if (this.matches(real)) return true;
    for (const root of this.dataDirs) {
      const actual = canonical(await resolved(root));
      if (below(actual, real) && privateDataPath(path.relative(actual, real))) return true;
    }
    for (const root of this.credentialDirs) {
      const actual = canonical(await resolved(root));
      if (below(actual, real) && /^(?:credentials|sessions)(?:[\\/]|$)/iu.test(path.relative(actual, real))) return true;
    }
    return false;
  }
  async assert(value: string): Promise<void> {
    if (await this.privatePath(value)) throw new Error(PRIVATE_FILE_REFUSAL);
  }
  async assertIdentity(stat: Stats): Promise<void> {
    if (!stat.ino) return;
    for (const root of this.dataDirs) {
      let entries: string[];
      try { entries = await fs.readdir(root); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") continue; throw error; }
      for (const name of entries.filter(privateDataPath)) {
        const saved = await fs.stat(path.join(root, name)).catch(() => null);
        if (saved?.isFile() && saved.dev === stat.dev && saved.ino === stat.ino) throw new Error(PRIVATE_FILE_REFUSAL);
      }
    }
  }
}
