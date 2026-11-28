import type { TeamTemplate, TemplateCard, TemplateDetails, TemplateRepoPublish } from "../../shared/share-card";
import { t } from "./i18n";
import { api, type Action } from "@/state/store";
import { serverFetch } from "./relay-server";

const post = (body: unknown) => ({ method: "POST", body: JSON.stringify(body) });

export const exportDepartment = (department: string) => api<TemplateCard>("/api/share/export", post({ department }));
export const templateDetails = (id: string) => api<{ card: TemplateCard; details: TemplateDetails }>(`/api/share/${encodeURIComponent(id)}`);
export const publishTemplate = (id: string) => api<TemplateCard>(`/api/share/${encodeURIComponent(id)}/publish`, post({}));
export const deleteTemplate = (id: string) => api<{ ok: true }>(`/api/share/${encodeURIComponent(id)}`, { method: "DELETE" });

/** A Team Cloud's own templates, for its owner and admins. */
export const addToTeamTemplates = (id: string) =>
  api<{ template: TeamTemplate; replaced: boolean }>(`/api/share/${encodeURIComponent(id)}/library`, post({}));

/** Whether a GitHub connection is there to publish to the person's own repository through. */
export const githubConnection = () => api<{ connected: boolean; reason?: "not_connected" | "refused" | "unavailable"; error?: string }>("/api/share/github");
export const publishToRepo = (id: string, target: { repo: string; folder?: string; direct?: boolean }) =>
  api<TemplateRepoPublish>(`/api/share/${encodeURIComponent(id)}/publish-repo`, post(target));

/** "2 bots · 3 skills · 2 routines (paused) · 1 app", leaving out what the template has none of (bots only for a department). */
export function countsLine(card: Pick<TemplateCard, "scope" | "counts">): string {
  const { bots, skills, routines, apps } = card.counts;
  return [
    ...(card.scope === "department" ? [bots === 1 ? t("template.botsOne") : t("template.botsMany", { count: bots })] : []),
    ...(skills ? [skills === 1 ? t("template.skillsOne") : t("template.skillsMany", { count: skills })] : []),
    ...(routines ? [routines === 1 ? t("template.routinesOne") : t("template.routinesMany", { count: routines })] : []),
    ...(apps ? [apps === 1 ? t("template.appsOne") : t("template.appsMany", { count: apps })] : []),
  ].join(" · ");
}

/** Puts the template's folder on this device: a folder the person picks on the desktop app, a .zip download elsewhere.
 * The folder's path when it was written, null when cancelled or downloaded. */
export async function saveTemplateFolder(card: Pick<TemplateCard, "id" | "name">): Promise<string | null> {
  const pick = window.ogb?.remoteClient?.active ? undefined : window.ogb?.pickFolder;
  if (pick) {
    const chosen = await pick();
    if (!chosen) return null;
    return (await api<{ path: string }>(`/api/share/${encodeURIComponent(card.id)}/save`, post({ path: chosen }))).path;
  }
  const response = await serverFetch(`/api/share/${encodeURIComponent(card.id)}/download`);
  if (!response.ok) throw new Error(t("template.failed"));
  const url = URL.createObjectURL(new Blob([await response.blob()], { type: "application/zip" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${card.name.replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "template"}.zip`;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return null;
}

/** Sends `text` as the person's own message in this bot's conversation, visible and editable like any other. */
export function askBot(dispatch: (action: Action) => void, botId: string, threadId: string | undefined, text: string): void {
  dispatch({ type: "select", id: botId });
  dispatch({ type: "send", botId, text, ...(threadId ? { threadId } : {}) });
}
