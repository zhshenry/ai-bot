import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createReceiver } from './server.mjs'
import { DeliveryError, GitHubDelivery } from './github.mjs'
import { feedbackImageForm, readFeedbackPackage } from './package.mjs'
import { validateImages, imageMarker } from './images.mjs'
import { issueMarker } from './payload.mjs'
import { FeedbackService } from '../../electron/feedback-service.mjs'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const picture = () => ({ name: '01.png', type: 'image/png', data: png })
const payload = () => ({ product: 'ai_bot', appVersion: 'test', description: 'Synthetic image feedback', feedbackId: randomUUID() })
async function fixture(t, github = { create: async () => 10, find: async () => null }, options = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'ai-bot-image-server-'))
  let now = Date.now()
  const receiver = createReceiver({ dbPath: join(directory, 'queue.db'), github, workerInterval: 0, clock: () => now, ...options })
  await new Promise((resolve, reject) => { receiver.server.once('error', reject); receiver.server.listen(0, '127.0.0.1', resolve) })
  const origin = 'http://127.0.0.1:' + receiver.server.address().port
  t.after(async () => { await receiver.close(); rmSync(directory, { recursive: true, force: true }) })
  return { receiver, directory, origin, advance: value => { now += value },
    post: (data, images = [picture()]) => fetch(origin + '/api/feedback/with-images', { method: 'POST', body: feedbackImageForm(data, images) }),
    text: data => fetch(origin + '/api/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }),
    status: async id => (await fetch(origin + '/api/feedback/' + id)).json() }
}
test('file signatures, safe names and duplicate filenames are checked independently of MIME', () => {
  assert.throws(() => validateImages([{ ...picture(), data: Buffer.from('<svg/>') }]))
  assert.throws(() => validateImages([{ ...picture(), name: '../01.png' }]))
  assert.throws(() => validateImages([{ ...picture(), type: 'image/jpeg' }]))
  assert.throws(() => validateImages([picture(), picture()]))
  assert.throws(() => validateImages([{ ...picture(), data: Buffer.alloc(5 * 1024 * 1024 + 1) }]))
})
test('same text and same images reuse one Issue, while changed images conflict', async t => {
  let count = 0
  const f = await fixture(t, { create: async () => { count++; return 10 }, find: async () => null })
  const data = payload()
  assert.equal((await f.post(data)).status, 202)
  await f.receiver.pump()
  const first = await f.status(data.feedbackId)
  assert.equal((await f.post(data)).status, 200)
  assert.equal((await f.status(data.feedbackId)).images.expiresAt, first.images.expiresAt)
  assert.equal((await f.post(data, [{ ...picture(), data: Buffer.concat([png, Buffer.from('changed')]) }])).status, 409)
  assert.equal(count, 1)
})
test('adding images to an existing text issue never recreates the issue', async t => {
  let creates = 0, patches = 0
  const f = await fixture(t, { create: async () => { creates++; return 10 }, find: async () => null, attachImages: async (_number, id, body) => { patches++; assert.ok(body.includes(imageMarker(id))) } })
  const data = payload()
  await f.text(data); await f.receiver.pump()
  await f.post(data); await f.receiver.pump()
  assert.equal(creates, 1); assert.equal(patches, 1)
  assert.equal((await f.status(data.feedbackId)).images.status, 'submitted')
})
test('image forwarding failures retain a submitted text receipt and the original bytes', async t => {
  let unavailable = true, creates = 0, patches = 0
  const f = await fixture(t, { create: async () => { creates++; return 10 }, find: async () => null, attachImages: async () => { patches++; if (unavailable) throw new DeliveryError('github_images_unavailable', false, true) } })
  const data = payload(); await f.text(data); await f.receiver.pump(); await f.post(data); await f.receiver.pump()
  const result = await f.status(data.feedbackId)
  assert.equal(result.status, 'submitted'); assert.equal(result.images.status, 'failed')
  unavailable = false
  await f.post(data); await f.receiver.pump()
  const retried = await f.status(data.feedbackId)
  assert.equal(retried.images.status, 'submitted'); assert.equal(retried.images.expiresAt, result.images.expiresAt)
  assert.equal(creates, 1); assert.equal(patches, 2)
})
test('storage quota rejects a new image submission without accepting only the text', async t => {
  const f = await fixture(t, undefined, { imageOptions: { maxBytes: png.length - 1 } })
  const data = payload()
  assert.equal((await f.post(data)).status, 507)
  assert.equal((await fetch(f.origin + '/api/feedback/' + data.feedbackId)).status, 404)
})
test('unknown GitHub write outcomes reconcile the original issue before attaching images', async t => {
  let writes = 0, patches = 0
  const f = await fixture(t, { create: async () => { writes++; throw new DeliveryError('github_write_outcome_unknown', true) }, find: async () => 10, attachImages: async () => { patches++ } })
  const data = payload(); await f.post(data); await f.receiver.pump()
  f.advance(120000); await f.receiver.pump()
  assert.equal(writes, 1); assert.equal(patches, 1)
  assert.equal((await f.status(data.feedbackId)).images.status, 'submitted')
})
test('original ZIP packages round-trip and corrupt, truncated or conflicting entries are rejected', async t => {
  const f = await fixture(t), service = new FeedbackService(join(f.directory, 'client'), 'ai_bot', 'test')
  const record = service.prepare('Synthetic', 'test', [{ name: 'shot.png', source: 'file', data: png }])
  const file = service.packageFile(record.payload.feedbackId)
  const checked = readFeedbackPackage(file.data)
  assert.equal(checked.payload.feedbackId, record.payload.feedbackId)
  assert.deepEqual(checked.images[0].data, png)
  const damaged = Buffer.from(file.data); damaged[60] ^= 1
  assert.throws(() => readFeedbackPackage(damaged))
  assert.throws(() => readFeedbackPackage(file.data.subarray(0, file.data.length - 1)))
  assert.equal(readFeedbackPackage(Buffer.from(service.payload(record.payload.feedbackId))).images.length, 0)
})
test('GitHub image updates validate the original marker and are idempotent after an ambiguous patch', async () => {
  const id = randomUUID(), delivery = Object.create(GitHubDelivery.prototype)
  delivery.repository = 'fixture/private'; delivery.checkAccess = async () => {}; delivery.accessToken = async () => 'fixture'
  let body = issueMarker(id), patches = 0
  delivery.request = async (_path, options) => {
    if (options.method === 'PATCH') { patches++; body = options.body.body; return Response.json({}) }
    return Response.json({ body })
  }
  await delivery.attachImages(10, id, imageMarker(id))
  await delivery.attachImages(10, id, imageMarker(id))
  assert.equal(patches, 1)
  body = 'different issue'
  await assert.rejects(delivery.attachImages(11, id, imageMarker(id)))
})
