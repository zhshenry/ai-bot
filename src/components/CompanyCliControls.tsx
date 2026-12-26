import type { ReactNode } from "react";
import type { CliInstallState } from "../../shared/welink-cli-install.mjs";
import { t } from "@/lib/i18n";
import { ConnectionValue, ROW_BUTTON } from "./DesktopConnections";

interface Props {
  name: string;
  path?: string;
  managed?: boolean;
  version?: string;
  busy: boolean;
  state: CliInstallState;
  action(command: "scan" | "updates" | "upgrade" | "install", expected?: string): void;
  children?: ReactNode;
}

type RowProps = Omit<Props, "name">;

export function CompanyCliRows({ path, managed, version, busy, state, action, children }: RowProps) {
  const pending = ["checking", "downloading", "verifying"].includes(state.phase);
  const disabled = busy || pending;
  const checked = state.path === path ? state : undefined;
  const current = checked?.current ?? version;
  const note = pending ? t(state.phase === "downloading" ? "companyCli.downloading" : state.phase === "verifying" ? "welinkCli.phase.verifying" : "common.checking")
    : checked?.phase === "checked" && checked.latest && !checked.update ? t("companyCli.noUpdate")
    : checked?.phase === "done" ? t("companyCli.done") : undefined;
  const copy = checked?.update && !managed ? t("companyCli.copy") : undefined;
  return <>
    <ConnectionValue label={t("desktopDetail.version")} data={{ "data-company-cli": "" }} sub={t("companyCli.source")}
      actions={<>
        {!path && <button type="button" className={ROW_BUTTON} disabled={disabled} onClick={() => action("install")}>{t("welinkCli.install")}</button>}
        {checked?.update && <button type="button" className={ROW_BUTTON} disabled={disabled} onClick={() => action("upgrade", checked.latest)}>{t("companyCli.upgrade", { version: checked.latest! })}</button>}
        {path && <button type="button" className={ROW_BUTTON} disabled={disabled} onClick={() => action("updates")}>{t("companyCli.check")}</button>}
        <button type="button" className={ROW_BUTTON} disabled={disabled} onClick={() => action("scan")}>{t("companyCli.scan")}</button>
        {children}
      </>}>
      {t("companyCli.current", { version: current ?? "—" })}{checked?.latest && <> · {t("companyCli.latest", { version: checked.latest })}</>}
    </ConnectionValue>
    {(note || copy) && <p role="status" className="connection-row-notice">{[note, copy].filter(Boolean).join(" ")}</p>}
    {checked?.phase === "error" && <p role="alert" className="connection-row-notice text-danger">{checked.message}</p>}
  </>;
}

export function CompanyCliControls({ name, path, managed, version, busy, state, action, children }: Props) {
  const pending = ["checking", "downloading", "verifying"].includes(state.phase);
  const disabled = busy || pending;
  const checked = state.path === path ? state : undefined;
  const current = checked?.current ?? version;
  const button = "ui-button ui-button-sm rounded-full";
  return <div data-company-cli className="mt-3 min-w-0 space-y-2 border-t border-hairline pt-3 text-[13px] leading-5 text-ink-secondary">
    <div className="flex flex-wrap items-baseline gap-x-2">
      <strong className="text-ink">{name}</strong>
      <span>{t(path ? managed ? "companyCli.managed" : "companyCli.external" : "companyCli.missing")}</span>
    </div>
    {path && <p className="break-all">{path}</p>}
    <div className="flex flex-wrap gap-x-4">
      {path && <span>{t("companyCli.current", { version: current ?? "—" })}</span>}
      {checked?.latest && <span>{t("companyCli.latest", { version: checked.latest })}</span>}
    </div>
    <p>{t("companyCli.source")}</p>
    {checked?.update && !managed && <p>{t("companyCli.copy")}</p>}
    <div className="flex flex-wrap gap-2">
      {!path && <button type="button" className={button} disabled={disabled} onClick={() => action("install")}>{t("welinkCli.install")}</button>}
      {checked?.update && <button type="button" className={button} disabled={disabled} onClick={() => action("upgrade", checked.latest)}>{t("companyCli.upgrade", { version: checked.latest! })}</button>}
      {path && <button type="button" className={button} disabled={disabled} onClick={() => action("updates")}>{t("companyCli.check")}</button>}
      <button type="button" className={button} disabled={disabled} onClick={() => action("scan")}>{t("companyCli.scan")}</button>
      {children}
    </div>
    {pending && <p role="status">{t(state.phase === "downloading" ? "companyCli.downloading" : state.phase === "verifying" ? "welinkCli.phase.verifying" : "common.checking")}</p>}
    {checked?.phase === "checked" && checked.latest && !checked.update && <p role="status">{t("companyCli.noUpdate")}</p>}
    {checked?.phase === "done" && <p role="status">{t("companyCli.done")}</p>}
    {checked?.phase === "error" && <p className="break-words text-danger" role="alert">{checked.message}</p>}
  </div>;
}
