import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, normalize } from "node:path";
import { createContext, runInContext } from "node:vm";

const root = process.cwd(), require = createRequire(join(root, "package.json"));
const dependency = name => { try { return require(name); } catch { return require(`./node_modules/.pnpm/node_modules/${name}`); } };
const asar = dependency("@electron/asar"), acorn = dependency("acorn");
const archive = join(process.env.LOCALAPPDATA, "Programs/Qoder CN/.qoder-versions/0.6.9/resources/app.asar");
const traeFile = join(process.env.LOCALAPPDATA, "Programs/Trae CN/resources/app/out/main.js");
const unpack = file => asar.extractFile(archive, normalize(file)).toString("utf8");
const qoder = unpack("out/main/electronMain.js"), trae = readFileSync(traeFile, "utf8");
const profileFile = "out/main/chunks/BVxBfgIk.js", profileSource = unpack(profileFile);
const profileModule = acorn.parse(profileSource, { ecmaVersion: "latest", sourceType: "module" });
const profileNode = profileModule.body.flatMap(node => node.declarations ?? []).find(node => node.init?.type === "ObjectExpression" && node.init.properties.some(field => field.key.name === "productId" && field.value.value === "qoder-cn"))?.init;
assert(profileNode, "Current Qoder product profile was not found.");
function literal(node) {
  if (node.type === "Literal") return node.value;
  if (node.type === "ObjectExpression") return Object.fromEntries(node.properties.map(field => [field.key.name ?? field.key.value, literal(field.value)]));
  throw new Error("Unsupported public product metadata.");
}
const property = name => literal(profileNode.properties.find(field => field.key.name === name).value);
const profile = { productId: property("productId"), clientId: property("authClientIds").prod, bizVariant: property("authBizVariant"), redirect: property("authRedirectUris").stable };
assert.equal(profile.productId, "qoder-cn"); assert.equal(profile.bizVariant, "qoder"); assert.equal(profile.redirect, null);
assert.equal(JSON.parse(unpack("package.json")).version, "0.6.9");
const product = JSON.parse(readFileSync(join(process.env.LOCALAPPDATA, "Programs/Trae CN/resources/app/product.json"), "utf8"));
const traeVersion = "3.4.33";
assert.equal(product.appVersion, traeVersion);

const nativeSources = [];
function nativeFunction(source, name, method = false) {
  let start = source.indexOf(`${method ? "async " : "function "}${name}(`);
  assert(start >= 0, `Missing vendor function ${name}`);
  if (!method && source.slice(start - 6, start) === "async ") start -= 6;
  let text = source.slice(start);
  if (method) text = text.replace(/^async /, "async function ");
  const node = acorn.parseExpressionAt(text, 0, { ecmaVersion: "latest" });
  text = text.slice(0, node.end);
  nativeSources.push({ name, source: source === qoder ? "Qoder CN 0.6.9" : `TRAE CN ${traeVersion}`, offset: start, sha256: crypto.createHash("sha256").update(text).digest("hex") });
  return text;
}
const logger = { info() {}, warn() {} };
class NativeAuthError extends Error { constructor(code, message) { super(message); this.code = code; } }
const qContext = createContext({ URL, URLSearchParams, Buffer, Date, AbortSignal, process: { env: {} }, De: crypto.createHash,
  Eqt: logger, tn: NativeAuthError, hUi: 5000, Pge: 1, pUi: 1, Tge: async () => {}, yUi: () => "fixture-network", C3e: "Unexpected response", wUi: value => value?.includes("application/json"),
  Qc: { clientType: 10 }, IUi: new Set(["accept", "content-type", "x-request-id"]), CUi: () => undefined, Rci: () => new Set(["qoder.cn"]) });
const qFunctions = ["fUi", "mUi", "vUi", "dh", "a_", "oUi", "Lqt", "SUi", "Tk", "PUi"];
runInContext(`${qFunctions.map(name => nativeFunction(qoder, name)).join("\n")}\nglobalThis.native={${qFunctions.join(",")}}`, qContext, { timeout: 2000 });
const q = qContext.native;
const tContext = createContext({ URL, Buffer, Date, Number, Db: crypto, Ab: () => "ono9krqynydwx5", zs: () => "redacted", $s: { CN: "cn" }, yt: { MARSCODE: "personal" }, Sn: { ugApi: "ug" }, oi: () => false, hh: () => "fixture-network" });
const tFunctions = ["xje", "Mje", "Oje"], tMethods = ["exchangeTokenByAuthCode", "exchangeTokenByRefreshToken", "_requestCheckinCredits"];
runInContext(`${tFunctions.map(name => nativeFunction(trae, name)).join("\n")}\n${tMethods.map(name => nativeFunction(trae, name, true)).join("\n")}\nglobalThis.native={${[...tFunctions, ...tMethods].join(",")}}`, tContext, { timeout: 2000 });
const t = tContext.native;
assert(trae.includes('r?.TRAE?.[e]||"ono9krqynydwx5"'), "TRAE IDE client selection changed.");
assert(trae.includes("ahaDeviceService as"), "TRAE device registration changed.");
assert(qoder.includes('"--account-stdin"') && qoder.includes('"runtime-info.exe"'), "Qoder standalone device component changed.");

const state = { qClaimed: false, tClaimed: false, qToken: "fixture-qoder-token", qRefresh: "fixture-qoder-refresh", rejectedPost: false, oldGetUnauthorized: false, lostClaim: false, registeredDevice: "12345678901234" };
const requests = [], checks = [], active = new AbortController();
const verifier = crypto.randomBytes(48).toString("base64url"), nonce = crypto.randomBytes(16).toString("hex");
const server = createServer(async (req, res) => {
  let raw = ""; for await (const part of req) raw += part;
  const url = new URL(req.url, "http://127.0.0.1"), body = raw ? JSON.parse(raw) : undefined;
  requests.push({ method: req.method, path: url.pathname, headers: Object.keys(req.headers), bodyFields: body ? Object.keys(body) : [] });
  const reply = (value, status = 200) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(value)); };
  if (url.pathname === "/api/v1/deviceToken/poll") {
    if (url.searchParams.get("nonce") !== nonce || url.searchParams.get("verifier") !== verifier) return reply({ code: "invalid-pkce" }, 400);
    return reply({ token: state.qToken, refresh_token: state.qRefresh, expires_in: 1800 });
  }
  if (url.pathname === "/api/v1/deviceToken/refresh") {
    if (body.refresh_token !== state.qRefresh) return reply({}, 401);
    state.qToken += "-new"; state.qRefresh += "-new";
    return reply({ device_token: state.qToken, refresh_token: state.qRefresh, expires_in: 1800 });
  }
  if (url.pathname === "/sash/api/v1/me/campaigns") {
    if (state.oldGetUnauthorized) { state.oldGetUnauthorized = false; return reply({}, 401); }
    if (req.headers.authorization !== `Bearer ${state.qToken}`) return reply({}, 401);
    return reply({ data: { campaigns: [{ campaignId: "fixture-daily", campaignKey: "daily-check-in", actionType: "CLAIM_BENEFIT", claimStatus: state.qClaimed ? "CLAIMED" : "CLAIMABLE", benefit: { kind: "CREDITS", amount: 17 } }] } });
  }
  if (url.pathname === "/sash/api/v1/me/campaigns/fixture-daily/claim") {
    if (state.rejectedPost) return reply({}, 401);
    state.qClaimed = true;
    if (state.lostClaim) return req.socket.destroy();
    return reply({ code: 0, data: { grantId: "fixture-grant" } });
  }
  if (url.pathname === "/trae/api/v3/oauth/ExchangeToken") {
    if (body.ClientID !== "ono9krqynydwx5" || body.IDEVersion !== traeVersion) return reply({}, 400);
    if (body.RefreshToken) {
      const proof = body.DeviceProof, data = ["POST", url.pathname, body.ClientID, body.RefreshToken, String(proof.Timestamp), proof.Nonce].join("\n");
      if (!crypto.verify("sha256", Buffer.from(data), body.DeviceInfo.DevicePublicKey, Buffer.from(proof.Signature, "base64"))) return reply({}, 401);
    } else if (body.AuthCode !== "fixture-auth-code" || body.CodeVerifier !== verifier) return reply({}, 401);
    return reply({ ResponseMetadata: {}, Result: { Token: "fixture-trae-token", RefreshToken: "fixture-trae-refresh", TokenExpireAt: new Date(Date.now() + 1800_000).toISOString() } });
  }
  if (url.pathname.startsWith("/trae/api/v2/ug/checkin_credits/")) {
    if (req.headers["x-device-id"] !== state.registeredDevice || body.req_source !== 1) return reply({ code: 9074 });
    if (url.pathname.endsWith("/claim")) { state.tClaimed = true; return reply({ code: 0, credits: 23 }); }
    return reply({ code: 0, enable: true, checked_in: state.tClaimed, credits: 23 });
  }
  return reply({}, 404);
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const allowed = new Set(["openapi.qoder.com.cn", "api.trae.cn"]);
async function localRequest(url, options = {}) {
  const target = new URL(url);
  assert(allowed.has(target.hostname), "Only known vendor paths may be mapped to the owned fixture.");
  return fetch(origin + target.pathname + target.search, { ...options, redirect: "error", signal: active.signal });
}
const http = { request: localRequest };
let token;
const auth = { getOpenApiBaseUrl: () => "https://openapi.qoder.com.cn", getAccountIdentity: () => "fixture-account", getOrganizationId: () => null, isSignedIn: () => true,
  getAccessTokenInfo: async reason => {
    if (reason === "unauthorized") { const next = await q.oUi({ http, openApiBaseUrl: "https://openapi.qoder.com.cn", refreshToken: state.qRefresh, signal: active.signal }); assert.equal(next.kind, "refreshed"); token = next.token; }
    return { token };
  }, invalidateAccessToken() {}, authorizationHeaders: value => q.Lqt(value) };
const api = (path, options) => q.SUi(auth, http, path, active.signal, options);
const account = { userId: "fixture-account", token: "fixture-trae-token", account: { scope: "personal" } };
const nativeKeys = t.Mje();
const nativeAuth = { productService: { appVersion: traeVersion }, logService: logger, getHeaders: value => ({ Authorization: value ? `Cloud-IDE-JWT ${value}` : "" }),
  _buildDeviceInfo: async key => ({ DeviceID: state.registeredDevice, MachineID: "fixture-os-machine", PlatformCode: "IDE_PC", DevicePublicKey: key }),
  _doExchangeToken: async (url, body, config) => (await localRequest(url, { method: "POST", headers: { ...config.headers, "content-type": "application/json" }, body: JSON.stringify(body) })).json() };
const nativeCheckin = { productService: { providerCode: "cn" }, accountGeneration: 1, userInfo: account, mainICubeAuthManagementService: { getAuthUserInfo: async () => account },
  bootService: { getApi: async (_kind, path) => `https://api.trae.cn${path}` }, _buildRequestConfig: value => ({ headers: { Authorization: `Cloud-IDE-JWT ${value}` } }),
  _applyUgDeviceHeaders: headers => { headers["x-device-id"] = state.registeredDevice; }, assertCheckinLotteryRequest() {}, assertCheckinOperationIdentity() {}, _reportCommercialApiRequest() {},
  iCubeBaseTTNetService: { fetchWithHeaders: async input => { const response = await localRequest(input.url, { method: input.method, headers: { ...input.headers, "content-type": "application/json" }, body: JSON.stringify(input.data) }); return { status: response.status, data: await response.json() }; } } };
const status = () => t._requestCheckinCredits.call(nativeCheckin, "/trae/api/v2/ug/checkin_credits/status", "POST", "checkin_status");
async function check(name, operation) { await operation(); checks.push({ name, passed: true }); }
try {
  await check("Qoder current product builds native PKCE browser login without the old QoderWork redirect", async () => {
    const challenge = q.fUi(verifier), direct = q.mUi({ authBaseUrl: "https://qoder.cn", clientId: profile.clientId }, { challenge, nonce, machineId: "fixture-machine" });
    const url = new URL(direct); assert.equal(url.pathname, "/device/selectAccounts"); assert.equal(url.searchParams.get("client_id"), profile.clientId);
    assert.equal(url.searchParams.get("challenge"), crypto.createHash("sha256").update(verifier).digest("base64url")); assert.equal(url.searchParams.has("redirect_uri"), false);
    const browser = new URL(await q.PUi(direct, profile.bizVariant, false)); assert.equal(browser.pathname, "/users/sign-in"); assert.equal(browser.searchParams.get("biz_variant"), "qoder");
  });
  await check("Qoder native device poll returns independently owned fixture credentials", async () => {
    const result = await q.vUi({ http, openApiBaseUrl: "https://openapi.qoder.com.cn", signal: active.signal, verifier, nonce }); token = result.token; assert.equal(result.refresh_token, state.qRefresh);
  });
  await check("Qoder native refresh rotates access and refresh tokens without a Desktop process", async () => {
    const before = state.qRefresh, result = await q.oUi({ http, openApiBaseUrl: "https://openapi.qoder.com.cn", refreshToken: before, signal: active.signal }); assert.equal(result.kind, "refreshed"); assert.notEqual(result.refreshToken, before); token = result.token;
  });
  await check("Qoder native API transport refreshes one unauthorized read and preserves account context", async () => {
    state.oldGetUnauthorized = true; const before = requests.filter(row => row.path === "/api/v1/deviceToken/refresh").length;
    const response = await api("/sash/api/v1/me/campaigns"); assert.equal(response.status, 200); assert.equal(requests.filter(row => row.path === "/api/v1/deviceToken/refresh").length - before, 1);
    const body = await response.json(); assert.equal(body.data.campaigns[0].claimStatus, "CLAIMABLE");
  });
  await check("Qoder native API transport submits one fixture claim and reads back its outcome", async () => {
    assert.equal((await api("/sash/api/v1/me/campaigns/fixture-daily/claim", { method: "POST", body: "{}", headers: { "content-type": "application/json" } })).status, 200);
    assert.equal((await (await api("/sash/api/v1/me/campaigns")).json()).data.campaigns[0].claimStatus, "CLAIMED");
  });
  await check("Qoder native API transport never retries an unauthorized write", async () => {
    state.rejectedPost = true; const before = requests.length;
    assert.equal((await api("/sash/api/v1/me/campaigns/fixture-daily/claim", { method: "POST", body: "{}" })).status, 401); assert.equal(requests.length - before, 1); state.rejectedPost = false;
  });
  await check("Qoder unknown writes are resolved by reading, never replayed", async () => {
    state.lostClaim = true; const before = requests.filter(row => row.method === "POST" && row.path.endsWith("/claim")).length;
    await assert.rejects(() => api("/sash/api/v1/me/campaigns/fixture-daily/claim", { method: "POST", body: "{}" }));
    assert.equal((await (await api("/sash/api/v1/me/campaigns")).json()).data.campaigns[0].claimStatus, "CLAIMED");
    assert.equal(requests.filter(row => row.method === "POST" && row.path.endsWith("/claim")).length - before, 1);
  });
  await check("Qoder native API transport rejects another origin", async () => { await assert.rejects(() => api("https://example.com/")); });
  await check("TRAE native PKCE, P-256 key generation and renewal signature work without Electron", async () => {
    const pkce = t.xje(); assert.equal(pkce.codeChallenge, crypto.createHash("sha256").update(pkce.codeVerifier).digest("base64url"));
    const proof = t.Oje("POST", "/trae/api/v3/oauth/ExchangeToken", "ono9krqynydwx5", "fixture-refresh", nativeKeys.privateKeyPEM);
    const payload = ["POST", "/trae/api/v3/oauth/ExchangeToken", "ono9krqynydwx5", "fixture-refresh", String(proof.timestamp), proof.nonce].join("\n");
    assert(crypto.verify("sha256", Buffer.from(payload), nativeKeys.publicKeyPEM, Buffer.from(proof.signature, "base64")));
    assert(!crypto.verify("sha256", Buffer.from(payload + "changed"), nativeKeys.publicKeyPEM, Buffer.from(proof.signature, "base64")));
  });
  await check("TRAE native auth-code exchange builds the current HTTP request independently", async () => {
    const result = await t.exchangeTokenByAuthCode.call(nativeAuth, "https://api.trae.cn", "fixture-auth-code", verifier, nativeKeys); assert.equal(result.Result.Token, "fixture-trae-token");
  });
  await check("TRAE native refresh sends a device proof verified by the owned service", async () => {
    const result = await t.exchangeTokenByRefreshToken.call(nativeAuth, "https://api.trae.cn", "fixture-trae-refresh", "fixture-trae-token", nativeKeys); assert.equal(result.Result.RefreshToken, "fixture-trae-refresh");
  });
  await check("TRAE native status and claim use IDE req_source and read back the fixture result", async () => {
    assert.equal((await status()).data.checked_in, false);
    const claim = await t._requestCheckinCredits.call(nativeCheckin, "/trae/api/v2/ug/checkin_credits/claim", "POST", "checkin_claim", undefined, { generation: 1, userId: account.userId });
    assert.equal(claim.data.code, 0); assert.equal((await status()).data.checked_in, true);
  });
  await check("TRAE native requests reject a changed account before any submission", async () => {
    const before = requests.length;
    await assert.rejects(() => t._requestCheckinCredits.call(nativeCheckin, "/trae/api/v2/ug/checkin_credits/claim", "POST", "checkin_claim", undefined, { generation: 1, userId: "other-fixture-account" })); assert.equal(requests.length, before);
  });
  console.log(JSON.stringify({ status: "passed", scope: "Current vendor JavaScript executed with synthetic identities, injected platform metadata and an owned loopback HTTP service. No real login, claim, credential store, or Desktop process.",
    versions: { qoder: "0.6.9", trae: traeVersion }, profile, nativeSources,
    files: [{ path: archive, sha256: crypto.createHash("sha256").update(readFileSync(archive)).digest("hex") }, { path: traeFile, sha256: crypto.createHash("sha256").update(readFileSync(traeFile)).digest("hex") }],
    nativeDeviceMetadata: { qoder: "Separate runtime-info component; its real account/device acceptance was not run.", trae: "Registered AHA/device identity must be initialized and bound; a synthetic device was injected here." },
    checks, requests, realProviderRequests: 0, realCredentialsRead: false, desktopProcessesStarted: 0, liveAccountVerified: false }, null, 2));
} finally { active.abort(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
