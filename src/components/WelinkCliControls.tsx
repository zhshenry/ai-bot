import { t } from "@/lib/i18n";
import type { WelinkCliInstallState } from "../../shared/welink-cli-install.mjs";

export function WelinkCliControls({ path, selectedPath, busy, choose, reset, rescan, install, installation }: { path?: string; selectedPath?: string; busy: boolean; choose?: () => void; reset(): void; rescan?: () => void; install?: () => void; installation?: WelinkCliInstallState }) {
  const installing = !!installation && ["checking", "downloading", "verifying"].includes(installation.phase), disabled = busy || installing;
  return <div className="mt-2 min-w-0 space-y-2 text-[12px] leading-5 text-ink-secondary" data-welink-cli>
    <p className="break-all" role="status">{path ? t(selectedPath === path ? "welinkCli.selected" : "welinkCli.automatic", { path }) : t("welinkCli.missing")}</p>
    {selectedPath && selectedPath !== path && <p role="alert">{t(path ? "welinkCli.fallback" : "welinkCli.invalidSaved")}</p>}
    <div className="flex flex-wrap gap-2">
      {!path && install && <button type="button" className="ui-button ui-button-sm" disabled={disabled} onClick={install}>{t(installation?.phase === "error" ? "welinkCli.retryInstall" : "welinkCli.install")}</button>}
      {choose && <button type="button" className="ui-button ui-button-sm" disabled={disabled} onClick={choose}>{t(selectedPath ? "welinkCli.reselect" : "welinkCli.choose")}</button>}
      {selectedPath && <button type="button" className="ui-button ui-button-sm" disabled={disabled} onClick={reset}>{t("welinkCli.reset")}</button>}
      {rescan && <button type="button" className="ui-button ui-button-sm" disabled={disabled} onClick={rescan}>{t("nativeCli.rescan")}</button>}
    </div>
    {installation && installation.phase !== "idle" && <p role={installation.phase === "error" ? "alert" : "status"}>{t(`welinkCli.phase.${installation.phase}`)}</p>}
    {installation?.phase === "error" && installation.message && <details><summary className="cursor-pointer">{t("welinkCli.details")}</summary><p className="mt-1 break-words">{installation.message}</p></details>}
  </div>;
}
