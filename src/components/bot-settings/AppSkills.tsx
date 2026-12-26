import { useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import { api } from "@/state/api";
import type { ResolvedManagedSkill } from "../../../shared/app-skills";
import { ConfirmDialog } from "../ConfirmDialog";

const path = "/api/managed-apps";

export function AppSkills({ botId }: { botId: string }) {
  const [skills, list] = useState<ResolvedManagedSkill[]>([]);
  const [edit, change] = useState<{ skill: ResolvedManagedSkill; text: string }>();
  const [restore, revert] = useState<ResolvedManagedSkill>();
  const [busy, pending] = useState(false);
  const [error, fail] = useState(false);
  const [revision, reload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void api<{ skills: ResolvedManagedSkill[] }>(path, { method: "POST", signal: controller.signal,
      body: JSON.stringify({ action: "list-skills", bot: botId }) }).then(result => {
      if (!controller.signal.aborted && Array.isArray(result.skills)) list(result.skills.filter(s => s.tuple.botId === botId));
    }).catch(() => { if (!controller.signal.aborted && revision) fail(true); });
    return () => controller.abort();
  }, [botId, revision]);

  async function update(skill: ResolvedManagedSkill, action: string, extra = {}) {
    if (busy || skill.tuple.botId !== botId) return;
    pending(true);
    fail(false);
    try {
      await api(path, { method: "POST", body: JSON.stringify({ action, tuple: skill.tuple, ...extra }) });
      change(undefined); revert(undefined); reload(n => n + 1);
    } catch { fail(true); }
    finally { pending(false); }
  }

  if (!skills.length) return null;
  return <section className="min-w-0 rounded-xl bg-card p-4 text-sm text-ink" data-app-skills>
    <h3 className="font-medium">{t("managed.skills")}</h3>
    {error && <p role="alert" className="text-xs text-warning">{t("managed.changed")}</p>}
    <div className="divide-y divide-hairline">{skills.map(skill => <div key={skill.key} className="space-y-2 break-words py-3">
      <label className="flex items-start gap-2 font-medium">
        <input type="checkbox" disabled={busy} checked={skill.enabled} className="mt-1"
          onChange={e => void update(skill, "set-skill-enabled", { enabled: e.target.checked })} />
        <span className="min-w-0 flex-1">{skill.displayName}</span>
        <span className="text-xs font-normal text-ink-secondary">{t(skill.isCustomCopy ? "managed.copy" : "managed.official")}</span>
      </label>
      <p className="text-xs text-ink-secondary">{[t(skill.tuple.source === "enterprise" ? "managed.enterprise" : "managed.public"),
        skill.appName, skill.connectorLabel, skill.officialVersion && "v" + skill.officialVersion].filter(Boolean).join(" · ")}</p>
      <p>{skill.description}</p>
      {!skill.available && <p className="text-xs text-warning">
        {t(`managed.${skill.warning?.code ?? "source-disconnected"}`)}
        {[...(skill.warning?.missingCapabilities ?? []), ...(skill.warning?.missingDependencies ?? [])].join(", ")}
      </p>}
      {skill.updateAvailable && <p className="text-xs text-accent-text">{t("managed.updated")}</p>}
      {edit?.skill.key === skill.key ? <div className="space-y-2">
        <textarea className="min-h-32 w-full rounded-lg bg-inset p-2" maxLength={32768}
          aria-label={t("managed.copy")} value={edit.text} onChange={e => change({ skill, text: e.target.value })}/>
        <button className="ui-button ui-button-sm" disabled={busy} onClick={() => change(undefined)}>{t("common.cancel")}</button>
        <button className="ui-button ui-button-sm ms-2" disabled={busy || !edit.text.trim()}
          onClick={() => void update(skill, skill.isCustomCopy ? "update-skill-copy" : "fork-skill", { content: edit.text })}>
          {t("managed.save")}</button>
      </div> : <div className="flex flex-wrap gap-3 text-xs">
        <button className="text-accent-text" disabled={busy || !skill.content}
          onClick={() => change({ skill, text: skill.content })}>{t(skill.isCustomCopy ? "managed.edit" : "managed.fork")}</button>
        {skill.isCustomCopy && skill.officialDigest && <button disabled={busy} onClick={() => revert(skill)}>{t("managed.restore")}</button>}
      </div>}
    </div>)}</div>
    {restore && <ConfirmDialog open tone="neutral" pending={busy} layer="z-[70]" title={t("managed.restore")}
      body={restore.displayName + " · " + t("managed.restoreHint")} confirmLabel={t("managed.restore")}
      onCancel={() => revert(undefined)} onConfirm={() => void update(restore, "switch-skill-official")}/>}
  </section>;
}
