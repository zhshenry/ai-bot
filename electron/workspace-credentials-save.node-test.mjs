// Desktop credential:set clears both the encrypted fallback copy and the workspace credential.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { CREDENTIAL_PATCH } from "./credential-patch.mjs";
import { WORKSPACE_CREDENTIALS } from "./workspace-credentials.mjs";
import { CredentialStore } from "../server/credential-store.ts";
import { VaultStore } from "../server/vault-store.ts";

test("credential:set can save and clear every migrated workspace secret", () => {
  for (const { name, section, field } of WORKSPACE_CREDENTIALS) {
    assert.ok(Object.hasOwn(CREDENTIAL_PATCH, name), `${name} is missing from CREDENTIAL_PATCH`);
    for (const value of ["secret", ""]) assert.deepEqual(CREDENTIAL_PATCH[name](value), { [section]: { [field]: value } }, name);
  }
});

test("every desktop credential can be sealed and resolved by the workspace backend", () => {
  const dir = mkdtempSync(join(tmpdir(), "ai-bot-desktop-credentials-"));
  try {
    const credentials = new CredentialStore(new VaultStore({ dataDir: dir }));
    for (const { section, field } of WORKSPACE_CREDENTIALS) {
      const config = { [section]: { [field]: "fixture-desktop-secret" } };
      const saved = credentials.protectConfig(config);
      assert.match(saved[section][field], /^credential:/u);
      assert.deepEqual(credentials.resolveProviders(saved), config);
    }
    assert.equal(readFileSync(join(dir, "logins.json.enc")).includes(Buffer.from("fixture-desktop-secret")), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a first Anthropic key leaves bots signed in to Claude on their sign-in, and only that option crosses", () => {
  assert.deepEqual(CREDENTIAL_PATCH.anthropicApiKey("secret", { everyClaudeBot: false }), { anthropic: { key: "secret", everyClaudeBot: false } });
  assert.deepEqual(CREDENTIAL_PATCH.anthropicApiKey("secret", { everyClaudeBot: true, url: "https://elsewhere.example.test" }), { anthropic: { key: "secret" } });
});
