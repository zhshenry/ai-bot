import { useRef, useState } from "react";
import { RotateCw, ShieldCheck } from "lucide-react";
import { canRetryRoutine } from "../../../shared/routine-retry";
import { t } from "@/lib/i18n";
import { api } from "@/state/api";
import { useStoreSelector } from "@/state/store-select";
import { RoutineAuthorization } from "./RoutineAuthorization";

export function RoutineFailureActions({ botId, runId }: { botId: string; runId: string }) {
  const runs = useStoreSelector(state => state.routineRuns);
  const run = runs?.find(item => item.id === runId && item.botId === botId);
  const routine = useStoreSelector(state => run && state.routines?.find(item => item.id === run.routineId));
  const cloud = useStoreSelector(state => state.config?.cloudHome);
  const [review, setReview] = useState(false);
  const [step, setStep] = useState<"idle" | "confirm" | "pending" | "sent" | "error">("idle");
  const submitting = useRef(false);
  if (!run || !routine || cloud || !canRetryRoutine(routine, runs, runId)) return null;

  const retry = async () => {
    if (submitting.current) return;
    submitting.current = true;
    setStep("pending");
    try {
      await api("/api/routines/" + routine.id + "/run?retryOf=" + encodeURIComponent(runId) + "&updatedAt=" + routine.updatedAt, { method: "POST" });
      setStep("sent");
    } catch (error) {
      if (error && typeof error === "object" && "body" in error && (error.body as { reviewRoutine?: string })?.reviewRoutine === routine.id) {
        submitting.current = false;
        setStep("idle");
      } else setStep("error");
    }
  };
  if (routine.authorizationRequest) return null;
  const button = "inline-flex min-h-8 items-center gap-1.5 rounded-full px-2.5 font-medium hover:bg-inset focus-visible:outline-accent";
  return <div className="mt-1 space-y-2 border-t border-ink/10 pt-2 text-[13px]">
    {step === "idle" && <div className="flex flex-wrap items-center gap-1">
      {run.approvalTimeout && <button className={button} type="button" aria-expanded={review} onClick={() => setReview(!review)}>
        <ShieldCheck size={15} aria-hidden="true" />{t("chat.automation.reviewTask")}</button>}
      <button className={button + " text-accent"} type="button" onClick={() => { setReview(false); setStep("confirm"); }}>
        <RotateCw size={14} aria-hidden="true" />{t("chat.automation.retry")}</button>
    </div>}
    {review && <RoutineAuthorization key={routine.updatedAt} routine={routine} shownPrompt="" />}
    {(step === "confirm" || step === "pending") && <>
      <p className="leading-relaxed">{t("chat.automation.retryCheck")}</p>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={button} disabled={step === "pending"} onClick={() => setStep("idle")}>{t("common.cancel")}</button>
        <button type="button" disabled={step === "pending"} className="min-h-8 rounded-full bg-accent px-3 font-medium text-accent-ink disabled:opacity-50"
          onClick={retry}>{t("chat.automation.retry")}</button>
      </div>
    </>}
    {step === "sent" && <p role="status">{t("chat.automation.retrySent")}</p>}
    {step === "error" && <p role="alert" className="text-warning">{t("chat.automation.retryError")}</p>}
  </div>;
}
