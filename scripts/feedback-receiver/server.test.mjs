import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, generateKeyPairSync, verify } from 'node:crypto'
import { mkdtempSync, readdirSync, unlinkSync, rmdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { spawn } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { freePort } from '../release/desktop-verification.mjs'
import { createReceiver } from './server.mjs'
import { DeliveryError, GitHubDelivery } from './github.mjs'
import { formatIssue, normalize, issueMarker } from './payload.mjs'

const feedback = extra => ({ feedbackId: randomUUID(), product: 'onosan', appVersion: '3.1.0', description: '选中了 A，操作对象却变成 B。', ...extra })

async function fixture(t, github = { create: async () => 1, find: async () => null }, options = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'onosan-feedback-test-'))
  const dbPath = join(directory, 'queue.db')
  let now = Date.now()
  let receiver
  let url
  async function open() {
    receiver = createReceiver({ dbPath, github, clock: () => now, rateSalt: 'test-only-salt', workerInterval: 0, ...options })
    const safePort = await freePort()
    await new Promise(accept => receiver.server.listen(safePort, '127.0.0.1', accept))
    url = 'http://127.0.0.1:' + receiver.server.address().port
  }
  await open()
  t.after(async () => {
    await receiver.close()
    for (const name of readdirSync(directory)) {
      assert.ok(['queue.db', 'queue.db-wal', 'queue.db-shm'].includes(name))
      unlinkSync(join(directory, name))
    }
    rmdirSync(directory)
  })
  return {
    get receiver() { return receiver },
    dbPath,
    post: (payload, headers = {}) => fetch(url + '/api/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof payload === 'string' ? payload : JSON.stringify(payload) }),
    status: async id => (await fetch(url + '/api/feedback/' + id)).json(),
    async restart(beforeOpen) {
      await receiver.close()
      if (beforeOpen) beforeOpen(dbPath)
      await open()
    },
    advance: milliseconds => { now += milliseconds },
  }
}

test('credentials, user paths and unapproved diagnostic fields do not reach the issue; item aliases stay consistent', () => {
  const payload = normalize(feedback({
    description: 'password=do-not-send\nAuthorization: Bearer top-secret\nC:\\Users\\henry\\Documents\\report.txt\nhello@example.com',
    diagnostics: {
      memory: 'private preferences must not be collected',
      conversation: 'private conversation',
      logs: 'token="do-not-send"\nghp_abcdefghijklmnopqrstuvwxyz1234567890\n-----BEGIN PRIVATE KEY-----\nprivate-content\n-----END PRIVATE KEY-----',
      events: [
        { stage: 'selection', selectedItemIds: ['private-A'], title: 'private title' },
        { stage: 'tool', targetId: 'private-B' },
        { stage: 'write', itemId: 'private-A' },
      ],
    },
  }))
  const serialized = JSON.stringify(formatIssue(payload)).replaceAll('zhshenry/onosan_workbench', '[configured repository]')
  for (const secret of ['do-not-send', 'top-secret', 'henry', 'hello@example.com', 'ghp_', 'private-content', 'private preferences', 'private conversation', 'private title', 'private-A', 'private-B']) assert.ok(!serialized.includes(secret), secret)
  assert.deepEqual(payload.diagnostics.events.map(event => event.selectedItemIds?.[0] ?? event.targetId ?? event.itemId), ['item-1', 'item-2', 'item-1'])
})

test('a persisted feedback survives GitHub downtime and a receiver restart', async t => {
  let offline = true
  const deliveries = []
  const f = await fixture(t, {
    create: async payload => {
      if (offline) throw new DeliveryError('github_auth_unavailable')
      deliveries.push(payload)
      return 12
    },
    find: async () => null,
  })
  const payload = feedback()
  assert.equal((await f.post(payload)).status, 202)
  await f.receiver.pump()
  assert.equal((await f.status(payload.feedbackId)).status, 'pending')
  await f.restart()
  offline = false
  f.advance(61000)
  await f.receiver.pump()
  assert.equal((await f.status(payload.feedbackId)).status, 'submitted')
  assert.equal(deliveries.length, 1)
  const db = new DatabaseSync(f.dbPath)
  assert.equal(db.prepare('SELECT payload FROM feedback WHERE id=?').get(payload.feedbackId).payload, null)
  db.close()
})

test('concurrent repeats create one issue, while reusing an ID for different content returns 409', async t => {
  let writes = 0
  const f = await fixture(t, { create: async () => ++writes, find: async () => null })
  const payload = feedback()
  const responses = await Promise.all(Array.from({ length: 12 }, () => f.post(payload)))
  assert.ok(responses.every(response => [200, 202].includes(response.status)))
  await f.receiver.pump()
  assert.equal(writes, 1)
  assert.equal((await f.post({ ...payload, description: 'different content' })).status, 409)
  await f.restart()
  assert.equal((await f.post(payload)).status, 200)
  assert.equal(writes, 1)
})

test('an ambiguous GitHub write is reconciled after restart and never automatically written twice', async t => {
  let writes = 0
  let found = null
  const f = await fixture(t, {
    create: async () => { writes++; throw new DeliveryError('github_write_outcome_unknown', true) },
    find: async () => found,
  })
  const payload = feedback()
  await f.post(payload)
  await f.receiver.pump()
  f.advance(61000)
  await f.receiver.pump()
  assert.equal(writes, 1)
  assert.equal((await f.status(payload.feedbackId)).status, 'pending')
  await f.restart()
  found = 33
  f.advance(900001)
  await f.receiver.pump()
  assert.equal((await f.status(payload.feedbackId)).status, 'submitted')
  assert.equal(writes, 1)
})

test('a failure of unknown origin is not treated as proof that no issue was written', async t => {
  let writes = 0
  const f = await fixture(t, {
    create: async () => { writes++; throw new Error('unexpected failure after a write') },
    find: async () => null,
  })
  await f.post(feedback())
  await f.receiver.pump()
  f.advance(61000)
  await f.receiver.pump()
  assert.equal(writes, 1)
})

test('a process interrupted during submission resumes by checking GitHub rather than creating again', async t => {
  let writes = 0
  const f = await fixture(t, {
    create: async () => { writes++; throw new DeliveryError('github_auth_unavailable') },
    find: async () => 45,
  })
  const payload = feedback()
  await f.post(payload)
  await f.receiver.pump()
  await f.restart(path => {
    const db = new DatabaseSync(path)
    db.prepare("UPDATE feedback SET state='submitting' WHERE id=?").run(payload.feedbackId)
    db.close()
  })
  await f.receiver.pump()
  assert.equal((await f.status(payload.feedbackId)).status, 'submitted')
  assert.equal(writes, 1)
})

test('invalid, oversized and browser-origin requests are rejected before delivery', async t => {
  let writes = 0
  const f = await fixture(t, { create: async () => ++writes, find: async () => null })
  assert.equal((await f.post(feedback(), { Origin: 'https://unrelated.example' })).status, 403)
  assert.equal((await f.post(feedback(), { 'Content-Type': 'text/plain' })).status, 415)
  assert.equal((await f.post('{invalid')).status, 400)
  assert.equal((await f.post(feedback({ product: 'cmo' }))).status, 400)
  assert.equal((await f.post(feedback({ description: 'x'.repeat(70000) }))).status, 413)
  assert.equal((await f.post(feedback({ description: 'x'.repeat(4001) }))).status, 400)
  assert.equal((await f.post(feedback({ feedbackId: '../etc/passwd' }))).status, 400)
  assert.equal(writes, 0)
})

test('per-client and global daily limits survive submitted records; duplicate receipts remain available', async t => {
  const f = await fixture(t, undefined, { perIpLimit: 1, dailyLimit: 2 })
  const payload = feedback()
  assert.equal((await f.post(payload, { 'X-Real-IP': '203.0.113.1' })).status, 202)
  assert.equal((await f.post(feedback(), { 'X-Real-IP': '203.0.113.1' })).status, 429)
  assert.equal((await f.post(feedback(), { 'X-Real-IP': '203.0.113.2' })).status, 202)
  assert.equal((await f.post(feedback(), { 'X-Real-IP': '203.0.113.3' })).status, 429)
  assert.ok([200, 202].includes((await f.post(payload, { 'X-Real-IP': '203.0.113.1' })).status))
})

test('GitHub credentials are scoped to the selected repository and JWT signatures match the app key', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'onosan-feedback-key-test-'))
  const keyFile = join(directory, 'test.pem')
  const keys = generateKeyPairSync('rsa', { modulusLength: 2048 })
  writeFileSync(keyFile, keys.privateKey.export({ type: 'pkcs1', format: 'pem' }), { mode: 0o600 })
  t.after(() => { unlinkSync(keyFile); rmdirSync(directory) })
  const github = new GitHubDelivery({ appId: 123, installationId: 456, privateKeyFile: keyFile, repository: 'owner/feedback' })
  const jwt = github.jwt().split('.')
  assert.equal(JSON.parse(Buffer.from(jwt[1], 'base64url')).iss, '123')
  assert.equal(verify('RSA-SHA256', Buffer.from(jwt.slice(0, 2).join('.')), keys.publicKey, Buffer.from(jwt[2], 'base64url')), true)
  let tokenRequests = 0
  github.request = async (path, options) => {
    if (path.endsWith('/access_tokens')) {
      tokenRequests++
      assert.deepEqual(options.body, { repositories: ['feedback'], permissions: { issues: 'write' } })
      return Response.json({ token: 'fake-test-only', expires_at: new Date(Date.now() + 3600000).toISOString() }, { status: 201 })
    }
    if (path === '/repos/owner/feedback') return Response.json({ full_name: 'owner/feedback', private: true })
    if (path.includes('/labels/')) return Response.json({ name: decodeURIComponent(path.split('/labels/')[1]) })
    assert.equal(options.token, 'fake-test-only')
    assert.ok(options.body.body.includes(issueMarker(payload.feedbackId)))
    return Response.json({ number: 9 }, { status: 201 })
  }
  const payload = normalize(feedback())
  await github.checkAccess()
  assert.equal(await github.create(payload), 9)
  assert.equal(tokenRequests, 1)
  github.request = async path => path === '/repos/owner/feedback'
    ? Response.json({ full_name: 'owner/feedback', private: true })
    : Response.json({ message: 'upstream error' }, { status: 503 })
  await assert.rejects(github.create(payload), error => error.uncertain === true)
  github.request = async path => path === '/repos/owner/feedback'
    ? Response.json({ full_name: 'owner/feedback', private: true })
    : Response.json({ message: 'rate limit' }, { status: 429 })
  await assert.rejects(github.create(payload), error => error.uncertain === false && error.permanent === false)
  let publicWrites = 0
  github.request = async (path, options) => {
    if (options.method === 'POST') publicWrites++
    return Response.json({ full_name: 'owner/feedback', private: false })
  }
  await assert.rejects(github.create(payload), error => error.code === 'github_private_repository_required' && error.permanent === true && error.uncertain === false)
  assert.equal(publicWrites, 0)
})

test('AI Bot and all existing products receive a server-controlled full product label; destination input is ignored', () => {
  for (const product of ['ai_bot', 'onosan_workbench', 'cmo_workbench', 'echobuddy']) {
    const issue = formatIssue(normalize(feedback({ product, repository: 'attacker/public', labels: ['product:other'] })))
    assert.deepEqual(issue.labels, ['product:' + product, 'status:received'])
    assert.ok(!JSON.stringify(issue).includes('attacker'))
  }
  assert.deepEqual(formatIssue(normalize(feedback())).labels, ['product:onosan_workbench', 'status:received'])
  assert.throws(() => normalize(feedback({ product: '__proto__' })))
})

test('progress comes from explicit issue labels; closed alone never means a released fix', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'feedback-progress-'))
  const key = join(directory, 'test.pem')
  writeFileSync(key, generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' }))
  t.after(() => { unlinkSync(key); rmdirSync(directory) })
  const github = new GitHubDelivery({ appId: 1, installationId: 2, privateKeyFile: key, repository: 'owner/feedback' })
  github.checkAccess = async () => ({ private: true })
  github.accessToken = async () => 'fake'
  const payload = feedback()
  let labels = []
  github.request = async () => Response.json({ state: 'closed', body: issueMarker(payload.feedbackId), labels: labels.map(name => ({ name })) })
  assert.deepEqual(await github.progress(1, payload.feedbackId), { progress: 'closed' })
  labels = ['status:resolved']
  assert.deepEqual(await github.progress(1, payload.feedbackId), { progress: 'closed' })
  labels.push('fixed-in:v3.1.1')
  assert.deepEqual(await github.progress(1, payload.feedbackId), { progress: 'resolved', fixVersion: 'v3.1.1' })
})

test('the real service entrypoint still accepts and persists feedback while GitHub is offline', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'onosan-feedback-offline-test-'))
  const keyFile = join(directory, 'test.pem')
  const mockFile = join(directory, 'offline.mjs')
  const dbPath = join(directory, 'queue.db')
  const keys = generateKeyPairSync('rsa', { modulusLength: 2048 })
  writeFileSync(keyFile, keys.privateKey.export({ type: 'pkcs1', format: 'pem' }), { mode: 0o600 })
  writeFileSync(mockFile, "globalThis.fetch = async () => { throw new Error('simulated offline') }\n")
  const child = spawn(process.execPath, ['--import', pathToFileURL(mockFile).href, fileURLToPath(new URL('./server.mjs', import.meta.url))], {
    env: { ...process.env, GITHUB_APP_ID: '123', GITHUB_INSTALLATION_ID: '456', GITHUB_REPOSITORY: 'owner/feedback', GITHUB_PRIVATE_KEY_FILE: keyFile, FEEDBACK_DB_PATH: dbPath, FEEDBACK_RATE_SALT: 'test-only-salt-longer-than-thirty-two', PORT: String(await freePort()) },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  t.after(async () => {
    if (child.exitCode === null) {
      const ended = new Promise(accept => child.once('exit', accept))
      child.kill()
      await ended
    }
    for (const name of readdirSync(directory)) {
      assert.ok(['test.pem', 'offline.mjs', 'queue.db', 'queue.db-wal', 'queue.db-shm'].includes(name))
      unlinkSync(join(directory, name))
    }
    rmdirSync(directory)
  })
  const port = await new Promise((accept, reject) => {
    const timer = setTimeout(() => reject(new Error('Service failed to listen while GitHub was offline')), 5000)
    let output = ''
    child.once('error', error => { clearTimeout(timer); reject(error) })
    child.once('exit', () => { clearTimeout(timer); reject(new Error('Service exited before it could accept offline feedback')) })
    child.stdout.on('data', chunk => {
      output += chunk
      for (const line of output.split('\n').filter(Boolean)) {
        let event
        try { event = JSON.parse(line) } catch { continue }
        if (event.event === 'listening') { clearTimeout(timer); accept(event.port) }
      }
    })
  })
  const payload = feedback()
  const response = await fetch('http://127.0.0.1:' + port + '/api/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
  assert.equal(response.status, 202)
  const receipt = await fetch('http://127.0.0.1:' + port + '/api/feedback/' + payload.feedbackId)
  assert.equal((await receipt.json()).status, 'pending')
  const db = new DatabaseSync(dbPath, { readOnly: true })
  assert.equal(db.prepare('SELECT id FROM feedback WHERE id=?').get(payload.feedbackId).id, payload.feedbackId)
  db.close()
})
