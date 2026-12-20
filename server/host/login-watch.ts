import { signInWaits, HANDOFF_EXPIRY_MS } from "../../shared/sign-in-request.ts";
import type { SignInRequestCardData } from "../../shared/wire.ts";

type View = { origin: string; tab: string; state: "form" | "account" | "unknown"; inputAt: number; held?: boolean; extendedAt?: number };

export function watchLogin(card: SignInRequestCardData, deps: {
  current(): SignInRequestCardData | undefined;
  observe(): Promise<View | null>;
  countdown(at?: number): void;
  resume(): void;
}) {
  if (card.place !== "browser" || (card.instruction && card.need !== "sign_in") || !URL.canParse(card.url)) return;
  const origin = new URL(card.url).origin;
  const until = card.expiresAt ?? Date.now() + HANDOFF_EXPIRY_MS;
  let tab: string | undefined, inputAt = 0, deadline = 0;
  const pending = () => {
    const current = deps.current();
    return Date.now() < until && current && !current.stopped && current.url === card.url && signInWaits(current);
  };
  const check = async () => {
    if (!pending()) return;
    const view = await deps.observe().catch(() => null);
    if (!pending()) return;
    if (deadline && view?.extendedAt && view.extendedAt >= deadline - 10_000) {
      deps.countdown();
      return;
    }
    if (view && (view.tab !== tab || view.origin !== origin)) tab = undefined;
    if (view?.origin === origin && view.state === "form") tab = view.tab;
    if (!view || !tab || view.tab !== tab || view.origin !== origin || view.state !== "account" || view.held || view.inputAt !== inputAt) {
      if (deadline) deps.countdown();
      deadline = 0;
      inputAt = view?.inputAt ?? 0;
    } else if (!deadline) {
      deadline = Date.now() + 10_000;
      deps.countdown(deadline);
    } else if (Date.now() >= deadline) {
      deps.resume();
      return;
    }
    setTimeout(() => void check(), 2_000).unref();
  };
  void check();
}
