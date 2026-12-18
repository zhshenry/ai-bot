export function compareWeLink(first, second) {
  function registered(report) {
    const rows = report?.handlers?.filter(row => row.scheme === "HWWeLink") ?? [];
    const row = rows[0];
    if (rows.length !== 1 || row.registered !== true || row.uriHandler !== true || row.singleUriArgument !== true
      || row.executable !== "WeLink.exe" || row.signature !== "Valid" || !row.publisher || !/^[a-f0-9]{64}$/i.test(row.sha256)) return;
    return row;
  }
  const a = registered(first), b = registered(second);
  if (!a || !b) return { comparison: "unverified" };
  return { comparison: "launcher-only", samePublisher: a.publisher === b.publisher,
    sameExecutable: a.sha256.toLowerCase() === b.sha256.toLowerCase(), sameVersion: a.version === b.version };
}

// Requires the WeLink application host. No shell fallback for an undocumented desktop URI.
export async function openChat(hwh5, target) {
  if (typeof hwh5?.openIMChat !== "function") return "unsupported";
  if (!["user", "group"].includes(target?.type) || typeof target.id !== "string" || !target.id.trim()) throw new Error("Invalid conversation");
  try {
    await hwh5.openIMChat({ chatID: target.id, chatType: target.type === "group" ? "1" : "0" });
    return "requested";
  } catch { return "unverified"; }
}
