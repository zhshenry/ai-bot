import { t } from "@/lib/i18n";
import { useStoreSelector } from "@/state/store-select";
import { localDesktopPage } from "./onboarding/WelcomeGate";

export type SchedulePlace = { kind: "cloud" | "server" | "local"; next?: null };
export function schedulePlace({ cloudHome, local }: { cloudHome: boolean; local: boolean; [key: string]: unknown }): SchedulePlace {
  return cloudHome ? { kind: "cloud" } : local ? { kind: "local", next: null } : { kind: "server" };
}
export function RoutineScheduleNote() {
  const cloudHome = useStoreSelector((state) => state.config?.cloudHome === true);
  const place = schedulePlace({ cloudHome, local: localDesktopPage() && window.ogb?.remoteClient?.active !== true });
  return <p data-routine-schedule-note={place.kind} className="text-[11px] leading-relaxed text-ink-secondary">{t(place.kind === "cloud" ? "routines.scheduleNote.cloud" : place.kind === "server" ? "routines.scheduleNote.server" : "routines.scheduleNote.local")}</p>;
}
