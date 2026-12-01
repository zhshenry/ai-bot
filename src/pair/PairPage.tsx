import { PairingPending } from "../components/devices/PairingPending";
import { productName } from "../lib/brand";

import { t } from "../lib/i18n";

/** A team's page whose session ended because its person is no longer in the team: one sentence, nothing that can't work. */
export function TeamLeftPage({ team }: { team: string | null }) {
  return <main data-team-left className="flex min-h-screen items-center justify-center bg-app px-6 text-ink">
    <p role="status" className="max-w-[420px] text-[16px]">{t("homeLine.left", { name: team ?? t("pair.thisAI Bot", { app: productName() }) })}</p>
  </main>;
}

export function PairPage(_props: { initialCode: string | null; initialEmail?: string | null; reason?: string }) {
  return <main className="mx-auto w-full max-w-[440px] p-6"><PairingPending /></main>;
}
