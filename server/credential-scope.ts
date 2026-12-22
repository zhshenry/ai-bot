export interface CredentialScope {
  kind: "model" | "mcp" | "mcp-oauth" | "provider" | "instance" | "member-mcp" | "member-app" | "cli-session" | "email" | "webhook" | "im-channel";
  owner: string;
  target: string;
  field: string;
}

// This legacy vault scope belongs to the scheduler, not to the WorkBuddy MCP server.
export const routineGrantScope = { kind: "mcp", owner: "workbuddy", target: "workbuddy:routines", field: "routine-grant-key" } as const;

export const credentialId = (ref: string): string | undefined => /^credential:([0-9a-f-]{36})$/u.exec(ref)?.[1];
export const credentialRef = (id: string): string => `credential:${id}`;
export const sameCredentialScope = (a: CredentialScope, b: CredentialScope): boolean =>
  a.kind === b.kind && a.owner === b.owner && a.target === b.target && a.field === b.field;

export function mcpCredentialTarget(server: { url?: string; type?: string; command?: string; args?: readonly string[]; githubRepositories?: boolean }): string {
  return server.url !== undefined
    ? JSON.stringify([server.type ?? "http", new URL(server.url).href, ...(server.githubRepositories ? ["https://api.github.com/user/repos"] : [])])
    : JSON.stringify([server.command, server.args ?? []]);
}

export const modelCredentialTarget = (url: string): string => new URL(url).href.replace(/\/+$/u, "");
