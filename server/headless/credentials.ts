import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { EXIT, flag, oneOf, usageError } from "./args.ts";
import type { VerbContext, VerbOutcome } from "./context.ts";

export async function credentialsVerb(ctx: VerbContext): Promise<VerbOutcome> {
  if (ctx.botShell) throw usageError("Credential recovery must run in the owner's terminal");
  const action = ctx.verb.split(" ")[1]!;
  const out = flag(ctx.flags, "out");
  const input = flag(ctx.flags, "in");
  if (action === "export" && (!out || existsSync(out))) throw usageError("--out must name a new backup file");
  if ((action === "preview" || action === "import") && !input) throw usageError("--in FILE is required");
  const passwordFile = flag(ctx.flags, "password-file");
  if (action !== "rollback" && !passwordFile) throw usageError("--password-file FILE is required; the password is never passed on the command line");
  const client = await ctx.client();
  const scope = oneOf(flag(ctx.flags, "scope"), "--scope", ["personal", "team", "member"] as const, "personal");
  const url = new URL(client.baseUrl), local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!local && (scope === "personal" || url.protocol !== "https:")) throw usageError("Personal recovery requires loopback; team and member recovery requires HTTPS or loopback");
  const password = passwordFile ? readFileSync(passwordFile, "utf8").replace(/\r?\n$/u, "") : undefined;
  const result = await client.json<Record<string, unknown>>(`/api/credentials/${action}`, { method: "POST", body: JSON.stringify({ scope, password,
    ...(input ? { backup: readFileSync(input).toString("base64") } : {}), ...(ctx.flags.replace === true ? { replace: true } : {}),
  }) });
  if (action === "export") {
    if (typeof result.backup !== "string") throw new Error("The server did not return a credential backup");
    writeFileSync(out!, Buffer.from(result.backup, "base64"), { mode: 0o600, flag: "wx" });
    return { result: { ok: true, file: out }, exitCode: EXIT.done, human: [`Encrypted credentials saved to ${out}. Keep the password separately.`] };
  }
  return { result, exitCode: EXIT.done, human: [action === "preview" ? JSON.stringify(result) : result.restartRequired ? "Credentials restored. Restart AI Bot before continuing." : "Your private credentials were restored."] };
}
