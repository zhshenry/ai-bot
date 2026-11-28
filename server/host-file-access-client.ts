export interface HostFileAccess {
  check(path: string, write: boolean): Promise<void>;
  workspace(): Promise<string>;
}

export function hostFileAccessClient(controlUrl: string, token: string, fetchImpl: typeof fetch = fetch): HostFileAccess {
  const request = async (path?: string, write = false) => {
    const endpoint = new URL(controlUrl);
    endpoint.pathname = "/api/internal/folder-access/check";
    endpoint.search = "";
    const response = await fetchImpl(endpoint, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ path, write }), signal: AbortSignal.timeout(15_000) });
    const body = await response.json().catch(() => null) as { error?: unknown; ok?: boolean; workspace?: string } | null;
    if (!response.ok || body?.ok !== true) {
      throw new Error(typeof body?.error === "string" ? body.error : "Folder access could not be confirmed. Try again after reconnecting.");
    }
    return body;
  };
  return { check: async (path, write) => { await request(path, write); }, workspace: async () => {
    const body = await request();
    if (typeof body.workspace !== "string" || !body.workspace) throw new Error("The bot's working folder could not be confirmed.");
    return body.workspace;
  } };
}
