const LEGACY_CLIENT_PREFIXES = [["openmausbot.", "aibot."], ["omb.", "aibot."], ["omb-", "aibot-"]];
const RETIRED_CLIENT_KEYS = new Set(["advanced-mode", "advanced-chat-tools", "advanced-chat-automation", "pinnedCircleOrder.v1", "sidebarToolsLayout", "remote-voice.v1", "announcement.sponsor-day"]);
const LEGACY_FORMAT_PREFIX = "openmaus.";
const STORED_FORMATS = new Set(["package", "backup", "workspace-backup", "catalog", "org-library", "team"]);

export const SECRET_FOLDER_NAMES = [".aibot-secrets", ".openmausbot-secrets"];
export const PRIVATE_APP_DIRECTORY_NAMES = [".aibot", ".ai-bot", ".onobot", ".openmausbot"];
export const WORKSPACE_BACKUP_MAGICS = ["AIB-WORKSPACE-1\n", "OMB-WORKSPACE-1\n"];
export const WORKSPACE_BACKUP_EXTENSIONS = [".aibackup", ".ombbackup"];
export const CREDENTIAL_BACKUP_EXTENSIONS = [".aicreds", ".ombcreds"];
// The lock namespace and machine hash must match older processes sharing the same directory.
export const DATA_DIR_LEASE_FILE = "openmausbot-server.lease";
export const DELEGATED_LEASE_DIRECTORY = ".openmausbot-server-child";
export const MACHINE_ID_CONTEXT = "openmausbot-machine:";
export const INSTALLATION_ID_CONTEXT = "openmausbot-installation:";
export const CLI_CONFIG_DIRECTORY_NAMES = ["aibot", "openmausbot"];
export const EXTERNAL_CONTEXT_PREFIX = "__aibot_external_context__:";
export function isStoredExternalContext(value) {
  return typeof value === "string" && [EXTERNAL_CONTEXT_PREFIX, "__openmaus_external_context__:"].some(prefix => value.startsWith(prefix));
}

export function isStoredSessionCredential(value) {
  return typeof value === "string" && /^(?:aibot|omb)_sess_/.test(value);
}

export function isStoredWorkspaceCredential(value) {
  return typeof value === "string" && /^(?:aibot|omb)_workspace_[A-Za-z0-9_-]{43}$/.test(value);
}

export function storedSessionCookie(cookies, name) {
  return cookies.get(name) ?? cookies.get(name.replace(/^aibot_session_/, "omb_session_"));
}

export function isRetiredCompanionHeader(name) {
  return /^x-(?:ai-bot|aibot|omb|openmausbot)-companion/.test(name.toLowerCase());
}

export function isStoredShareManifest(path) {
  return /^[\w.-]+\.(?:aibot|openmaus)\.json$/.test(path);
}

export function canonicalStoredFormat(value) {
  if (typeof value !== "string" || !value.startsWith(LEGACY_FORMAT_PREFIX)) return value;
  const kind = value.slice(LEGACY_FORMAT_PREFIX.length);
  return STORED_FORMATS.has(kind) ? `aibot.${kind}` : value;
}

export function canonicalClientKey(key) {
  for (const [legacy, current] of LEGACY_CLIENT_PREFIXES) if (key.startsWith(legacy)) return current + key.slice(legacy.length);
  return key;
}

function retiredClientKey(key) {
  return RETIRED_CLIENT_KEYS.has(canonicalClientKey(key).replace(/^aibot[.-]/, ""));
}

export function canonicalClientState(state) {
  const entries = new Map();
  for (const [key, value] of Object.entries(state)) {
    if (retiredClientKey(key)) continue;
    const current = canonicalClientKey(key);
    if (current !== key && Object.hasOwn(state, current)) continue;
    entries.set(current, value);
  }
  return Object.fromEntries(entries);
}

export function migrateClientStorage(storage) {
  const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index)).filter((key) => key !== null);
  for (const key of keys) {
    try {
      if (retiredClientKey(key)) { storage.removeItem(key); continue; }
      const current = canonicalClientKey(key);
      if (current === key) continue;
      const value = storage.getItem(key);
      if (value === null) continue;
      if (storage.getItem(current) === null) {
        storage.setItem(current, value);
        if (storage.getItem(current) !== value) continue;
      }
      storage.removeItem(key);
    } catch {}
  }
}
