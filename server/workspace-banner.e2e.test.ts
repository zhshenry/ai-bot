import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { launchVerificationServer, type VerificationServer } from "../scripts/control-ai-bot.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

/** Small pictures a real encoder made, each carrying a camera make and model, a colour profile and text (EXIF, ICC, and a
 * comment or XMP or text chunks). */
const sample = (name: string) => readFileSync(new URL(`./testing/fixtures/${name}`, import.meta.url));
const JPEG_WITH_METADATA = sample("banner-metadata.jpg"), PNG_WITH_METADATA = sample("banner-metadata.png");

const BANNER = "/api/workspace/banner";
const owner = randomBytes(32).toString("base64url");
let fixture: VerificationServer;

beforeAll(async () => {
  fixture = await launchVerificationServer({ AI_BOT_TEST_DESKTOP_OWNER_TOKEN: owner });
}, hostTimeout(120_000));
afterAll(async () => { await fixture?.close(); });

const ownPage = (path: string, init: RequestInit = {}) => fetch(fixture.info.url + path, {
  ...init, headers: { ...init.headers as Record<string, string>, "x-ai-bot-desktop-owner": owner,
    "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty", origin: fixture.info.url },
});
const pictureOf = async (send: (path: string) => Promise<Response>) => ((await (await send("/api/config")).json()) as { workspaceBanner?: unknown }).workspaceBanner ?? null;

it("lets a local read-only client see the banner and denies its changes, as well as unauthenticated browser reads", async () => {
  const verifier = randomBytes(32).toString("base64url");
  const login = async (path: string, body: unknown) => fetch(fixture.info.url + path, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const request = await login("/api/auth/cli-login", { scope: "client", label: "Banner reader", verifierHash: createHash("sha256").update(verifier).digest("base64url") });
  expect(request.status).toBe(201);
  const { id } = await request.json() as { id: string };
  expect((await ownPage(`/api/auth/cli-login/${id}/allow`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(200);
  const signedIn = await login(`/api/auth/cli-login/${id}`, { verifier });
  expect(signedIn.status).toBe(200);
  const { token, session } = await signedIn.json() as { token: string; session: { scopes: string[] } };
  expect(session.scopes).toEqual(["client"]);
  const reader = (path: string, init: RequestInit = {}) => fetch(fixture.info.url + path,
    { ...init, headers: { ...init.headers as Record<string, string>, authorization: `Bearer ${token}` } });
  expect((await ownPage(BANNER)).status).toBe(404);
  const saved = await ownPage(BANNER, { method: "PUT", headers: { "content-type": "image/jpeg" }, body: new Uint8Array(JPEG_WITH_METADATA) });
  expect(saved.status).toBe(200);
  const { banner } = await saved.json() as { banner: unknown };
  expect(banner).toMatchObject({ version: expect.stringMatching(/^[\w-]{16}$/), width: 12, height: 6 });
  try {
    const seen = await reader(BANNER);
    expect([seen.status, seen.headers.get("content-type"), seen.headers.get("cache-control")]).toEqual([200, "image/jpeg", "private, no-cache"]);
    expect(Buffer.from(await seen.arrayBuffer()).includes("Secret")).toBe(false);
    expect(await pictureOf(reader)).toEqual(banner);
    expect((await reader(BANNER, { method: "PUT", headers: { "content-type": "image/png" }, body: new Uint8Array(PNG_WITH_METADATA) })).status).toBe(403);
    expect((await reader(BANNER, { method: "DELETE" })).status).toBe(403);
    for (const authorization of ["", "Bearer fixture-invalid-session"]) {
      const denied = await fetch(fixture.info.url + BANNER, { headers: { "sec-fetch-site": "same-origin", authorization } });
      expect(denied.status).toBe(401);
      expect(denied.headers.get("content-type")).not.toBe("image/jpeg");
    }
    const invalid = await ownPage(BANNER, { method: "PUT", headers: { "content-type": "image/svg+xml" }, body: "<svg/>" });
    expect(invalid.status).toBe(415);
    expect(await invalid.json()).toMatchObject({ refusal: "format", error: "Use a PNG, JPEG or WebP picture." });
    expect(await pictureOf(reader)).toEqual(banner);
  } finally { expect((await ownPage(BANNER, { method: "DELETE" })).status).toBe(200); }
  expect((await reader(BANNER)).status).toBe(404);
}, hostTimeout(60_000));

it("this computer's own page: the person is its owner, keeps a picture on this computer's own server, and Remove clears it", async () => {
  const session = (await (await ownPage("/api/auth/session")).json()) as { kind: string; scopes: string[]; trust?: string };
  expect([session.kind, session.trust, session.scopes.includes("admin")], "the app's own page is this server's owner (useOwnerOrAdmin: true)")
    .toEqual(["loopback", undefined, true]);
  expect(await pictureOf(ownPage), "plain until the person picks one").toBeNull();

  const saved = await ownPage(BANNER, { method: "PUT", headers: { "content-type": "image/png" }, body: new Uint8Array(PNG_WITH_METADATA) });
  expect(saved.status, await saved.clone().text()).toBe(200);
  const kept = ((await saved.json()) as { banner: unknown }).banner;
  expect(await pictureOf(ownPage), "every page of this computer hears of it").toEqual(kept);
  const shown = await ownPage(BANNER);
  expect([shown.status, shown.headers.get("content-type")]).toEqual([200, "image/png"]);
  expect(Buffer.from(await shown.arrayBuffer()).includes("Secret"), "checked again by this computer's server: no camera, author or profile").toBe(false);

  const browser = await fetch(`${fixture.info.url}${BANNER}`, { method: "DELETE", headers: { "sec-fetch-site": "same-origin", origin: fixture.info.url } });
  expect(browser.status, "a browser on this computer is not its owner").toBe(401);
  expect(await pictureOf(ownPage)).toEqual(kept);
  expect((await ownPage(BANNER, { method: "DELETE" })).status).toBe(200);
  expect(await pictureOf(ownPage), "Remove: plain again").toBeNull();
  expect((await ownPage(BANNER)).status).toBe(404);
}, hostTimeout(60_000));
