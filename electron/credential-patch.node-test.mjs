import assert from "node:assert/strict";
import { test } from "node:test";
import { credentialSaveError } from "./credential-patch.mjs";
import nativeText from "./native-text.cjs";

test("a key the provider refused crosses IPC named KeyRejected, with the server's words", () => {
  const error = credentialSaveError(400, { error: "boat.dev rejected that key", code: "key_rejected" });
  assert.equal(error.toString(), "KeyRejected: boat.dev rejected that key");
  assert.equal(`Error invoking remote method 'credential:set': ${error}`, "Error invoking remote method 'credential:set': KeyRejected: boat.dev rejected that key");
});

test("fixed decider refusals use native words before Electron serializes the error", () => {
  const t = nativeText.createNativeText({ saved: "zh" }).t;
  const cases = [
    ["accountRequired", "Add your Cloudflare account ID with the token.", "请连同令牌一起填写你的 Cloudflare 账号 ID。"],
    ["jevRejected", "Jev rejected this key. Check it at typesafe.ai and paste it again.", "Jev 拒绝了这个密钥。请到 typesafe.ai 检查后重新粘贴。"],
    ["workersRejected", "Cloudflare rejected this token. Check that it has Workers AI permission and belongs to this account ID.", "Cloudflare 拒绝了这个令牌。请确认它具有 Workers AI 权限，并且属于这个账号 ID。"],
    ["routerRejected", "OpenRouter rejected this key. Check it at openrouter.ai/keys and paste it again.", "OpenRouter 拒绝了这个密钥。请到 openrouter.ai/keys 检查后重新粘贴。"],
  ];
  for (const [suffix, english, portuguese] of cases) {
    const body = { error: english, errorKey: `serverError.decider.${suffix}`, code: "decider_rejected" };
    assert.equal(credentialSaveError(400, body).message, english);
    assert.equal(credentialSaveError(400, body, t).message, portuguese);
    assert.equal(credentialSaveError(400, { ...body, error: "Vendor technical detail" }, t).message, "Vendor technical detail");
    assert.equal(credentialSaveError(400, { ...body, errorKey: "constructor" }, t).message, english);
    assert.equal(credentialSaveError(400, { ...body, code: "key_rejected" }, t).name, "KeyRejected");
  }
});

test("every other refusal stays a plain Error", () => {
  for (const [status, body] of [[400, { error: "Couldn't reach boat.dev" }], [409, { error: "busy", code: "conflict" }], [503, null], [403, { code: "KeyRejected" }]]) {
    const error = credentialSaveError(status, body);
    assert.ok(error.toString().startsWith("Error: "), error.toString());
    assert.ok(!error.toString().startsWith("KeyRejected: "));
  }
  assert.equal(credentialSaveError(503, null).message, "Could not save credential (HTTP 503)");
});
