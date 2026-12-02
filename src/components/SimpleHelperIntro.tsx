import { useEffect, useState } from "react";

import { cn } from "@/lib/cn";
import { DEFAULT_BOT_NAME, introChips, introStaged, stageIntro, useWelcomingBot } from "@/lib/default-bot";
import { t } from "@/lib/i18n";
import { api, useStore, type Message } from "@/state/store";
import { freeFallback } from "../../shared/ai-ranking";
import { greetingName } from "../../shared/greeting-name";
import { joinedCorners, SIMPLE_BOT_BUBBLE, SIMPLE_BUBBLE_MAX } from "./chat-bubble";
import { engineReady } from "./EngineLibrary";
import { IntroChips } from "./HelperSetup";
import { usePrefersReducedMotion } from "./mascot-clock";

export const INTRO_TIMING = { first: 300, line: 700, chips: 150 } as const;
const SETUP_MS = 3_000;
const INTRO_PARTS = 3;
const DELAYS = [INTRO_TIMING.first, INTRO_TIMING.line, INTRO_TIMING.chips];

export function introLines(input: { name: string; chief: boolean; person?: string; team?: string }): string[] {
  const team = input.team ? t("helperIntro.team", { team: input.team }) : "";
  const lead = input.chief ? t("helperIntro.lead.chiefOfStaff") : input.team ? t("helperIntro.lead.member") : t("helperIntro.lead.helper");
  const hello = input.chief ? t("helperIntro.hello", { name: input.name })
    : input.person ? t("helperIntro.hi.helperNamed", { name: input.name, person: input.person }) : t("helperIntro.hi.helper", { name: input.name });
  return [hello, [lead, team].filter(Boolean).join(" ")];
}

interface SetupSuggestions {
  phonePaired?: boolean;
  settled: boolean;
}

function useSetupSuggestions(enabled: boolean): SetupSuggestions {
  const [found, setFound] = useState<SetupSuggestions>({ settled: false });
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const phones = api<{ phones?: unknown[] }>("/api/phones").then((response) => (response.phones?.length ?? 0) > 0).catch(() => undefined);
    const timer = setTimeout(() => { if (active) setFound((now) => ({ ...now, settled: true })); }, SETUP_MS);
    void phones.then(phonePaired => {
      if (active) setFound({ phonePaired, settled: true });
    });
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [enabled]);
  return found;
}

function useArrival(first: boolean): { shown: number; staged: boolean } {
  const reduced = usePrefersReducedMotion();
  const animate = first && !reduced;
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!animate || shown >= INTRO_PARTS) return;
    const timer = setTimeout(() => setShown(shown + 1), DELAYS[shown]!);
    return () => clearTimeout(timer);
  }, [animate, shown]);
  return { shown: animate ? shown : INTRO_PARTS, staged: animate };
}

export function SimpleHelperIntro({ botId, message, answered }: {
  botId: string; message: Message; answered: boolean;
}) {
  const { state } = useStore();
  const welcoming = useWelcomingBot();
  const hidden = welcoming === botId;
  const bot = state.bots.find((candidate) => candidate.id === botId);
  const team = bot?.defaultBot?.person ? state.config?.team?.name : undefined;
  const person = greetingName(state.config?.profile?.name) || undefined;
  const lines = introLines({ name: bot?.name ?? DEFAULT_BOT_NAME, chief: Boolean(bot?.chiefOfStaff), person, team });
  const setup = useSetupSuggestions(!answered);
  const aiReady = state.instances.some(instance => engineReady(instance) && !freeFallback(instance));

  const [first, setFirst] = useState(false);
  const due = !hidden && introStaged(botId);
  useEffect(() => {
    if (!due) return;
    stageIntro(null);
    setFirst(true);
  }, [due]);
  const { shown, staged } = useArrival(first || due);
  if (hidden) return null;

  const bubbles = lines.slice(0, Math.min(shown, 2));
  const chips = answered || shown < INTRO_PARTS || !setup.settled ? [] : introChips({
    aiReady,
    ownBots: state.bots.filter((candidate) => !candidate.hidden && !candidate.defaultBot).length,
    onCloud: state.config?.cloudHome === true,
    team: Boolean(state.config?.team),
    remote: typeof window !== "undefined" && window.ogb?.remoteClient?.active === true,
    phonePaired: setup.phonePaired,
  });
  return (
    <div data-helper-intro={message.id} className="flex w-full flex-col items-start gap-1">
      {bubbles.map((text, index) => (
        <div
          key={index}
          data-chat-bubble="simple"
          data-helper-line={index}
          className={cn("w-fit", SIMPLE_BUBBLE_MAX, SIMPLE_BOT_BUBBLE, joinedCorners("start", { above: index > 0, below: index < bubbles.length - 1 }),
            staged && "animate-msg-in")}
        >
          {text}
        </div>
      ))}
      <IntroChips chips={chips} />
    </div>
  );
}
