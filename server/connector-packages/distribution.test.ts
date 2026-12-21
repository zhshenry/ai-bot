import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { expect, it } from "vitest";
import { buildConnector, signCatalog } from "../../scripts/release/connector-package.ts";
import { makeTestTls } from "../testing/test-tls.ts";
import { listenForFetch } from "../testing/http-listen.ts";
import { PublicConnectorStore } from "./store.ts";

it("installs and updates anonymously over HTTPS without fetching a body before confirmation", async context => {
  const root = mkdtempSync(join(tmpdir(), "rel007-https-"));
  context.onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const tls = makeTestTls(root);
  if (!tls) return context.skip("OpenSSL is required for the loopback HTTPS fixture");
  const before = getCACertificates();
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const builds = ["1.0.0", "1.0.1"].map((version, index) => buildConnector({
    "manifest.json": { id: "github", version, source: "public", api: 1, platform: "win32-x64", minHost: "0.2.4",
      runtime: "hosted-mcp", entry: "connector.json", dependencies: [], tools: index ? ["get_me", "search_repositories"] : ["get_me"] },
    "connector.json": { service: "github", transport: "http", authentication: "host" },
  }, "Fixture " + version, privateKey));
  const requests: string[] = [];
  let published = 0;
  const server = createServer(tls, (request, response) => {
    const path = request.url!;
    requests.push(path);
    if (request.headers.authorization || request.headers.cookie || request.method !== "GET") return response.writeHead(403).end();
    if (path === "/public/connectors.json") {
      const now = Date.now();
      return response.end(JSON.stringify(signCatalog({ source: "public", sequence: published + 1, keyId: "test",
        issuedAt: now, expiresAt: now + 60000, revoked: [], entries: [builds[published].item] }, privateKey)));
    }
    if (path === "/public/" + builds[published].path) return response.end(builds[published].bytes);
    response.writeHead(404).end();
  });
  try {
    setDefaultCACertificates([...before, tls.cert]);
    await listenForFetch(server);
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing local fixture port");
    const source = { base: "https://127.0.0.1:" + address.port + "/public/", keyId: "test", key: publicKey,
      hostVersion: "0.2.4", platform: "win32-x64" };
    const open = () => new PublicConnectorStore(join(root, "profile"), source);
    const signal = new AbortController().signal;
    const store = open();
    await store.refresh(signal);
    store.prepare();
    store.cancel();
    expect(requests).toEqual(["/public/connectors.json"]);
    await store.install(store.prepare().token, signal);
    expect(open().status()?.version).toBe("1.0.0");
    published = 1;
    await store.refresh(signal);
    const update = store.prepare();
    expect(update.addedTools).toEqual(["search_repositories"]);
    expect(open().status()?.version).toBe("1.0.0");
    await store.install(update.token, signal);
    expect(open().status()?.version).toBe("1.0.1");
    expect(requests).toEqual(["/public/connectors.json", "/public/github/github-1.0.0.aibot",
      "/public/connectors.json", "/public/github/github-1.0.1.aibot"]);
  } finally {
    server.closeAllConnections();
    server.close();
    setDefaultCACertificates(before);
  }
});
