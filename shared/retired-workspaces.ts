import retirement from "./retired-workspace-access.json" with { type: "json" };

export { retirement as remoteWorkspaceRetirement };
export const remoteWorkspaceRefusal = { code: retirement.code, error: retirement.error };

export function assertLocalWorkspaceEnvironment(env: Record<string, string | undefined>): void {
  if (retirement.environmentKeys.some(key => env[key]?.trim())) throw new Error(retirement.error);
}

export function retiredWorkspacePath(path: string): boolean {
  return retirement.paths.some(prefix => path === prefix || path.startsWith(prefix + "/"));
}
