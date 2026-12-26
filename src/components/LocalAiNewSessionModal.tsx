import { useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Shield, X } from "lucide-react";
import { useModalDialog } from "@/hooks/use-modal-dialog";
import { t } from "@/lib/i18n";
import {
  validateNewLocalAiSession,
  type LocalAiAuthorizedBot,
  type LocalAiNewSessionPayload,
  type LocalAiSessionCapabilities,
} from "../../shared/local-ai-apps";
import { Select } from "./Select";

export function LocalAiNewSessionModal({
  appName,
  bots,
  capabilities,
  onClose,
  onCreate,
}: {
  appName: string;
  bots: readonly LocalAiAuthorizedBot[];
  capabilities: LocalAiSessionCapabilities;
  onClose(): void;
  onCreate(payload: LocalAiNewSessionPayload): Promise<void> | void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useModalDialog(dialogRef, onClose);

  const [botId, setBotId] = useState(() => bots[0]?.id ?? "");
  const [projectPath, setProjectPath] = useState("");
  const [model, setModel] = useState(() => capabilities.models?.[0]?.id ?? "");
  const [effort, setEffort] = useState(() => capabilities.effortLevels?.[0]?.id ?? "");
  const [prompt, setPrompt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const selectedBot = bots.find((candidate) => candidate.id === botId);
  const showModel = Boolean(capabilities.canSelectModel && capabilities.models?.length);
  const showEffort = Boolean(capabilities.canSelectEffort && capabilities.effortLevels?.length);

  const submit = async () => {
    const payload: LocalAiNewSessionPayload = {
      botId,
      projectPath: projectPath.trim(),
      prompt: prompt.trim(),
      ...(showModel && model ? { model } : {}),
      ...(showEffort && effort ? { effort } : {}),
    };
    const issue = validateNewLocalAiSession(payload);
    if (issue === "bot") { setError(t("localAi.newSession.errBot")); return; }
    if (issue === "path") { setError(t("localAi.newSession.errPath")); return; }
    if (issue === "prompt") { setError(t("localAi.newSession.errPrompt")); return; }

    setError(null);
    setSubmitting(true);
    try {
      await onCreate(payload);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        data-look="dialog"
        data-local-ai-new-session-modal=""
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="ui-modal max-h-[90dvh] w-full max-w-[480px] overflow-y-auto rounded-2xl border border-hairline bg-panel p-5 text-[13px] leading-5 text-ink shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id={titleId} className="text-[16px] font-semibold leading-6 text-ink">
              {t("localAi.newSession.title")}
            </h3>
            <p className="mt-1 text-[12px] leading-[18px] text-ink-secondary">
              {t("localAi.newSession.sub", { app: appName })}
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            aria-label={t("common.close")}
            className="shrink-0 rounded-full p-1.5 text-ink-secondary hover:bg-control hover:text-ink"
            onClick={onClose}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 space-y-3.5">
          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <label htmlFor={`${titleId}-bot`} className="text-[12px] font-medium text-ink">
                {t("localAi.newSession.botLabel")}
              </label>
              {selectedBot && (
                <span
                  data-bot-approval-mode={selectedBot.approvalMode}
                  className="inline-flex items-center gap-1 rounded-full bg-ink/[0.06] px-2 py-0.5 text-[11px] font-medium text-ink-secondary"
                >
                  <Shield size={11} aria-hidden="true" />
                  {t("localAi.newSession.approvalBadge", { mode: t(`localAi.newSession.approval.${selectedBot.approvalMode}`) })}
                </span>
              )}
            </div>
            {bots.length > 0 ? (
              <Select
                id={`${titleId}-bot`}
                popup="menu"
                data-new-session-bot=""
                value={botId}
                disabled={submitting}
                onChange={(event) => setBotId(event.currentTarget.value)}
                className="w-full"
              >
                {bots.map((bot) => (
                  <option key={bot.id} value={bot.id}>{bot.name}</option>
                ))}
              </Select>
            ) : (
              <p role="status" className="rounded-xl border border-hairline bg-control/50 px-3 py-2 text-[12px] text-ink-secondary">
                {t("localAi.newSession.noBots")}
              </p>
            )}
          </div>

          <div>
            <label htmlFor={`${titleId}-path`} className="mb-1.5 block text-[12px] font-medium text-ink">
              {t("localAi.newSession.pathLabel")}
            </label>
            <input
              id={`${titleId}-path`}
              type="text"
              data-new-session-path=""
              value={projectPath}
              disabled={submitting}
              placeholder={t("localAi.newSession.pathPlaceholder")}
              onChange={(event) => setProjectPath(event.currentTarget.value)}
              className="h-9 w-full rounded-xl border border-hairline bg-composer px-3 font-mono text-[12px] text-ink placeholder:text-ink-tertiary focus:outline-2 focus:outline-offset-1 focus:outline-accent-border"
            />
          </div>

          {(showModel || showEffort) && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {showModel && (
                <div>
                  <label htmlFor={`${titleId}-model`} className="mb-1.5 block text-[12px] font-medium text-ink">
                    {t("localAi.newSession.modelLabel")}
                  </label>
                  <Select
                    id={`${titleId}-model`}
                    popup="menu"
                    data-new-session-model=""
                    value={model}
                    disabled={submitting}
                    onChange={(event) => setModel(event.currentTarget.value)}
                    className="w-full"
                  >
                    {capabilities.models!.map((option) => (
                      <option key={option.id} value={option.id}>{option.label}</option>
                    ))}
                  </Select>
                </div>
              )}
              {showEffort && (
                <div>
                  <label htmlFor={`${titleId}-effort`} className="mb-1.5 block text-[12px] font-medium text-ink">
                    {t("localAi.newSession.effortLabel")}
                  </label>
                  <Select
                    id={`${titleId}-effort`}
                    popup="menu"
                    data-new-session-effort=""
                    value={effort}
                    disabled={submitting}
                    onChange={(event) => setEffort(event.currentTarget.value)}
                    className="w-full"
                  >
                    {capabilities.effortLevels!.map((option) => (
                      <option key={option.id} value={option.id}>{option.label}</option>
                    ))}
                  </Select>
                </div>
              )}
            </div>
          )}

          <div>
            <label htmlFor={`${titleId}-prompt`} className="mb-1.5 block text-[12px] font-medium text-ink">
              {t("localAi.newSession.promptLabel")}
            </label>
            <textarea
              id={`${titleId}-prompt`}
              rows={3}
              data-new-session-prompt=""
              value={prompt}
              disabled={submitting}
              placeholder={t("localAi.newSession.promptPlaceholder")}
              onChange={(event) => setPrompt(event.currentTarget.value)}
              className="w-full resize-y rounded-xl border border-hairline bg-composer px-3 py-2 text-[13px] leading-5 text-ink placeholder:text-ink-tertiary focus:outline-2 focus:outline-offset-1 focus:outline-accent-border"
            />
          </div>

          {error && <p role="alert" className="text-[12px] text-danger">{error}</p>}
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={submitting}
            className="ui-button ui-button-md rounded-full border border-hairline bg-menu text-ink hover:bg-control"
            onClick={onClose}
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            data-new-session-submit=""
            disabled={submitting || bots.length === 0}
            className="ui-button ui-button-md ui-button-primary rounded-full"
            onClick={() => void submit()}
          >
            {t(submitting ? "localAi.newSession.creating" : "localAi.newSession.submit")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
