import { useEffect, useState } from "react";
import { useStoreSelector } from "@/state/store-select";
import { browserScope } from "@/lib/team-browser";
import { cookieImportAvailable } from "./browser/cookie-import";

export function useSignInImport(botId: string, threadId: string, site: string): { site: string; threadId: string | null } | null {
  const ready = useStoreSelector((state) => cookieImportAvailable(state.config) && state.bots.find((bot) => bot.id === botId)?.browserProfile !== "guest");
  const scope = useStoreSelector((state) => browserScope(state.config?.team, threadId).threadId ?? null);
  const [offered, setOffered] = useState<string | null>(null);
  useEffect(() => {
    setOffered(null);
    const bridge = window.ogb?.browserCookies;
    if (!ready || !site || !bridge) return;
    let live = true;
    void bridge.offer({ botId, threadId: scope, site }).then((answer) => { if (live && answer.offered) setOffered(site); }, () => undefined);
    return () => { live = false; };
  }, [ready, site, botId, scope]);
  return offered && offered === site ? { site, threadId: scope } : null;
}
