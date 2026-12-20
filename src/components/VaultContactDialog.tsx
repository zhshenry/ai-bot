import { useId, useRef, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { contactFields, CONTACT_LIMIT, COUNTRY_CODES, type VaultContact } from "../../shared/vault-contact";
import { activeLocale, t } from "@/lib/i18n";
import { saveContact } from "@/lib/vault";
import { ApiError } from "@/state/api";
import { SettingsDialog } from "./settings/SettingsDialog";
import { SETTINGS_INPUT } from "./SettingsPrimitives";
import { Select } from "./Select";
import "./vault-contact.css";

const LABEL = "flex flex-col min-w-0 gap-1.5 text-[13px] text-ink-secondary";

function Entries({ kind, initial }: { kind: "phones" | "emails"; initial?: string[] }) {
  const phone = kind === "phones";
  const [keys, setKeys] = useState(() => Array.from({ length: initial?.length || 1 }, (_, index) => index));
  const next = useRef(keys.length);
  const box = useRef<HTMLFieldSetElement>(null);
  const title = t(phone ? "contact.phone" : "contact.email");
  return <fieldset ref={box} className="flex min-w-0 flex-col gap-2">
    <legend className="mb-1.5 text-[13px] text-ink-secondary">{title}</legend>
    {keys.map((key, index) => <div key={key} className="flex items-center gap-1">
      <input className={SETTINGS_INPUT} name={kind} aria-label={title + " " + (index + 1)} type={phone ? "tel" : "email"}
        defaultValue={initial?.[key]} maxLength={phone ? 50 : 254} />
      {keys.length > 1 && <button type="button" className="ui-icon-button size-8 shrink-0 rounded-full" aria-label={t("contact.remove", { field: title, number: index + 1 })}
        onClick={() => setKeys(keys.filter(k => k !== key))}><X size={14} /></button>}
    </div>)}
    {keys.length < CONTACT_LIMIT && <button type="button" className="self-start px-1 text-[13px] text-ink-secondary hover:text-ink"
      onClick={() => {
        setKeys([...keys, next.current++]);
        requestAnimationFrame(() => box.current?.querySelectorAll("input")[keys.length]?.focus());
      }}>{t(phone ? "contact.addPhone" : "contact.addEmail")}</button>}
  </fieldset>;
}

export function VaultContactDialog({ contact, onClose, onSaved }: {
  contact?: VaultContact; onClose(): void; onSaved(): void;
}) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const locale = activeLocale();
  const regions = new Intl.DisplayNames([locale], { type: "region" });
  const countries = COUNTRY_CODES.map(code => ({ code, text: regions.of(code) ?? code })).sort((a, b) => a.text.localeCompare(b.text, locale));
  const field = (name: "name" | "address" | "address2" | "city" | "region" | "postalCode" | "label" | "hint", max: number) =>
    <label className={LABEL}>{t(`contact.${name}`)}
      <input name={name} className={SETTINGS_INPUT} defaultValue={contact?.[name]} maxLength={max} />
      {name === "hint" && <span className="text-[12px] text-ink-tertiary">{t("contact.hintHelp")}</span>}
    </label>;
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const entries = (key: string) => data.getAll(key).map(value => String(value).trim()).filter(Boolean);
    const parsed = contactFields.safeParse({ ...Object.fromEntries(data), phones: entries("phones"), emails: entries("emails") });
    if (!parsed.success) { setError(t("contact.invalid")); return; }
    const fields = parsed.data;
    if (!fields.name && !fields.address && !fields.phones.length && !fields.emails.length) { setError(t("contact.empty")); return; }
    setBusy(true);
    try { await saveContact(fields, contact); onSaved(); }
    catch (cause) {
      setError(t(cause instanceof ApiError && cause.status === 409 ? "contact.changed" : "contact.failed"));
      setBusy(false);
    }
  };
  return <SettingsDialog title={t(contact ? "contact.edit" : "contact.new")} onClose={onClose} busy={busy} footer={<>
    <button className="ui-button ui-button-md" type="button" disabled={busy} onClick={onClose}>{t("common.cancel")}</button>
    <button className="ui-button ui-button-md ui-button-primary" disabled={busy} type="submit" form={id}>{t("contact.save")}</button>
  </>}>
    <form id={id} autoComplete="off" onSubmit={submit} data-vault-contact="" className="min-h-0 overflow-y-auto">
      <fieldset disabled={busy} className="flex min-w-0 flex-col gap-5">
        {field("name", 100)}
        {field("address", 240)}
        {field("address2", 240)}
        <div className="contact-pair">{field("city", 100)}{field("region", 100)}</div>
        <div className="contact-pair">
          <label className={LABEL}>{t("contact.country")}
            <Select name="country" defaultValue={contact?.country ?? ""} className="w-full" popup="menu">
              <option value="">{t("contact.choose")}</option>
              {countries.map(({ code, text }) => <option key={code} value={code}>{text}</option>)}
            </Select>
          </label>
          {field("postalCode", 32)}
        </div>
        <Entries kind="phones" initial={contact?.phones} />
        <Entries kind="emails" initial={contact?.emails} />
        <div className="contact-pair">{field("label", 64)}{field("hint", 240)}</div>
      </fieldset>
    </form>
    {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
  </SettingsDialog>;
}
