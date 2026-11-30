export function publicPageRequest(method: string, path: string): boolean {
  return method === "GET" && !path.startsWith("/api/") && !path.startsWith("/.well-known/");
}

export function retiredDesktopPairingRequest(desktop: boolean, method: string, path: string): boolean {
  return desktop && method === "POST" && ["/api/auth/pair", "/api/pair", "/api/auth/pairing"].includes(path);
}
