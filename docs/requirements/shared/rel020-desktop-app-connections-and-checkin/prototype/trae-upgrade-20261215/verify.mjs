import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";

const root = process.cwd(), require = createRequire(join(root, "package.json"));
const acorn = require("./node_modules/.pnpm/node_modules/acorn"), { transformSync } = require("esbuild");
const app = join(process.env.LOCALAPPDATA, "Programs/Trae CN/resources/app");
const product = JSON.parse(readFileSync(join(app, "product.json"), "utf8"));
assert.equal(product.appVersion, "3.4.33");
const file = join(app, "node_modules/@byted-icube/ai-modules-chat/dist/index.mjs"), source = readFileSync(file, "utf8");
const parsed = acorn.parseExpressionAt(source, source.indexOf("p={") + 2, { ecmaVersion: "latest", sourceType: "module" });
const table = new Map((parsed.expressions?.[0] ?? parsed).properties.map(node => [String(node.key.value), node]));
const factorySource = node => source.slice(node.value.start, node.value.end);
function exportMap(node) {
  for (const statement of node.value.body.body) {
    const expressions = statement.expression?.expressions ?? [statement.expression];
    for (const expression of expressions) {
      if (expression?.type === "CallExpression" && expression.callee.property?.name === "d" && expression.arguments[1]?.type === "ObjectExpression") return expression.arguments[1].properties;
    }
  }
  return [];
}
const named = (node, field) => exportMap(node).find(entry => (entry.key.name ?? entry.key.value) === field);
const coreEntries = [...table].filter(([, node]) => named(node, "chatSessionService"));
const storeEntries = [...table].filter(([, node]) => ["userStore", "sessionStore", "streamStore", "streamDomainService"].every(field => named(node, field)));
assert.equal(coreEntries.length, 1); assert.equal(storeEntries.length, 1);
const nativeFactoryHashes = [], leaves = new Map();
const define = (target, fields) => { for (const [key, getter] of Object.entries(fields)) Object.defineProperty(target, key, { enumerable: true, get: getter }); };
function leaf(id) {
  if (leaves.has(id)) return leaves.get(id);
  const node = table.get(id); assert(node, "Native export dependency missing");
  const exports = {}, loader = Object.assign(() => { throw new Error("Unexpected native dependency execution"); }, { d: define });
  const code = `function${factorySource(node)}`, factory = runInNewContext(`(${code})`, {}, { timeout: 2000 });
  factory({ exports }, exports, loader); leaves.set(id, exports);
  nativeFactoryHashes.push({ id, sha256: createHash("sha256").update(code).digest("hex"), executed: true });
  return exports;
}
function namespace(node, fields) {
  const result = {};
  for (const field of fields) {
    const entry = named(node, field), expression = entry.value.body;
    assert.equal(expression.type, "MemberExpression");
    const alias = expression.object.name;
    const binding = node.value.body.body.flatMap(statement => statement.declarations ?? []).find(value => value.id.name === alias);
    assert.equal(binding?.init?.type, "CallExpression");
    const target = leaf(String(binding.init.arguments[0].value));
    const getter = runInNewContext(`(${source.slice(entry.value.start, entry.value.end)})`, { [alias]: target });
    Object.defineProperty(result, field, { enumerable: true, get: getter });
  }
  return result;
}
const [coreId, coreNode] = coreEntries[0], [storesId, storesNode] = storeEntries[0];
const coreExports = namespace(coreNode, ["chatSessionService"]);
const storeExports = namespace(storesNode, ["userStore", "sessionStore", "streamStore", "streamDomainService"]);
const modules = { [coreId]: runInNewContext(`(function${factorySource(coreNode)})`), [storesId]: runInNewContext(`(function${factorySource(storesNode)})`) };
for (const [id, node] of [...coreEntries, ...storeEntries]) nativeFactoryHashes.push({ id, sha256: createHash("sha256").update(factorySource(node)).digest("hex"), executed: false });
const requested = [], loader = Object.assign(id => { requested.push(String(id)); if (String(id) === coreId) return coreExports; if (String(id) === storesId) return storeExports; throw new Error("Unselected native module"); }, { m: modules });
let account = "fixture-owner", writes = 0, latest = "original-user";
const row = { chat_session_id: "fixture-chat", user_id: account, env: "local", title: "Original", workspace_path: "C:\\fixture-project", status: "finished" };
const core = { chatApi: { listSessions: async () => ({ code: 0, data: { items: [row], next_page_token: "next" } }), getSession: async () => ({ code: 0, data: row }), getMessages: async () => ({ code: 0, data: { items: [{ message_id: latest, role: "user", content: "Fixture history" }], next_page_token: "older" } }), stopSession: async () => { writes++; return { code: 0 }; } },
  projectApi: { listProjects: async () => ({ code: 0, data: { items: [{ project_id: "fixture-project", workspace_folders: [row.workspace_path] }] } }) },
  refreshSession: async () => {}, readModelSelection: () => ({ modelName: "original-fixture-model" }), createSession: async () => { writes++; return "new-fixture-chat"; },
  sendMessage: async value => { assert.equal(value.userMessage.sessionId, row.chat_session_id); assert.equal(value.modelOverride, undefined); writes++; latest = "new-fixture-user"; return { userMessageId: latest }; },
  renameSession: async (_id, title) => { writes++; row.title = title; return true; }, deleteSession: async () => { writes++; return true; } };
const stream = { createUserMessage: value => ({ ...value, messageId: "fixture-user" }) };
const storeContext = { user: { currentUser: { get: () => ({ userId: account, token: "fixture-secret" }) } }, session: { sessionById: { get: () => ({ mode: "code", env: "local", status: "finished" }) } }, stream: { contextBySessionId: { get: () => undefined } } };
const page = { URL, Intl, Date, location: { href: pathToFileURL(join(app, "out/vs/code/electron-browser/workbench/workbench.html")).href },
  vscode: { ipcRenderer: { invoke: async () => { throw new Error("Unexpected native IPC"); } }, context: { configuration: () => ({ product: { appVersion: product.appVersion }, workspace: { uri: { scheme: "file", path: "/C:/fixture-project" } } }) } }, fixtureNative: { __webpack_require__: loader } };
const { TRAE_RENDERER } = await import(pathToFileURL(join(root, "server/desktop-apps/trae-renderer.ts")).href);
const renderer = runInNewContext(`(${TRAE_RENDERER.replace("await load(nativeUrl.href)", "root.fixtureNative")})`, page);
const input = (operation, args = {}) => ({ operation, args: { sessionId: row.chat_session_id, project: row.workspace_path, jobId: "fixture-job", ...args }, key: "fixture-key", version: product.appVersion, account: "fixture-owner" });
const checks = [];
const ideFile = join(app, "out/vs/workbench/workbench.desktop.main.solo-lite-slim.js"), ideSource = readFileSync(ideFile, "utf8");
assert(ideSource.includes("workbench.action.newIDEWindow"));
assert(/export\s*\{[^}]*\bicubeStore\b/.test(ideSource)); assert(/export\s*\{[^}]*\bcreateDecorator\b/.test(ideSource));
const workbenchSource = readFileSync(join(app, "out/vs/workbench/workbench.desktop.main.js"), "utf8");
assert(workbenchSource.includes(".context.configuration()") && workbenchSource.includes(".product"));
checks.push("The current native IDE command exports and sandbox product configuration are present");
await assert.rejects(() => renderer(input("probe")), /SDK not initialized/); checks.push("Uninitialized current vendor services are not treated as a connected account");
const coreLeaf = [...leaves.values()].find(value => Object.values(value).some(item => typeof item === "function" && /\.chatSession\b/.test(String(item))));
const coreInit = Object.values(coreLeaf).find(item => typeof item === "function" && /\.chatSession\b/.test(String(item)));
coreInit({ chatSession: core, stream });
const storeLeaf = [...leaves.values()].find(value => Object.values(value).some(item => typeof item === "function" && /\.user\b/.test(String(item)) && /\.session\b/.test(String(item))));
const storeInit = Object.values(storeLeaf).find(item => typeof item === "function" && /\.user\b/.test(String(item)) && /\.session\b/.test(String(item)));
storeInit(storeContext);
assert.deepEqual(JSON.parse(JSON.stringify(await renderer(input("probe")))), { account: "fixture-owner", version: "3.4.33" });
assert.deepEqual(requested, [coreId, storesId]); checks.push("The current native export getters and initialized service/store proxies connect without legacy numeric IDs");
const list = await renderer(input("list")), history = await renderer(input("read"));
assert.equal(list.threads[0].id, row.chat_session_id); assert.equal(history.messages[0].text, "Fixture history"); assert.equal(history.nextCursor, "older");
assert(!JSON.stringify([list, history]).includes("fixture-secret")); checks.push("Reads preserve native IDs, pagination and account redaction through the current vendor proxies");
assert.equal((await renderer(input("create"))).sessionId, "new-fixture-chat");
assert.equal((await renderer(input("start", { message: "Fixture only" }))).turnId, "new-fixture-user");
assert.equal((await renderer(input("cancel"))).requested, true);
assert.equal((await renderer(input("rename", { title: "Fixture title" }))).title, "Fixture title");
assert.equal((await renderer(input("delete"))).deleted, true); checks.push("Synthetic create, continue, exact stop, rename and delete use the current native service bindings");
const before = writes; account = "other-fixture-owner"; await assert.rejects(() => renderer(input("list")), /AIBOT_PEER_account/); assert.equal(writes, before); checks.push("Account drift prevents further native work");
const baseline = execFileSync("git", ["show", "HEAD:server/desktop-apps/trae-renderer.ts"], { encoding: "utf8" });
const compiled = transformSync(baseline, { loader: "ts", format: "cjs" }).code, mod = { exports: {} };
runInNewContext(compiled, { module: mod, exports: mod.exports });
const old = runInNewContext(`(${mod.exports.TRAE_RENDERER.replace("await load(nativeUrl.href)", "root.fixtureNative")})`, page);
await assert.rejects(() => old(input("probe")), /TRAE native protocol or account changed/); checks.push("The frozen pre-fix renderer reproduces the 3.4.33 rejection");
console.log(JSON.stringify({ status: "passed", version: product.appVersion, nativeFile: file, nativeFileSha256: createHash("sha256").update(source).digest("hex"), nativeModuleCount: table.size,
  selectedNamespaces: { core: coreId, stores: storesId }, nativeFactoryHashes, checks, syntheticWrites: writes,
  scope: "Current vendor export expressions and initialization proxies executed with synthetic services. Full vendor initialization, provider accounts and actual Desktop behavior were not executed.",
  realCredentialsRead: false, realProviderRequests: 0, desktopProcessesStarted: 0 }, null, 2));
