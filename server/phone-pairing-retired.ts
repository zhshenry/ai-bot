
/** Mobile pairing and its app/push APIs. Computer sign-in uses /api/auth/pairing and stays available. */
export function retiredPhonePath(path: string): boolean {
  return (
    /^\/api\/bots\/[\w-]+\/secret-cards\/[\w-]+\/provide$/.test(path)
    || path === "/api/companion" || path.startsWith("/api/companion/")
    || path === "/api/phones" || path.startsWith("/api/phones/")
    || path === "/api/team/phone-pairing" || path === "/api/team/phones" || path.startsWith("/api/team/phones/")
    || path === "/api/internal/device/mcp"
    || path === "/api/push/device" || path === "/api/push/activity"
  );
}
