import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { readConnector } from "../../scripts/release/connector-publish.ts";
import { configuredConnectorSource, publicConnectorSource } from "./source.ts";

it("uses the pinned desktop origin without overriding development fixtures", () => {
  expect(configuredConnectorSource({})).toBeUndefined();
  expect(configuredConnectorSource({ AI_BOT_PUBLIC_CONNECTOR_SOURCE: "fixture" })).toBe("fixture");
  if (process.platform === "win32" && process.arch === "x64") {
    expect(configuredConnectorSource({ AI_BOT_DESKTOP_PARENT: "1", AI_BOT_STATIC_DIR: "ui", AI_BOT_PUBLIC_CONNECTOR_SOURCE: "other" }))
      .toBe(JSON.stringify(publicConnectorSource));
  }
});

it("includes only the matching signed adapter and excludes unrelated source files", context => {
  const repo = mkdtempSync(join(tmpdir(), "public-publisher-"));
  context.onTestFinished(() => rmSync(repo, { recursive: true, force: true }));
  const dir = join(repo, "connectors", "email");
  mkdirSync(dir, { recursive: true });
  const pack = { files: {
    "manifest.json": { id: "email", version: "1.0.0", source: "public", minHost: "0.3.0", api: 1,
      platform: "win32-x64", runtime: "mail", entry: "connector.json", tools: ["read"], dependencies: [] },
    "connector.json": { service: "email", pageLimit: 10 },
  }, changes: "First version" };
  writeFileSync(join(dir, "package.json"), JSON.stringify(pack));
  writeFileSync(join(dir, ".env"), "NOT_FOR_DISTRIBUTION");
  expect(() => readConnector(repo, "../email")).toThrow();
  expect(() => readConnector(repo, "email")).toThrow("missing");
  writeFileSync(join(dir, "adapter.js"), "() => 'https://example.invalid'");
  expect(() => readConnector(repo, "email")).toThrow("Review");
  writeFileSync(join(dir, "adapter.js"), "(_, input) => input.limit\r\n");
  expect(readConnector(repo, "email")).toEqual({ ...pack, files: { ...pack.files, "adapter.js": "(_, input) => input.limit" } });
});
