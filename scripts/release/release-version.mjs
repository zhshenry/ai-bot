const NUMBER = "(?:0|[1-9][0-9]*)";
const VERSION = new RegExp(`^(${NUMBER}\\.${NUMBER}\\.${NUMBER})(?:-rc\\.([1-9][0-9]*))?$`);

export function releaseVersion(value) {
  const match = typeof value === "string" ? VERSION.exec(value) : null;
  if (!match || match[0] !== value) throw new Error("Expected X.Y.Z-rc.N (N starts at 1), or an explicitly requested X.Y.Z stable version.");
  return { version: value, base: match[1], rc: match[2] ?? null, prerelease: Boolean(match[2]) };
}

export function releaseTag(value) {
  if (typeof value !== "string" || !value.startsWith("v")) throw new Error("Expected an exact AI Bot release tag.");
  return releaseVersion(value.slice(1));
}

export function compareReleaseVersions(a, b) {
  const left = releaseVersion(a), right = releaseVersion(b);
  const x = left.base.split(".").map(Number), y = right.base.split(".").map(Number);
  for (let at = 0; at < 3; at++) if (x[at] !== y[at]) return x[at] < y[at] ? -1 : 1;
  if (left.rc === right.rc) return 0;
  if (left.rc === null) return 1;
  if (right.rc === null) return -1;
  return Number(left.rc) < Number(right.rc) ? -1 : 1;
}

export function publicationChannel(version, { stable = false, prerelease = false, readOnly = false } = {}) {
  const parsed = releaseVersion(version);
  if (parsed.prerelease && stable) throw new Error("An RC must remain a GitHub prerelease.");
  if (!parsed.prerelease && prerelease) throw new Error("Prereleases require an -rc.N version.");
  if (!parsed.prerelease && !stable && !readOnly) throw new Error("Releases default to RC. Stable publication requires --stable and a source RC record.");
  return parsed.prerelease;
}
