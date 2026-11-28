import type { LiveCallDeps } from "./live-call-controller.ts";
import { openLiveSocket, relayedProvider } from "./live-call-controller.ts";
import { createLiveSession, liveAttachUrl, type LiveBot, type LiveEndpoint, type LiveHistoryMessage } from "./live-call.ts";
import { azureLiveCallRefusal, geminiLiveCallRefusal, LIVE_DOMESTIC_REFUSAL } from "./live-access.ts";
import { LiveRelays } from "./live-relay.ts";
import { createGeminiLiveSession } from "./live-gemini.ts";
import { DomesticLiveMedia } from "./live-domestic.ts";
import { randomUUID } from "node:crypto";
import { liveConversationInstructions } from "./live-relay.ts";
import type { Upgrades } from "./routes/upgrades.ts";
import { PASS, type RouteHandler } from "./routes/table.ts";
import type { LiveRouteDeps } from "./routes/live.ts";

export interface LiveSessionWiringInput {
  bot(botId: string): LiveBot;
  history(threadId: string): LiveHistoryMessage[];
  cloudHome: boolean;
  othersOnLoopback(): boolean;
  language?(): string | undefined;
  fetchImpl?: typeof fetch;
  upgrades?: Upgrades;
}

export function liveSessionWiring(input: LiveSessionWiringInput): {
  calls: Pick<LiveCallDeps, "geminiRefusal" | "createSession" | "openSocket" | "attachUrl">;
  relay: LiveRouteDeps["relay"];
  audio: RouteHandler;
} {
  const relays = new LiveRelays();
  const media = input.upgrades ? new DomesticLiveMedia(input.upgrades, (auth) => geminiLiveCallRefusal(auth, { othersOnLoopback: input.othersOnLoopback() }) === null) : null;
  const relayed = (endpoint: LiveEndpoint) => relayedProvider(endpoint.provider) !== null;
  return {
    audio: media?.route ?? (async () => PASS),
    relay: (sessionId, token) => relays.find(sessionId, token),
    calls: {
      geminiRefusal: (auth, provider) => provider === "qwen" || provider === "doubao"
        ? azureLiveCallRefusal(auth, { othersOnLoopback: input.othersOnLoopback() }, LIVE_DOMESTIC_REFUSAL)
        : geminiLiveCallRefusal(auth, { othersOnLoopback: input.othersOnLoopback() }),
      createSession: async ({ key, endpoint, sdp, botId, threadId, voice }) => {
        if (endpoint.provider === "qwen" || endpoint.provider === "doubao") {
          if (!media) throw new Error("Domestic call media is unavailable");
          const id = randomUUID();
          const session = media.open(id, { key, endpoint, voice, instructions: liveConversationInstructions(input.bot(botId), input.history(threadId), { cloudHome: input.cloudHome }) });
          const { token } = relays.open(id, async () => media.close(id));
          return { sessionId: id, gemini: { type: "pcm", session, relayToken: token } };
        }
        if (endpoint.provider === "gemini") {
          const session = await createGeminiLiveSession({ key, endpoint, voice, bot: input.bot(botId), history: input.history(threadId), cloudHome: input.cloudHome, fetchImpl: input.fetchImpl ?? fetch });
          const { token } = relays.open(session.session_id, async () => undefined);
          return { sessionId: session.session_id, gemini: { type: "gemini", session, relayToken: token } };
        }
        return createLiveSession({ key, endpoint, sdp, voice, bot: input.bot(botId), history: input.history(threadId), cloudHome: input.cloudHome });
      },
      openSocket: (url, key, endpoint) => relayed(endpoint) ? relays.socket(url) : openLiveSocket(url, key, endpoint),
      attachUrl: (sessionId, endpoint) => relayed(endpoint) ? sessionId : liveAttachUrl(sessionId, endpoint),
    },
  };
}
