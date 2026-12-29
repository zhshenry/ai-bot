export function mappedSessionTitle(row: unknown, fields?: readonly string[]) {
  if (!fields || !row || typeof row !== "object") return;
  for (const key of fields) {
    if (!Object.hasOwn(row, key)) continue;
    const value = (row as Record<string, unknown>)[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
}
