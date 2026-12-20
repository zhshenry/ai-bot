// No answer ever carries a saved secret: a saved secret is only ever replaced. A Team Cloud member sees and deletes only
// the secrets of their own; an admin, only the team's and their own.
import { VAULT_SECRET_NAME_MAX, type LinkedSecret } from "../../shared/vault.ts";
import { contactFields } from "../../shared/vault-contact.ts";
import { ownerOrAdmin, type RequestAuth } from "../request-auth.ts";
import type { McpKeys } from "../vault/mcp-keys.ts";
import { VAULT_VALUE_BODY_MAX_BYTES, VAULT_VALUE_MAX_BYTES } from "../vault/value-limits.ts";
import { TEAM_READER, type VaultReader, type VaultStore } from "../vault-store.ts";
import { isJson, parseBots, type LoginRouteDeps } from "./logins.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface VaultRouteDeps {
  logins: Pick<LoginRouteDeps, "list" | "botExists">;
  secrets: Pick<VaultStore, "listSecrets" | "saveSecret" | "receiveSecret" | "updateSecret" | "removeSecret"
    | "listContacts" | "contact" | "saveContact" | "removeContact">;
  /** A linked password manager's secrets, listed beside the saved ones and changed only in the manager. */
  linked?: () => LinkedSecret[];
  /** Which MCP servers lose their key when a secret is deleted. */
  keys?: Pick<McpKeys, "usedBy">;
  /** Whose secrets this caller sees; absent: the team's, as an admin's. */
  reader?(auth: RequestAuth): VaultReader;
}

const SECRETS = "/api/vault/secrets";
const CONTACTS = "/api/vault/contacts";
const ID = /^[\w-]{1,128}$/u;

export const VAULT_ERRORS = {
  name: `Give the secret a name of at most ${VAULT_SECRET_NAME_MAX} characters.`,
  value: `Enter the secret. It can be at most ${VAULT_VALUE_MAX_BYTES} bytes.`,
} as const;

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

/** Absent leaves it. */
function parseName(raw: unknown): Parsed<string | undefined> {
  if (raw === undefined) return { ok: true, value: undefined };
  const name = typeof raw === "string" ? [...raw].map((ch) => (ch.charCodeAt(0) < 0x20 || ch === "\u007f" ? " " : ch)).join("").trim() : "";
  return name && name.length <= VAULT_SECRET_NAME_MAX ? { ok: true, value: name } : { ok: false, error: VAULT_ERRORS.name };
}

function parseValue(raw: unknown): Parsed<string | undefined> {
  if (raw === undefined) return { ok: true, value: undefined };
  const value = typeof raw === "string" ? raw.trim() : "";
  return value && Buffer.byteLength(value) <= VAULT_VALUE_MAX_BYTES ? { ok: true, value } : { ok: false, error: VAULT_ERRORS.value };
}

export function createVaultRoutes(deps: VaultRouteDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    if (path !== "/api/vault" && !path.startsWith("/api/vault/")) return PASS;
    res.setHeader("cache-control", "no-store");
    const reader = deps.reader?.(auth) ?? TEAM_READER;
    const readable = (id: string) => deps.secrets.listSecrets(reader).some((secret) => secret.id === id);
    if (path === "/api/vault") {
      if (method !== "GET") return json(res, 405, { error: "method not allowed" });
      if (!reader.team) {
        return json(res, 200, { logins: [], secrets: deps.secrets.listSecrets(reader), onePassword: { connected: false } });
      }
      return json(res, 200, { logins: deps.logins.list(), ...(ownerOrAdmin(auth) ? { contacts: deps.secrets.listContacts() } : {}),
        secrets: [...deps.secrets.listSecrets(reader), ...(deps.linked?.() ?? [])], onePassword: { connected: false } });
    }
    if (path === CONTACTS || path.startsWith(CONTACTS + "/")) {
      if (!reader.team || !ownerOrAdmin(auth)) return json(res, 403, { error: "Only the owner can manage contacts." });
      const id = path === CONTACTS ? undefined : path.slice(CONTACTS.length + 1);
      const existing = id && ID.test(id) ? deps.secrets.contact(id) : undefined;
      if (id !== undefined && !existing) return json(res, 404, { error: "No such contact." });
      if (existing && method === "GET") return json(res, 200, { contact: existing });
      if (existing && method === "DELETE") {
        deps.secrets.removeContact(existing.id);
        return json(res, 200, { ok: true });
      }
      if (method !== (existing ? "PUT" : "POST")) return json(res, 405, { error: "method not allowed" });
      if (!isJson(req)) return json(res, 415, { error: "content-type must be application/json" });
      const body = await readBody(req, 32_768);
      if (existing) {
        if (body?.revision !== deps.secrets.contact(existing.id)?.revision || !body?.revision) return json(res, 409, { error: "Contact changed." });
        delete body.revision;
      }
      const parsed = contactFields.safeParse(body);
      if (!parsed.success) return json(res, 400, { error: "Invalid contact information." });
      const fields = parsed.data;
      if (!fields.name && !fields.address && !fields.phones.length && !fields.emails.length) return json(res, 400, { error: "Enter a name, address, phone or email." });
      return json(res, existing ? 200 : 201, { id: deps.secrets.saveContact(fields, id) });
    }
    if (path !== SECRETS && !path.startsWith(`${SECRETS}/`)) return json(res, 404, { error: "not found" });
    if (!reader.team && method !== "DELETE") return json(res, 403, { error: "Only an admin can add or change a secret in the Vault." });
    // JSON only, so a form posted from another local page cannot add or change one.
    if (method !== "GET" && method !== "DELETE" && !isJson(req)) return json(res, 415, { error: "content-type must be application/json" });
    if (path === SECRETS) {
      if (method !== "POST") return json(res, 405, { error: "method not allowed" });
      const body = await readBody(req, VAULT_VALUE_BODY_MAX_BYTES);
      if (!body || typeof body !== "object" || Array.isArray(body)) return json(res, 400, { error: "send the secret as a JSON object" });
      const name = parseName(body.name);
      if (!name.ok || name.value === undefined) return json(res, 400, { error: VAULT_ERRORS.name });
      const value = parseValue(body.value);
      if (!value.ok || value.value === undefined) return json(res, 400, { error: VAULT_ERRORS.value });
      const bots = parseBots(body.bots ?? "all", deps.logins.botExists);
      if (!bots.ok) return json(res, 400, { error: bots.error });
      const fields = { name: name.value, value: value.value, bots: bots.value ?? "all" };
      if (body.id === undefined) return json(res, 201, { secret: deps.secrets.saveSecret({ ...fields, source: "settings" }) });
      // A secret arriving from this person's computer keeps that computer's id, so an MCP server's `vault:<id>` still names it.
      if (typeof body.id !== "string" || !ID.test(body.id)) return json(res, 400, { error: "send the secret's id" });
      const received = deps.secrets.receiveSecret({ ...fields, id: body.id, source: body.source === "card" ? "card" : "settings", ...(body.refOnly === true ? { refOnly: true } : {}) });
      return received ? json(res, 201, { secret: received }) : json(res, 404, { error: "no such secret" });
    }
    const id = path.slice(`${SECRETS}/`.length);
    if (!ID.test(id) || !readable(id)) return json(res, 404, { error: "no such secret" });
    if (method === "DELETE") {
      if (!deps.secrets.removeSecret(id)) return json(res, 404, { error: "no such secret" });
      const keysOff = deps.keys?.usedBy(id) ?? [];
      return json(res, 200, { ok: true, ...(keysOff.length ? { keysOff } : {}) });
    }
    if (method !== "PATCH") return json(res, 405, { error: "method not allowed" });
    const body = await readBody(req, VAULT_VALUE_BODY_MAX_BYTES);
    if (!body || typeof body !== "object" || Array.isArray(body)) return json(res, 400, { error: "send the change as a JSON object" });
    const name = parseName(body.name);
    if (!name.ok) return json(res, 400, { error: name.error });
    const value = parseValue(body.value);
    if (!value.ok) return json(res, 400, { error: value.error });
    const bots = parseBots(body.bots, deps.logins.botExists);
    if (!bots.ok) return json(res, 400, { error: bots.error });
    const secret = deps.secrets.updateSecret(id, {
      ...(name.value === undefined ? {} : { name: name.value }),
      ...(value.value === undefined ? {} : { value: value.value }),
      ...(bots.value === undefined ? {} : { bots: bots.value }),
    });
    return secret ? json(res, 200, { secret }) : json(res, 404, { error: "no such secret" });
  };
}
