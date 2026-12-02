import type { PagesAccess } from "./pages/access.ts";

export const COMMUNITY_SUBMISSIONS_PATH = "/api/cloud/community/submissions";
export const COMMUNITY_SIGNATURE_LABEL = "aibot-community-v1";
export const COMMUNITY_MAX_FILES = 200, COMMUNITY_MAX_BYTES = 4 * 1024 * 1024;

export interface CommunitySubmission {
  slug: string;
  files: Record<string, string | { base64: string }>;
}

export type CommunityResult =
  | { ok: true; link: string; prUrl: string }
  | { ok: false; reason: "sign_in" | "unavailable" | "failed"; message: string };

export function createCommunityPublisher(_options: { access: () => PagesAccess | null; notOffered?: () => boolean; selfHosted?: boolean; fetch?: typeof fetch; now?: () => number }) {
  return {
    availability: (): "unavailable" => "unavailable",
    async submit(_submission: CommunitySubmission): Promise<CommunityResult> {
      return { ok: false, reason: "unavailable", message: "Community publishing is unavailable. Save the template folder or publish to your own GitHub repository." };
    },
  };
}
export type CommunityPublisher = ReturnType<typeof createCommunityPublisher>;
