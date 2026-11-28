import type { CredentialRecoveryKind, CredentialRecoveryPreview } from "../../shared/credential-recovery";
import { api } from "@/state/api";

export const CREDENTIAL_BACKUP_MAX_BYTES = 16 * 1024 ** 2 + 1024;
export async function credentialFile(file: File): Promise<string> {
  if (file.size > CREDENTIAL_BACKUP_MAX_BYTES) throw new Error("large");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = "";
  for (let offset = 0; offset < bytes.length; offset += 32768) text += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
  return btoa(text);
}

export function credentialRecoveryRequest<T = { ok: boolean; restartRequired: boolean }>(action: "export" | "preview" | "import" | "rollback" | "restart", scope: CredentialRecoveryKind, values: { password?: string; backup?: string; replace?: boolean; revision?: string } = {}, signal?: AbortSignal): Promise<T> {
  return api(`/api/credentials/${action}`, { method: "POST", body: JSON.stringify({ scope, ...values }), signal, timeoutMs: 60_000 });
}

export const previewCredentialRecovery = (scope: CredentialRecoveryKind, backup: string, password: string, signal: AbortSignal) =>
  credentialRecoveryRequest<CredentialRecoveryPreview>("preview", scope, { backup, password }, signal);

export function downloadCredentialBackup(backup: string): void {
  const bytes = Uint8Array.from(atob(backup), character => character.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
  const anchor = document.createElement("a");
  anchor.href = url; anchor.download = `ai-bot-credentials-${new Date().toISOString().slice(0, 10)}.ombcreds`;
  anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
