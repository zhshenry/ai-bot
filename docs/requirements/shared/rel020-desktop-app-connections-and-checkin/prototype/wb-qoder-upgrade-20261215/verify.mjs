import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import vm from 'node:vm';
import { performance } from 'node:perf_hooks';
import asar from '../../../../../../node_modules/.pnpm/node_modules/@electron/asar/lib/asar.js';
import { WORKBUDDY_RENDERER } from '../../../../../../server/desktop-apps/workbuddy-renderer.ts';
import { QODER_RENDERER } from '../../../../../../server/desktop-apps/qoder-renderer.ts';

const results = [];
for (const entry of [
  { app: 'workbuddy', version: '5.12.2', directory: 'WorkBuddy/versions/5.12.2', preload: 'preload/index.js' },
  { app: 'workbuddy', version: '5.12.3', directory: 'WorkBuddy/versions/5.12.3', preload: 'preload/index.js' },
  { app: 'workbuddy', version: '5.13.1', directory: 'WorkBuddy/versions/5.13.1', preload: 'preload/index.js' },
  { app: 'qoder', version: '0.6.9', directory: 'Qoder CN/.qoder-versions/0.6.9', preload: 'out/preload/index.cjs' },
]) {
  const archive = path.join(process.env.LOCALAPPDATA, 'Programs', entry.directory, 'resources/app.asar');
  const preload = asar.extractFile(archive, entry.preload.replaceAll('/', path.sep));
  const pkg = JSON.parse(asar.extractFile(archive, 'package.json').toString());
  assert.equal(pkg.version, entry.version);
  const nativeCalls = [], timers = new Set(), exposed = {};
  let signedIn = true;
  const session = { sessionId: 'native-fixture', userId: 'fixture-user', cwd: 'C:/fixture', status: 'completed', isProcessing: false, config: { model: 'fixture-model' } };
  const ipc = {
    on() { return ipc; }, once() { return ipc; }, removeListener() {}, send() {},
    sendSync(channel) { return channel === 'host-platform:get-sync' ? { platform: 'win32', arch: 'x64', hostArch: 'x64', appVersion: entry.version } : channel === 'app:getOpenUrlRendererGeneration' ? 0 : undefined; },
    async invoke(channel, ...args) {
      if (channel === '__bootstrap') return {};
      if (channel === 'wb:invoke') {
        const [method] = args; nativeCalls.push(method);
        if (method === 'auth:getAccount') return signedIn ? { uid: 'fixture-user' } : null;
        if (method === 'session:get') return session;
        throw Error('Unexpected WorkBuddy native write: ' + method);
      }
      if (channel === 'app:get-platform-info') return { application: { version: entry.version } };
      if (channel === 'auth:get-state') return signedIn ? { status: 'signed-in', user: { id: 'fixture-user' } } : { status: 'signed-out' };
      if (channel === 'application:invoke') {
        const input = args[0]; nativeCalls.push(input.method);
        if (input.method === 'system.describe') return { ok: true, value: { endpointId: 'fixture-local', productId: 'qoder-cn' } };
        if (input.method === 'chatSessions.list') return { ok: true, value: { items: [], nextCursor: null } };
        throw Error('Unexpected Qoder native write: ' + input.method);
      }
    },
  };
  const page = { addEventListener() {}, removeEventListener() {}, location: { href: entry.app === 'workbuddy' ? 'file:///fixture/renderer/index.html' : 'qoder-cn-app://renderer/index.html', search: '' } };
  page.top = page;
  const context = vm.createContext({
    URL, URLSearchParams, TextEncoder, TextDecoder, performance, crypto: { randomUUID },
    console: { log() {}, info() {}, warn() {}, error() {} },
    setTimeout(fn, ms) { const timer = setTimeout(fn, ms); timers.add(timer); timer.unref(); return timer; }, clearTimeout, setInterval: () => 0, clearInterval() {},
    process: { isMainFrame: true, platform: 'win32', arch: 'x64', type: 'renderer', env: { NODE_ENV: 'production' }, argv: [], versions: { electron: '42.0.0' } },
    window: page, location: page.location, document: { addEventListener() {} }, module: { exports: {} }, exports: {},
    require(name) {
      assert.equal(name, 'electron', 'Native preload must not read real user files or import another module.');
      return { contextBridge: { exposeInMainWorld(name, value) { exposed[name] = value; context[name] = value; } }, ipcRenderer: ipc, webUtils: {} };
    },
    fetch() { throw Error('Native verification must not access a provider.'); },
  });
  try {
    vm.runInContext(preload.toString(), context, { timeout: 2000 });
    const render = vm.runInContext('(' + (entry.app === 'workbuddy' ? WORKBUDDY_RENDERER : QODER_RENDERER) + ')', context);
    const call = operation => render({ operation, account: 'fixture-user', version: entry.version, key: 'fixture-owned', args: { sessionId: session.sessionId, project: session.cwd } });
    const identity = await call('probe');
    assert.equal(identity.account, 'fixture-user'); assert.equal(identity.version, entry.version);
    if (entry.app === 'workbuddy') {
      const view = await call('inspect'); assert.equal(view.sessionId, session.sessionId); assert.equal(view.model, 'fixture-model');
      context.__wbEventBridge = undefined;
      await assert.rejects(call('probe'), /AIBOT_WORKBUDDY_protocol/);
      context.__wbEventBridge = exposed.__wbEventBridge;
    } else {
      const list = await call('list'); assert.equal(list.threads.length, 0);
      context.qoderDesktop = { ...exposed.qoderDesktop, applicationInvoke: undefined };
      await assert.rejects(call('probe'), /AIBOT_PEER_protocol/);
      context.qoderDesktop = exposed.qoderDesktop;
    }
    signedIn = false;
    await assert.rejects(call('probe'), entry.app === 'workbuddy' ? /AIBOT_WORKBUDDY_login/ : /AIBOT_PEER_login/);
    assert(nativeCalls.every(name => ['auth:getAccount', 'session:get', 'system.describe', 'chatSessions.list'].includes(name)));
    results.push({ app: entry.app, version: entry.version, preloadSha256: createHash('sha256').update(preload).digest('hex'), checks: ['native-preload-probe', 'read-only-operation', 'missing-interface', 'sign-out'], nativeCalls });
  } finally { for (const timer of timers) clearTimeout(timer); }
}
console.log(JSON.stringify({ status: 'passed', results, providerRequests: 0, realAccountUsed: false, nativePreloadFilesChanged: false }, null, 2));
