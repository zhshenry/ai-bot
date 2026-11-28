import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { ConfirmDialog } from "./ConfirmDialog";

export function useConfirmation(owner: string) {
  const [body, setBody] = useState<string | null>(null);
  const pending = useRef<((accepted: boolean) => void) | null>(null);
  const finish = useCallback((accepted: boolean) => {
    pending.current?.(accepted);
    pending.current = null;
    setBody(null);
  }, []);
  useEffect(() => {
    setBody(null);
    return () => { pending.current?.(false); pending.current = null; };
  }, [owner]);
  const confirm = useCallback((message: string) => new Promise<boolean>(resolve => {
    pending.current?.(false);
    pending.current = resolve;
    setBody(message);
  }), []);
  return { confirm, dialog: <ConfirmDialog open={body !== null} title={t("approval.action.confirm")} body={body} confirmLabel={t("approval.action.confirm")} onCancel={() => finish(false)} onConfirm={() => finish(true)} /> };
}
