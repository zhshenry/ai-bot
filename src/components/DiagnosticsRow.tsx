import { useContext, useEffect, useState } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { SettingRow, SettingsFoldRow, SettingsLinkRow } from "./SettingsPrimitives";
import { SettingsShellContext } from "./settings/settings-shell";

/**
 * Where this app's logs are, and the recent part of them to share with support. Security: the report never holds
 * credential values (electron/diagnostics.mjs redacts every line); opening the folder only shows main's own logs folder.
 */
export function DiagnosticsRow({ simple = false }: { simple?: boolean }) {
  const asked = useContext(SettingsShellContext)?.anchor === "troubleshooting";
  const [exporting, setExporting] = useState(false);
  const [result, setResult] = useState<{ kind: "success" | "error"; message: string } | null>(null);
  const [folder, setFolder] = useState<string | null>(null);
  const [logError, setLogError] = useState<string | null>(null);
  const [troubleshootingOpen, setTroubleshootingOpen] = useState(asked);
  useEffect(() => { if (asked) setTroubleshootingOpen(true); }, [asked]);

  const exportDiagnostics = async () => {
    if (!window.ogb?.exportDiagnostics || exporting) return;
    setExporting(true);
    setResult(null);
    try {
      const path = await window.ogb.exportDiagnostics();
      if (path) setResult({ kind: "success", message: t("settings.diagnostics.saved", { path }) });
    } catch (e) {
      setResult({ kind: "error", message: e instanceof Error ? e.message : String(e) });
    } finally {
      setExporting(false);
    }
  };

  const openLogs = async () => {
    if (!window.ogb?.openLogsFolder) return;
    setLogError(null);
    try {
      const opened = await window.ogb.openLogsFolder();
      setFolder(opened.folder);
      if (!opened.opened) setLogError(t("settings.diagnostics.openFailed", { folder: opened.folder }));
    } catch (e) {
      setLogError(e instanceof Error ? e.message : String(e));
    }
  };

  // My Cloud's page in the app, or a browser: this computer's logs are not reachable from here.
  const here = Boolean(window.ogb?.exportDiagnostics);
  return <>
    <SettingRow
      title={t("settings.app.diagnostics")}
      subtitle={t(simple ? "settings.simple.diagnostics" : "settings.diagnostics.subtitle")}
      message={result || !here ? <>
        {result && <p role={result.kind === "error" ? "alert" : "status"} className={cn("break-all", result.kind === "error" ? "text-danger" : "text-success")}>
          {result.message}
        </p>}
        {!here && <p data-logs-help className="text-ink-secondary">{t("settings.diagnostics.elsewhere")}</p>}
      </> : undefined}
    >
      {here && (
        <button type="button" onClick={() => void exportDiagnostics()} disabled={exporting} aria-label={t("settings.diagnostics.aria")} className="ui-button">
          {exporting ? t("settings.diagnostics.exporting") : t("settings.diagnostics.export")}
        </button>
      )}
    </SettingRow>
    {here && window.ogb?.openLogsFolder && <div data-settings-block="troubleshooting" className="contents"><SettingsFoldRow id="diagnostics-troubleshooting" title={t("settings.diagnostics.troubleshooting")}
      open={troubleshootingOpen} onToggle={() => setTroubleshootingOpen(value => !value)}>
      <SettingsLinkRow title={t("settings.diagnostics.openLogs")} external onClick={() => void openLogs()} data={{ "data-open-logs": "" }}
        subtitle={logError ? <span role="alert" className="break-all text-danger">{logError}</span>
          : folder ? <span role="status" data-logs-folder className="break-all text-ink-secondary">{t("settings.diagnostics.logsAt", { folder })}</span> : undefined} />
    </SettingsFoldRow></div>}
  </>;
}
