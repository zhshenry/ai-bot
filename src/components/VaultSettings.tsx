import { useConfirmation } from "./useConfirmation";

import { useEffect, useState } from "react";
import { ChevronDown, ContactRound, KeyRound, LockKeyhole, ShieldCheck, Trash2 } from "lucide-react";
import type { ContactSummary, VaultContact } from "../../shared/vault-contact";

import { LOGIN_NAME_MAX, loginHeldBackFor, normalizeLoginHost, type LoginBots, type LoginSummary } from "../../shared/logins";
import type { LinkedSecret, VaultSecret } from "../../shared/vault";
import { t } from "@/lib/i18n";
import { addLogin, changeLogin, deleteLogin } from "@/lib/logins";
import { relativeTime } from "@/lib/memory";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { deleteContact, deleteSecret, listVault, readContact } from "@/lib/vault";
import { VaultContactDialog } from "./VaultContactDialog";
import { Segmented } from "./bot-panel/rows";
import { LoginBotPicker, LoginForm } from "./LoginForm";
import { Card, LearnMore, SETTINGS_INPUT, SettingsEmptyRow, SettingsGroup, SettingsRows } from "./SettingsPrimitives";

import { EnvImportForm, SecretForm } from "./VaultSecretForms";
import { sameFields, useStoreSelector } from "@/state/store-select";
import { useBotsApartFromTurns } from "@/state/apart-from-turns";

// Security: a row never shows a password or a secret, which no route returns. A saved value can only be replaced.

const SOURCE_KEYS = {
  card: "settings.logins.source.card",
  settings: "settings.logins.source.settings",
  "1password": "settings.logins.source.1password",
  linked: "settings.logins.source.1password",
} as const;
const sourceKey = (secret: VaultSecret | LinkedSecret) => SOURCE_KEYS[secret.source];

const ROW_BUTTON = "flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[12px] text-ink-secondary hover:bg-control hover:text-ink disabled:opacity-50";

type Filter = "all" | "logins" | "secrets" | "contacts";
type Adding = "login" | "secret" | "env" | null;
type Row = { kind: "login"; key: string; login: LoginSummary } | { kind: "secret"; key: string; secret: VaultSecret | LinkedSecret }
  | { kind: "contact"; key: string; contact: ContactSummary };

const ADD_CHOICES = [["login", "settings.vault.addLogin"], ["contact", "contact.add"], ["secret", "settings.vault.addSecret"], ["env", "settings.vault.importEnv"]] as const;

function rowsOf(logins: LoginSummary[], secrets: Array<VaultSecret | LinkedSecret>, contacts: ContactSummary[], filter: Filter, query: string): Row[] {
  const q = query.trim().toLowerCase();
  const rows: Row[] = [
    ...(filter === "all" || filter === "logins" ? logins.map((login): Row => ({ kind: "login", key: [login.name, login.site, login.username, ...login.hosts].filter(Boolean).join(" "), login })) : []),
    ...(filter === "all" || filter === "secrets" ? secrets.map((secret): Row => ({ kind: "secret", key: secret.name, secret })) : []),
    ...(filter === "all" || filter === "contacts" ? contacts.map((contact): Row => ({ kind: "contact", key: [contact.name, contact.label, contact.phoneEnd, contact.emailDomain].join(" "), contact })) : []),
  ];
  return rows.filter((row) => !q || row.key.toLowerCase().includes(q)).sort((a, b) => a.key.localeCompare(b.key));
}

export function VaultSettings() {
  const confirmation = useConfirmation("vault");
  const state = useStoreSelector((s) => ({ config: s.config }), sameFields), allBots = useBotsApartFromTurns();
  const ownerOrAdmin = useOwnerOrAdmin();
  const member = ownerOrAdmin === false && Boolean(state.config?.team);
  const bots = allBots.map((bot) => ({ id: bot.id, name: bot.name }));
  const [logins, setLogins] = useState<LoginSummary[] | null>(null);
  const [secrets, setSecrets] = useState<Array<VaultSecret | LinkedSecret>>([]);
  const [contacts, setContacts] = useState<ContactSummary[]>([]);
  const [contactDialog, setContactDialog] = useState<VaultContact | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [menu, setMenu] = useState(false);
  const [more, setMore] = useState(false);
  const [adding, setAdding] = useState<Adding>(null);
  const [site, setSite] = useState("");
  const [addBots, setAddBots] = useState<LoginBots>("all");
  const [addExact, setAddExact] = useState(true);
  const [editing, setEditing] = useState<string | null>(null);
  const [editBots, setEditBots] = useState<LoginBots>("all");
  const [editExact, setEditExact] = useState(false);
  const [editSite, setEditSite] = useState("");
  const [removeTotp, setRemoveTotp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [keysOff, setKeysOff] = useState<string[]>([]);

  const load = async () => {
    try {
      const answer = await listVault();
      setContacts(member ? [] : answer.contacts ?? []);
      setLogins((answer.logins ?? []).filter(login => login.source !== "1password"));
      setSecrets((answer.secrets ?? []).filter(secret => secret.source !== "linked"));
      setError(null);
    }
    catch (cause) { setError(cause instanceof Error && cause.message ? cause.message : t("settings.vault.loadError")); }
  };
  useEffect(() => { if (ownerOrAdmin || member) void load(); }, [ownerOrAdmin, member]);

  if (ownerOrAdmin === false && !member) {
    return (<>{confirmation.dialog}{<Card title={t("settings.vault.title")} subtitle={t("settings.vault.adminOnly")} />}</>);
  }

  const botNames = (value: LoginBots) => {
    if (value === "all") return t("settings.logins.allBots");
    const names = value.flatMap((id) => bots.find((bot) => bot.id === id)?.name ?? []);
    return names.length ? names.join(", ") : t("settings.logins.noBots");
  };
  const used = (at: number | undefined) => at ? t("settings.logins.used", { when: relativeTime(at) }) : t("settings.logins.neverUsed");
  const startEdit = (id: string, login?: LoginSummary) => {
    setAdding(null);
    setRemoveTotp(false);
    if (login) { setEditBots(login.bots); setEditExact(login.exactHost); setEditSite(login.hosts[0] ?? login.site); }
    setEditing(id);
  };
  const startAdding = (kind: Adding | "contact") => {
    setMenu(false);
    if (kind === "contact") { setContactDialog("new"); return; }
    setEditing(null);
    if (kind === "login") { setSite(""); setAddBots("all"); setAddExact(true); }
    setAdding(kind);
  };
  const editContact = async (id: string) => {
    setBusy(true);
    try { setContactDialog(await readContact(id)); }
    catch { setError(t("contact.loadFailed")); }
    finally { setBusy(false); }
  };
  const remove = async (id: string, kind: Row["kind"], name: string) => {
    if (!(await confirmation.confirm(t(kind === "contact" ? "contact.confirmDelete" : "settings.vault.confirmDelete", { name })))) return;
    setBusy(true);
    setKeysOff([]);
    try {
      if (kind === "login") await deleteLogin(id);
      else if (kind === "contact") await deleteContact(id);
      else setKeysOff(await deleteSecret(id));
      await load();
    }
    catch (cause) { setError(cause instanceof Error && cause.message ? cause.message : t("settings.logins.deleteError")); }
    finally { setBusy(false); }
  };
  const rowButtons = (id: string, kind: Row["kind"], name: string, onChange: () => void) => (
    <div className="flex shrink-0 gap-1">
      {!member && <button type="button" className={ROW_BUTTON} disabled={busy} onClick={onChange}
        aria-label={kind === "login" ? t("settings.logins.changeFor", { site: name }) : t(kind === "contact" ? "contact.changeFor" : "settings.vault.secret.changeFor", { name })}>{t("settings.logins.change")}</button>}
      <button type="button" className={ROW_BUTTON} disabled={busy} onClick={() => void remove(id, kind, name)}
        aria-label={kind === "login" ? t("settings.logins.deleteFor", { site: name }) : t(kind === "contact" ? "contact.deleteFor" : "settings.vault.secret.deleteFor", { name })}>
        <Trash2 size={13} />{t("settings.logins.delete")}
      </button>
    </div>
  );
  const rows = rowsOf(logins ?? [], secrets, contacts, filter, query);
  const empty = logins !== null && !logins.length && !secrets.length && !contacts.length;
  const contactRow = (contact: ContactSummary) => {
    const title = contact.name || contact.label || t("contact.filter");
    return <li key={contact.id} data-contact-row="" className="flex min-w-0 items-start gap-2 py-2">
      <ContactRound size={14} className="mt-[3px] shrink-0 text-ink-tertiary" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium">{title}</div>
        <div className="truncate text-[12px] text-ink-secondary">{[contact.name && contact.label, contact.phoneEnd && "•••• " + contact.phoneEnd, contact.emailDomain && "•••@" + contact.emailDomain].filter(Boolean).join(" · ")}</div>
        <div className="text-[12px] text-ink-tertiary">{t("contact.askEach")}</div>
      </div>
      {rowButtons(contact.id, "contact", title, () => void editContact(contact.id))}
    </li>;
  };

  const loginRow = (login: LoginSummary, title = login.name || login.hosts[0] || login.site) => (
    <li key={login.id} className="flex flex-col gap-2 py-2.5" data-login-row={login.site}>
      <div className="flex min-w-0 items-start gap-2">
        <LockKeyhole size={14} aria-hidden="true" className="mt-[3px] shrink-0 text-ink-tertiary" />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <span dir="auto" className="truncate text-[13px] font-medium text-ink" title={title}>{title}</span>
            {login.hasTotp && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-ink/[0.07] px-1.5 text-[11px] text-ink-secondary">
                <ShieldCheck size={11} aria-hidden="true" />{t("settings.logins.twoFactor")}
              </span>
            )}
          </div>
          <div dir="auto" className="truncate text-[12px] text-ink-secondary">{login.username || t("settings.logins.noUsername")}</div>
          <div dir="ltr" className="break-words text-[12px] text-ink-tertiary" data-login-hosts>{signInHostsLine(login)}</div>
          <div className="mt-0.5 text-[12px] leading-snug text-ink-tertiary">
            {[t(SOURCE_KEYS[login.source]), botNames(login.bots), used(login.lastUsedAt)].join(" · ")}
          </div>
          {loginHeldBackFor(login, allBots).length > 0 && (
            <div className="mt-0.5 text-[12px] leading-snug text-warning" data-login-held-back>
              {t("settings.logins.sharedBrowser", { bots: botNames(loginHeldBackFor(login, allBots)) })}
            </div>
          )}
        </div>
        {login.source !== "1password" && rowButtons(login.id, "login", title, () => startEdit(login.id, login))}
      </div>
      {editing === login.id && !login.onePassword && (
        <div className="ms-6 rounded-lg bg-inset/60 p-3">
          <LoginForm site={{ value: editSite, nameLimit: LOGIN_NAME_MAX, host: normalizeLoginHost(editSite), onChange: setEditSite }} initialName={login.name} initialReadOnly={login.readOnly} username={false} replacing submitLabel={t("settings.logins.saveChange")} autoFocus
            onCancel={() => setEditing(null)}
            onSubmit={async (fields) => {
              const host = normalizeLoginHost(editSite);
              await changeLogin(login.id, { ...(host && login.hosts.includes(host) ? {} : { site: editSite }), name: fields.name, readOnly: fields.readOnly, password: fields.password, totp: fields.totp, removeTotp, bots: editBots, ...(editExact === login.exactHost ? {} : { exactHost: editExact }) });
              setEditing(null);
              await load();
            }}>
            {login.hasTotp && (
              <label className="flex items-center gap-2 text-[13px] text-ink">
                <input type="checkbox" checked={removeTotp} onChange={(event) => setRemoveTotp(event.target.checked)} />
                {t("settings.logins.removeTotp")}
              </label>
            )}
            <ExactHostChoice checked={editExact} onChange={setEditExact}
              label={t("settings.logins.exactHostFor", { hosts: login.hosts.join(", "), site: login.site })} />
            <LoginBotPicker value={editBots} onChange={setEditBots} bots={bots} />
          </LoginForm>
        </div>
      )}
    </li>
  );

  const secretRow = (secret: VaultSecret | LinkedSecret) => (
    <li key={secret.id} className="flex flex-col gap-2 py-2.5" data-secret-row={secret.name}>
      <div className="flex min-w-0 items-start gap-2">
        <KeyRound size={14} aria-hidden="true" className="mt-[3px] shrink-0 text-ink-tertiary" />
        <div className="min-w-0 flex-1">
          <div dir="auto" className="truncate text-[13px] font-medium text-ink" title={secret.name}>{secret.name}</div>
          <div className="mt-0.5 text-[12px] leading-snug text-ink-tertiary">
            {[t(sourceKey(secret)), botNames(secret.bots), used(secret.lastUsedAt)].join(" · ")}
          </div>
        </div>
        {secret.source !== "linked" && rowButtons(secret.id, "secret", secret.name, () => startEdit(secret.id))}
      </div>
      {editing === secret.id && secret.source !== "linked" && (
        <div className="ms-6 rounded-lg bg-inset/60 p-3">
          <SecretForm secret={secret} bots={bots} onCancel={() => setEditing(null)} onSaved={async () => { setEditing(null); await load(); }} />
        </div>
      )}
    </li>
  );

  return (<>{confirmation.dialog}
    {contactDialog && ownerOrAdmin && <VaultContactDialog contact={contactDialog === "new" ? undefined : contactDialog}
      onClose={() => setContactDialog(null)} onSaved={() => { setContactDialog(null); setFilter("all"); setQuery(""); void load(); }} />}
    <div className="flex min-w-0 flex-col gap-[var(--settings-section-gap,24px)]" aria-busy={logins === null || busy} data-vault>
      <SettingsGroup label={t("settings.vault.saved")} block="saved-list"
        description={member ? t("settings.vault.memberSubtitle") : state.config?.cloudHome === true ? <span data-logins-cloud-own>{t("settings.logins.cloudOwn")}</span> : undefined}
        actions={member ? undefined : <div className="relative">
          <button type="button" className="ui-button gap-1" disabled={logins === null} aria-expanded={menu} onClick={() => setMenu(!menu)}
            onKeyDown={(event) => { if (event.key === "Escape") setMenu(false); }}>
            {t("settings.vault.add")}<ChevronDown size={12} aria-hidden="true" />
          </button>
          {menu && (
            <div className="popover-surface absolute end-0 top-full z-10 mt-1 flex min-w-[11rem] flex-col rounded-[12px] p-1" data-vault-add data-look="popover">
              {ADD_CHOICES.map(([kind, key]) => (
                <button key={kind} type="button" className="h-8 rounded-lg px-2 text-start text-[14px] leading-5 text-ink hover:bg-menu-hover" onClick={() => startAdding(kind)}>{t(key)}</button>
              ))}
            </div>
          )}
        </div>}
        footnote={member ? undefined : <>{t("settings.vault.limitsShort")}{" "}<LearnMore onClick={() => setMore((open) => !open)} />{more && <span className="mt-1 block">{t("settings.logins.limits")}</span>}</>}>
        {!empty && (
          <div className="flex flex-wrap items-center gap-3 px-4">
            {!member && <Segmented label={t("settings.vault.filter")} attr="data-vault-filter" value={filter} onChange={setFilter}
              options={[{ value: "all", label: t("settings.vault.filter.all") }, { value: "logins", label: t("settings.vault.filter.logins") }, { value: "contacts", label: t("contact.filter") }, { value: "secrets", label: t("settings.vault.filter.secrets") }]} />}
            <input data-vault-search type="text" value={query} onChange={(event) => setQuery(event.target.value)} autoComplete="off" spellCheck={false}
              placeholder={t("settings.vault.search")} aria-label={t("settings.vault.search")} className={`${SETTINGS_INPUT} ms-auto h-[var(--settings-control-height,28px)] max-w-[200px]`} />
          </div>
        )}
        <SettingsRows>
          {adding === "login" && (
            <div className="p-4">
              <LoginForm site={{ value: site, nameLimit: LOGIN_NAME_MAX, host: normalizeLoginHost(site), onChange: setSite }} submitLabel={t("settings.logins.save")} autoFocus
                onCancel={() => setAdding(null)}
                onSubmit={async (fields) => {
                  await addLogin(site, fields, addBots, addExact);
                  setAdding(null);
                  await load();
                }}>
                <ExactHostChoice checked={addExact} onChange={setAddExact} label={t("settings.logins.exactHost")} />
                <LoginBotPicker value={addBots} onChange={setAddBots} bots={bots} />
              </LoginForm>
            </div>
          )}
          {adding === "secret" && <div className="p-4"><SecretForm bots={bots} onCancel={() => setAdding(null)} onSaved={async () => { setAdding(null); await load(); }} /></div>}
          {adding === "env" && <div className="p-4"><EnvImportForm bots={bots} onCancel={() => setAdding(null)} onSaved={load} /></div>}
          {logins === null && !error && <SettingsEmptyRow>{t("settings.vault.loading")}</SettingsEmptyRow>}
          {empty && !adding && <SettingsEmptyRow>{t(member ? "settings.vault.memberEmpty" : "settings.vault.emptyShort")}</SettingsEmptyRow>}
          {!empty && logins !== null && rows.length === 0 && <div data-vault-none className="contents"><SettingsEmptyRow>{t("settings.vault.noMatch")}</SettingsEmptyRow></div>}
          {rows.length > 0 && (
            <ul className="divide-y-[0.5px] divide-(--settings-edge) px-4" data-logins-list>
              {rows.map(row => row.kind === "login" ? loginRow(row.login) : row.kind === "contact" ? contactRow(row.contact) : secretRow(row.secret))}
            </ul>
          )}
        </SettingsRows>
        {keysOff.length > 0 && <p role="status" className="px-4 text-[12px] leading-4 text-warning" data-vault-keys-off>{t("settings.vault.secret.keyOff", { servers: keysOff.join(", ") })}</p>}
        {error && <p role="alert" className="px-4 text-[12px] leading-4 text-danger">{error}</p>}
      </SettingsGroup>
    </div>
  </>);
}

/** Where a login signs in beyond its site's own pages, or that it is kept to those hosts. */
function signInHostsLine(login: LoginSummary): string {
  if (login.exactHost) return t("settings.logins.onlyOn", { hosts: login.hosts.join(", ") });
  const elsewhere = login.hosts.filter((host) => host !== login.site);
  const scope = t("settings.logins.siteWide", { site: login.site });
  return elsewhere.length ? scope + " · " + t("settings.logins.signsInOn", { hosts: elsewhere.join(", ") }) : scope;
}

function ExactHostChoice({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label: string }) {
  return (
    <label className="flex items-start gap-2 text-[13px] leading-snug text-ink">
      <input type="checkbox" name="exactHost" className="mt-[2px]" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}

