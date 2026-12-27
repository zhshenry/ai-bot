import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { writeFileAtomic } from "./atomic.ts";
import { DATA_DIR } from "./config.ts";
import { invalidateLocalConnection } from "./desktop-apps/connector.ts";
import { nativeCliConfig } from "./native-cli-config.ts";
import { nativeCliEnvironment } from "./native-cli-environment.ts";
import { nativeBindings, nativeConversationSource } from "./native-conversations.ts";

export type HistoryProfile = { legacy: boolean; token: string };
const key = (...parts: string[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");

export function historyProfile(id: string, botId: string, cli: string, environment: Record<string, string>) {
  if ((id !== "hermes" && id !== "qoder-cn") || !botId) return;
  const file = join(DATA_DIR, "native-conversations", "profiles", key(botId, id) + ".json");
  function pin(): string | undefined {
    try {
      const digest = JSON.parse(readFileSync(file, "utf8"));
      if (typeof digest !== "string") throw new Error("Invalid history profile.");
      return digest;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  const saved = pin();
  const roots = () => {
    const env = nativeCliEnvironment(environment);
    const home = env.HOME || env.USERPROFILE || homedir();
    const hermes = id === "hermes";
    const previous = hermes ? env.HERMES_HOME?.trim() || join(home, ".hermes") : join(home, ".qoder-cn");
    if (!hermes && env.QODERCN_CONFIG_DIR?.trim() || !existsSync(previous) || !statSync(previous).isDirectory()) return;
    const original = nativeConversationSource(previous);
    const current = nativeConversationSource(nativeCliConfig(hermes ? "hermesAgent" : "qoderCnAgent", env).directory);
    return { home, previous, original, current, digest: key(botId, id, cli, original, current) };
  };
  return {
    environment(): Record<string, string> {
      if (!saved) return environment;
      const pair = roots();
      if (!pair || pair.digest !== saved) throw new Error("The original CLI profile changed. Review its history source in Apps.");
      return id === "hermes"
        ? { ...environment, HERMES_HOME: pair.previous, AI_BOT_HERMES_ROOT_ONLY: "1" }
        : { ...environment, QODERCN_CLI_HOME: pair.home, QODERCN_CONFIG_DIR: pair.previous };
    },
    select(choice?: HistoryProfile): HistoryProfile | undefined {
      const pair = roots();
      if (!saved && (!pair || pair.original === pair.current || !nativeBindings(botId, id, pair.original).length)) {
        if (choice) throw new Error("No previous binding for this Bot.");
        return;
      }
      const token = key(saved ?? "", pair?.digest ?? "");
      if (!choice) return { legacy: !!saved, token };
      if (choice.token !== token || choice.legacy === !!saved) throw new Error("Refresh the selected Bot's history source.");
      if (choice.legacy && pair) {
        mkdirSync(dirname(file), { recursive: true });
        writeFileAtomic(file, JSON.stringify(pair.digest), { mode: 0o600 });
      } else unlinkSync(file);
      invalidateLocalConnection(id);
    },
  };
}
