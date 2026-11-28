import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { claudeUserMcpEnabled, claudeUserSkillsEnabled } from "@/lib/feature-flags";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { api, useStore, type ConfigStatus } from "@/state/store";
import { Switch } from "./SettingsPrimitives";

type Feature = "claudeUserMcp" | "claudeUserSkills";

function ClaudeConfigSwitch({ feature, enabled, prefix }: { feature: Feature; enabled: boolean; prefix: "mcp.claude" | "mcp.claudeSkills" }) {
  const { dispatch } = useStore();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const id = useId();

  const toggle = async () => {
    if (saving) return;
    setSaving(true);
    setFailed(false);
    try {
      const config: ConfigStatus = await api("/api/config", {
        method: "PATCH",
        body: JSON.stringify({ features: { [feature]: !enabled } }),
      });
      dispatch({ type: "configStatus", config });
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div data-claude-config={feature} className="px-4 py-4 sm:px-5">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h4 id={`${id}-title`} className="text-[14px] font-semibold leading-5 text-ink">{t(`${prefix}.title` as LocaleKey)}</h4>
            <button type="button" aria-expanded={open} aria-controls={`${id}-details`} aria-labelledby={`${id}-title ${id}-label`}
              onClick={() => setOpen(!open)}
              className="inline-flex min-h-6 cursor-pointer items-center gap-1 rounded-md px-1 text-[12px] text-accent-text hover:bg-ink/[0.06] focus-visible:outline-2 focus-visible:outline-focus">
              <span id={`${id}-label`}>{t("mcp.details")}</span>
              <ChevronDown size={12} aria-hidden="true" className={open ? "rotate-180" : undefined} />
            </button>
          </div>
          <p className="mt-1 text-[13px] leading-[18px] text-ink-secondary">{t(`${prefix}.summary` as LocaleKey)}</p>
        </div>
        <Switch
          checked={enabled}
          aria-label={t(`${prefix}.aria` as LocaleKey)}
          disabled={saving}
          onClick={() => void toggle()}
          className="shrink-0 aria-[checked=false]:bg-ink/15 disabled:cursor-wait disabled:opacity-50"
        />
      </div>
      <p id={`${id}-details`} hidden={!open} className="mt-3 text-[12px] leading-relaxed text-ink-secondary">{t(`${prefix}.desc` as LocaleKey)}</p>
      {failed && <p role="alert" className="mt-2 text-[12px] text-danger">{t("mcp.claude.error")}</p>}
    </div>
  );
}

/** What Claude bots take from this machine's own Claude Code setup: its MCP servers, and its skills. */
export function ClaudeCodeSwitches() {
  const { state } = useStore();
  const id = useId();
  return (
    <section data-claude-code-config="" aria-labelledby={id} className="mt-6">
      <h3 id={id} className="mb-3 text-[17px] font-semibold leading-6 text-ink">{t("mcp.claude.group")}</h3>
      <div className="divide-y divide-hairline/50 overflow-hidden rounded-xl border border-hairline/50 bg-menu">
        <ClaudeConfigSwitch feature="claudeUserMcp" enabled={claudeUserMcpEnabled(state.config)} prefix="mcp.claude" />
        <ClaudeConfigSwitch feature="claudeUserSkills" enabled={claudeUserSkillsEnabled(state.config)} prefix="mcp.claudeSkills" />
      </div>
    </section>
  );
}
