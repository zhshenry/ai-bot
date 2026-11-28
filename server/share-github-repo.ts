// Validation for GitHub repository and folder names.
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

const REPO = /^[A-Za-z0-9._-]{1,100}$/;

const SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$/;

export function repoName(value: string): { owner: string; repo: string } | null {
  const [owner, repo, ...rest] = value.trim().replace(/^https:\/\/github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "").split("/");
  if (rest.length || !owner || !repo || !OWNER.test(owner) || !REPO.test(repo) || repo === "." || repo === "..") return null;
  return { owner, repo };
}

export function repoFolder(value: string | undefined): string | null {
  const parts = (value ?? "").trim().split("/").filter(Boolean);
  return parts.length <= 6 && parts.every((part) => SEGMENT.test(part)) ? parts.join("/") : null;
}
