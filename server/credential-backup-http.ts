import { existsSync } from "node:fs";
import { join } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { RequestAuth } from "./request-auth.ts";
import { isLoopbackHost } from "./request-auth.ts";
import { CREDENTIAL_RECOVERY_FILE, exportCredentialBackup, importCredentialBackup, MAX_CREDENTIAL_BACKUP_BYTES, openCredentialBackup, previewCredentialBackup, recoverCredentialImport } from "./credential-backup.ts";
import { exportScopedCredentialBackup, importScopedCredentialBackup, openScopedCredentialBackup, previewScopedCredentialBackup, rollbackScopedCredentialImport, type CredentialRecoveryScope } from "./scoped-credential-backup.ts";

export function createCredentialBackupRoutes(options: {
  dataDir: string;
  personal: boolean;
  authorized: (req: IncomingMessage, auth: RequestAuth) => boolean;
  exclusive: <T>(work: () => Promise<T>, keepLocked?: boolean) => Promise<T>;
  readBody: (req: IncomingMessage, limit?: number) => Promise<unknown>;
  status?: () => { busy: boolean; pendingRestore: boolean };
  restart?: () => void;
  team?: {
    id: string;
    person: (auth: RequestAuth) => string | null;
    authorized: (req: IncomingMessage, auth: RequestAuth) => boolean;
    prepare: (person: string) => void;
    changed: (person: string) => void;
  };
}) {
  return async (req: IncomingMessage, res: ServerResponse, path: string, auth: RequestAuth): Promise<boolean> => {
    if (!path.startsWith("/api/credentials/")) return false;
    const reply = (status: number, value: unknown) => { res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(value)); };
    const local = isLoopbackHost(req.socket.remoteAddress?.replace(/^::ffff:/u, ""));
    const person = options.team?.person(auth);
    const secure = local || Boolean((req.socket as { encrypted?: boolean }).encrypted) || req.headers?.["x-forwarded-proto"] === "https";
    const allowed = (scope: string) => scope === "personal"
      ? options.personal && local && auth.scopes.includes("admin") && !(auth.kind === "loopback" && (auth.trust === "service" || auth.companionDevice)) && options.authorized(req, auth)
      : Boolean(options.team && person && secure && auth.kind === "session" && !auth.session.token && options.team.authorized(req, auth) && (scope === "member" || scope === "team" && auth.scopes.includes("admin") && options.authorized(req, auth)));
    const choices = () => ["personal", "team", "member"].filter(allowed);
    const assertOwner = (scope: string) => { if (!allowed(scope)) throw Object.assign(new Error("You cannot recover credentials for this workspace or member"), { status: 403 }); };
    if (!choices().length) { reply(403, { error: "Credential recovery is available only to the authorized owner or member" }); return true; }
    if (req.method === "GET" && path === "/api/credentials/status") {
      const scopes = choices();
      reply(200, { scopes, ...options.status?.(), canRestart: Boolean(options.restart), rollback: Object.fromEntries(scopes.map(scope => [scope,
        existsSync(join(options.dataDir, scope === "personal" ? CREDENTIAL_RECOVERY_FILE : `${CREDENTIAL_RECOVERY_FILE}.${scope === "team" ? "team" : `member.${person}`}`))])) });
      return true;
    }
    if (req.method !== "POST" || !["export", "preview", "import", "rollback", "restart"].some(name => path === `/api/credentials/${name}`)) { reply(404, { error: "Not found" }); return true; }
    try {
      const body = await options.readBody(req, MAX_CREDENTIAL_BACKUP_BYTES * 2) as Record<string, unknown>;
      if (!body || typeof body !== "object" || (!["/api/credentials/rollback", "/api/credentials/restart"].includes(path) && typeof body.password !== "string")) throw Object.assign(new Error("Invalid credential recovery request"), { status: 400 });
      const scope = typeof body.scope === "string" ? body.scope : choices()[0] ?? "";
      assertOwner(scope);
      const scoped: CredentialRecoveryScope | null = scope === "team" ? { kind: "team", teamId: options.team!.id } : scope === "member" ? { kind: "member", teamId: options.team!.id, person: person! } : null;
      const afterMember = () => { if (scope === "member") options.team!.changed(person!); };
      if (path === "/api/credentials/restart") {
        if (!options.restart || !options.status?.().pendingRestore || scope === "member") throw Object.assign(new Error("A workspace restart is not available"), { status: 409 });
        reply(200, { ok: true }); setTimeout(options.restart, 100).unref(); return true;
      }
      if (path === "/api/credentials/export") {
        const backup = await options.exclusive(() => { assertOwner(scope); return scoped ? exportScopedCredentialBackup(options.dataDir, scoped, body.password as string) : exportCredentialBackup(options.dataDir, body.password as string); });
        assertOwner(scope);
        reply(200, { backup: backup.toString("base64") });
      } else if (path === "/api/credentials/rollback") {
        await options.exclusive(async () => { assertOwner(scope); if (scope === "member") options.team!.prepare(person!); if (!(scoped ? rollbackScopedCredentialImport(options.dataDir, scoped) : recoverCredentialImport(options.dataDir, true))) throw Object.assign(new Error("There is no credential import to roll back"), { status: 409 }); afterMember(); }, scope !== "member");
        reply(200, { ok: true, restartRequired: scope !== "member" });
      } else {
        if (typeof body.backup !== "string") throw Object.assign(new Error("A credential backup is required"), { status: 400 });
        const bytes = Buffer.from(body.backup, "base64");
        const payload = scoped ? await openScopedCredentialBackup(options.dataDir, scoped, bytes, body.password as string) : await openCredentialBackup(bytes, body.password as string);
        assertOwner(scope);
        if (path === "/api/credentials/preview") reply(200, scoped ? previewScopedCredentialBackup(options.dataDir, scoped, payload as Awaited<ReturnType<typeof openScopedCredentialBackup>>) : previewCredentialBackup(options.dataDir, payload as Awaited<ReturnType<typeof openCredentialBackup>>));
        else {
          await options.exclusive(async () => {
            assertOwner(scope);
            if (scope === "member") options.team!.prepare(person!);
            const revision = typeof body.revision === "string" ? body.revision : undefined;
            if (scoped) importScopedCredentialBackup(options.dataDir, scoped, payload as Awaited<ReturnType<typeof openScopedCredentialBackup>>, body.replace === true, false, revision);
            else importCredentialBackup(options.dataDir, payload as Awaited<ReturnType<typeof openCredentialBackup>>, body.replace === true, revision);
            afterMember();
          }, scope !== "member");
          reply(200, { ok: true, restartRequired: scope !== "member" });
        }
      }
    } catch (error) {
      const status = (error as { status?: number }).status ?? 500;
      const message = error instanceof Error ? error.message : "";
      const recoveryCode = status === 403 ? "unauthorized" : (error as { recoveryRequired?: boolean }).recoveryRequired ? "restart"
        : /password.*incorrect|backup is damaged/iu.test(message) ? "password" : /another (?:team|member|scope)|outside.*scope/iu.test(message) ? "scope"
          : /already exist|explicitly replace|--replace|changed since the preview/iu.test(message) ? "conflict" : /wait|in progress|still finishing/iu.test(message) ? "busy"
            : /invalid|unsupported|too large/iu.test(message) ? "invalid" : "failed";
      reply(status, { recoveryCode, error: status < 500 && error instanceof Error ? error.message : "Credential recovery failed; saved credentials were left in their recovery state" });
    }
    return true;
  };
}
