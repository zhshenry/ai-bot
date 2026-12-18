

import { useState } from "react";
import { api, type ConfigStatus } from "@/state/store";
import { builtInBrowserEnabled, showToolCallsEnabled, skillAuthoringEnabled } from "@/lib/feature-flags";
import { offeredLocaleChoices } from "@/locales";
import { activeLocale, activePackComplete, t } from "@/lib/i18n";
import { updateHold, updaterMessage, useUpdaterState } from "@/lib/updater";
import { productName } from "../lib/brand";
import { BrowserProfilesManager } from "./BrowserProfilesManager";
import { MoreText, SettingRow, SettingsGroup, SettingsRows, Switch } from "./SettingsPrimitives";
import { LearnedSkillsSettings } from "./ShareLearnedSkillsSettings";

import { setColorUserBubbles, useColorUserBubbles } from "@/lib/user-bubble-preference";

import { parseSendKey, SEND_KEYS, sendKeyLabel, setSendKey, useSendKey } from "@/lib/send-key";
import { alternateSendLabel, parseFollowUpDefault, setFollowUpDefault, useFollowUpDefault } from "@/lib/follow-up";
import { effectiveLanguage, setLanguageChoice, useLanguageChoice } from "@/lib/language-preference";
import { Select } from "./Select";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";

export function UpdatesRow({ title = t("settings.updates.title") }: { title?: string }) {
  const s = useUpdaterState();
  const updater = window.ogb?.updater;
  const [saving, setSaving] = useState<"automatic" | "prerelease" | null>(null);
  const [error, setError] = useState<"automatic" | "prerelease" | null>(null);
  if (!s || !updater) return null;
  const label =
    s.enabled === false
      ? updaterMessage(s)
      : s.status === "checking"
      ? t("settings.updates.checking")
      : s.status === "downloading"
        ? s.percent == null
          ? t("settings.updates.startingDownload")
          : t("settings.updates.downloading", { percent: Math.round(s.percent) })
        : s.status === "preparing"
          ? t("settings.updates.preparing")
          : s.status === "downloaded"
            ? s.installMode === "handoff"
              ? t("settings.updates.readyInstall", { app: productName(), version: s.version ?? "" })
              : t("settings.updates.ready", { app: productName(), version: s.version ?? "" })
            : s.status === "installing"
              ? updaterMessage(s) ||
                (s.installMode === "handoff"
                  ? t("settings.updates.openingTerminal")
                  : t("settings.updates.restarting"))
              : s.status === "handed-off"
                ? t("settings.updates.handedOff")
                : s.status === "error"
                  ? t("settings.updates.failed", { message: updaterMessage(s) ?? t("settings.updates.unknownError") })
                  : s.autoUpdate === false && s.checked !== true ? t("settings.updates.manual")
                  : s.checked === false ? t("settings.updates.automatic") : t("settings.updates.latest");
  const savePreference = async (preference: "automatic" | "prerelease") => {
    if (saving) return;
    setSaving(preference);
    setError(null);
    try {
      if (preference === "automatic") await updater.setAutomaticUpdates?.(s.autoUpdate !== true);
      else await updater.setPrerelease?.(s.allowPrerelease !== true);
    } catch {
      setError(preference);
    } finally {
      setSaving(null);
    }
  };
  return (
    <>
    <SettingRow title={title} subtitle={updateHold(s) ?? label}>
      <button
        type="button"
        onClick={() => {
          if (s.status === "downloaded") return void updater.install();
          void updater.check();
        }}
        disabled={
          Boolean(saving) || s.changingChannel || Boolean(updateHold(s)) ||
          s.status === "checking" || s.status === "downloading" || s.status === "preparing" ||
          s.status === "installing" || s.retryable === false || s.enabled === false
        }
        className="ui-button"
      >
        {s.retryable === false
          ? t("settings.updates.quitReopen")
          : s.status === "downloaded"
            ? s.installMode === "handoff"
              ? t("settings.updates.install")
              : s.prepared ? t("update.work.restart") : t("settings.updates.restart")
            : s.status === "preparing"
              ? t("settings.updates.preparingShort")
              : s.status === "installing"
                ? s.installMode === "handoff"
                  ? t("settings.updates.opening")
                  : t("settings.updates.restartingShort")
                : t("settings.updates.check")}
      </button>
    </SettingRow>
    {updater.setAutomaticUpdates && <SettingRow title={t("settings.updates.autoUpdate")} subtitle={t("settings.updates.autoUpdateDetail")}
      message={error === "automatic" ? <p role="alert" className="text-danger">{t("settings.updates.preferenceFailed")}</p> : undefined}>
      <Switch checked={s.autoUpdate === true} aria-label={t("settings.updates.autoUpdate")}
        disabled={Boolean(saving) || s.changingChannel || s.status === "installing" || s.autoUpdate === undefined}
        onClick={() => void savePreference("automatic")} />
    </SettingRow>}
    {updater.setPrerelease && <SettingRow title={t("settings.updates.prerelease")} tag="BETA" subtitle={t("settings.updates.prereleaseDetail")}
      message={error === "prerelease" ? <p role="alert" className="text-danger">{t("settings.updates.preferenceFailed")}</p> : undefined}>
      <Switch checked={s.allowPrerelease === true} aria-label={t("settings.updates.prerelease")}
        disabled={Boolean(saving) || s.changingChannel || s.status === "installing" || s.allowPrerelease === undefined}
        onClick={() => void savePreference("prerelease")} />
    </SettingRow>}
    </>
  );
}

export function LanguageRow({ simple = false }: { simple?: boolean }) {
  const state = useStoreSelector((s) => ({ config: s.config }), sameFields);
  const current = effectiveLanguage(useLanguageChoice(), state.config?.language);

  return (
    <SettingRow
      title={t("settings.language.title")}
      subtitle={activePackComplete() ? t("settings.language.subtitleComplete") : simple ? activeLocale() === "en" ? undefined : t("settings.simple.language.partial") : t("settings.language.subtitle")}
    >
      <Select size="sm" variant={simple ? "ghost" : "field"} className={simple ? undefined : "w-full max-w-[240px]"}
        value={current}
        aria-label={t("settings.language.aria")}
        onChange={(event) => setLanguageChoice(event.target.value)}
      >
        <option value="">{t(simple ? "settings.simple.language.system" : "settings.language.system")}</option>
        {offeredLocaleChoices.map(({ code, label }) => (
          <option key={code} value={code}>
            {label}
          </option>
        ))}
      </Select>
    </SettingRow>
  );
}

export function SendKeyRow({ simple = false }: { simple?: boolean }) {
  const sendKey = useSendKey();
  return (
    <SettingRow title={t("settings.sendKey.title")} subtitle={t(simple ? "settings.simple.sendKey" : "settings.sendKey.subtitle", { key: sendKeyLabel("mod-enter") })}>
      <Select size="sm" variant={simple ? "ghost" : "field"} className={simple ? undefined : "w-full max-w-[240px]"}
        value={sendKey}
        aria-label={t("settings.sendKey.title")}
        onChange={(event) => setSendKey(parseSendKey(event.target.value))}
      >
        {SEND_KEYS.map((mode) => (
          <option key={mode} value={mode}>{sendKeyLabel(mode)}</option>
        ))}
      </Select>
    </SettingRow>
  );
}

/** What Enter does with a message sent while a bot works. A setting, not a smart default: both are right, for different people. */
export function FollowUpRow({ simple = false }: { simple?: boolean }) {
  const followUp = useFollowUpDefault();
  const key = alternateSendLabel(useSendKey());
  return (
    <SettingRow title={t("settings.followUp.title")} subtitle={t(simple ? "settings.simple.followUp" : "settings.followUp.subtitle", { key })}>
      <Select size="sm" variant={simple ? "ghost" : "field"} className={simple ? undefined : "w-full max-w-[240px]"}
        value={followUp}
        aria-label={t("settings.followUp.title")}
        onChange={(event) => setFollowUpDefault(parseFollowUpDefault(event.target.value))}
      >
        <option value="steer">{t("settings.followUp.steer")}</option>
        <option value="queue">{t("settings.followUp.queue")}</option>
      </Select>
    </SettingRow>
  );
}

export function ColorUserBubblesRow({ simple = false }: { simple?: boolean }) {
  const enabled = useColorUserBubbles();
  return (
    <SettingRow title={t(simple ? "settings.userBubbles.simpleTitle" : "settings.userBubbles.title")} subtitle={simple ? undefined : t("settings.userBubbles.subtitle")}>
      <Switch
        checked={enabled}
        aria-label={t("settings.userBubbles.aria")}
        onClick={() => setColorUserBubbles(!enabled)}
      />
    </SettingRow>
  );
}

export function ToolCallsRow() {
  const state = useStoreSelector((s) => ({ config: s.config }), sameFields), dispatch = useStoreDispatch();
  const enabled = showToolCallsEnabled(state.config);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const toggle = async () => {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const config: ConfigStatus = await api("/api/config", {
        method: "PATCH",
        body: JSON.stringify({ features: { showToolCalls: !enabled } }),
      });
      dispatch({ type: "configStatus", config });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("settings.toolCalls.error"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingRow
      title={t("settings.toolCalls.title")}
      subtitle={t("settings.toolCalls.short")}
      message={error ? <p role="alert" className="text-danger">{error}</p> : null}
    >
      <Switch
        checked={enabled}
        aria-label={t("settings.toolCalls.aria")}
        disabled={saving}
        onClick={() => void toggle()}
        className="disabled:cursor-wait disabled:opacity-50"
      />
    </SettingRow>
  );
}

export function ExperimentalFeaturesRow() {
  const state = useStoreSelector((s) => ({ config: s.config }), sameFields), dispatch = useStoreDispatch();
  const skillAuthoring = skillAuthoringEnabled(state.config);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const toggle = async (next: boolean) => {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const config: ConfigStatus = await api("/api/config", {
        method: "PATCH",
        body: JSON.stringify({ features: { skillAuthoring: next } }),
      });
      dispatch({ type: "configStatus", config });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("settings.experimental.error"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsGroup label={t("settings.experimental.title")} block="early-features">
      <SettingsRows>
        <SettingRow title={t("settings.experimental.skillAuthoring")} tag={t("settings.early.tag")} subtitle={<MoreText short={t("settings.experimental.skillAuthoringShort")} long={t("settings.experimental.skillAuthoringDetail")} />}
          message={error ? <span role="alert" className="text-danger">{error}</span> : undefined}>
          <Switch
            checked={skillAuthoring}
            aria-label={t("settings.experimental.skillAuthoringAria")}
            disabled={saving}
            onClick={() => void toggle(!skillAuthoring)}
            className="disabled:cursor-wait disabled:opacity-50"
          />
        </SettingRow>
        <LearnedSkillsSettings />
      </SettingsRows>
    </SettingsGroup>
  );
}

export function BrowserProfilesRow() {
  const state = useStoreSelector((s) => ({ config: s.config }), sameFields);
  const profiles = state.config?.browserProfiles ?? [];
  if (!builtInBrowserEnabled(state.config) && profiles.length === 0) return null;
  // The manager draws its own section, with Add as the section's action.
  return <BrowserProfilesManager />;
}
