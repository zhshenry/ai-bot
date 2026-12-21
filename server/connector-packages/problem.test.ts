import { expect, it } from "vitest";
import { signedCatalog } from "./format.ts";
import { checkDownloadResponse, connectorProblem } from "./problem.ts";

it.each([undefined, "invalid"])("reports a missing or malformed signature (%s)", signature => {
  const result = signedCatalog.safeParse({ body: "{}", signature });
  expect(result.success).toBe(false);
  expect(connectorProblem(result.error)).toBe("signature");
});

it("does not trust a remote server's desktop diagnostics", async () => {
  const response = new Response(null, { status: 502, headers: { "x-ai-bot-network": "proxy-auth" } });
  await expect(checkDownloadResponse(response)).resolves.toBeUndefined();
  await expect(checkDownloadResponse(response, true)).rejects.toMatchObject({ problem: "proxyAuth" });
  await expect(checkDownloadResponse(new Response(null, { status: 407 }))).rejects.toMatchObject({ problem: "proxyAuth" });
});
