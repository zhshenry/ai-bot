// Side-effect import that scrubs ambient AI Bot env before a module snapshots it (scripts/mcp-server.ts reads
// AI_BOT_URL / AI_BOT_PORT at evaluation). Import order is the contract: keep it above the module under test.
import { isAmbientAiBotKey } from "./aibot-env.ts";

for (const key of Object.keys(process.env)) {
  if (isAmbientAiBotKey(key)) delete process.env[key];
}
