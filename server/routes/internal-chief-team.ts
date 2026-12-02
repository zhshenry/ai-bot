import type { BotRecord } from "../store.ts";
import { libraryTeamRoles } from "../team-library.ts";
import { PASS, type RouteHandler } from "./table.ts";

interface CatalogInstance {
  instanceId: string;
  driverKind: string;
  displayName: string;
  snapshot: { state: string };
  models: unknown;
  capabilities?: { effortLevels?: readonly string[] };
}

/** Only dispatch inside the internal capability gate. Team templates are readable by every active bot. */
export function createInternalChiefTeamRoutes(deps: {
  /** The calling bot as stored now; read again after every wait. */
  bot(): BotRecord | null;
  requireActive(): void;
  teams(): string[];
  bots(): readonly BotRecord[];
  instances(): Promise<readonly CatalogInstance[]>;
  library?: typeof libraryTeamRoles;
}): RouteHandler {
  return async ({ res, path, method, json }) => {
    if (method !== "GET" || (path !== "/api/internal/team-setup-catalog" && path !== "/api/internal/team-library")) return PASS;
    if (path === "/api/internal/team-library") {
      if (!deps.bot() || deps.bot()!.hidden) return json(res, 403, { error: "An active bot is required" });
      let teams: Awaited<ReturnType<typeof libraryTeamRoles>>;
      try {
        teams = await (deps.library ?? libraryTeamRoles)();
      } catch {
        return json(res, 502, { error: "The team library can't be reached right now. Build the team from what the person asked." });
      }
      deps.requireActive();
      return deps.bot() && !deps.bot()!.hidden ? json(res, 200, { teams }) : json(res, 403, { error: "An active bot is required" });
    }
    return json(res, 403, { error: "Team setup is managed by the person. Use list_bots for existing groups." });
  };
}
