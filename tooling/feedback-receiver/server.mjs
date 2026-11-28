import { createServer } from 'node:http'
import { isIP } from 'node:net'
import { createHmac, randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { DeliveryError, GitHubDelivery } from './github.mjs'
import { InputError, normalize, payloadHash, validId } from './payload.mjs'

export function createReceiver({ dbPath, github, rateSalt = randomBytes(32), clock = Date.now, perIpLimit = 5, dailyLimit = 100, maxPending = 1000, workerInterval = 15000, onEvent = () => {} }) {
  mkdirSync(dirname(resolve(dbPath)), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(dbPath)
  db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000")
  db.exec("CREATE TABLE IF NOT EXISTS feedback (id TEXT PRIMARY KEY, hash TEXT NOT NULL, payload TEXT, client TEXT NOT NULL, created_at INTEGER NOT NULL, state TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL, issue INTEGER, error TEXT) STRICT")
  db.exec("CREATE INDEX IF NOT EXISTS feedback_created ON feedback(created_at); CREATE INDEX IF NOT EXISTS feedback_client ON feedback(client, created_at); CREATE INDEX IF NOT EXISTS feedback_pending ON feedback(state, next_at)")
  const columns = db.prepare('PRAGMA table_info(feedback)').all().map(column => column.name)
  if (!columns.includes('progress')) db.exec('ALTER TABLE feedback ADD COLUMN progress TEXT')
  if (!columns.includes('progress_at')) db.exec('ALTER TABLE feedback ADD COLUMN progress_at INTEGER NOT NULL DEFAULT 0')
  db.prepare("UPDATE feedback SET state='uncertain', next_at=? WHERE state='submitting'").run(clock())
  const lookup = db.prepare('SELECT * FROM feedback WHERE id=?')
  let closed = false
  let active = null

  const state = row => ({ feedbackId: row.id, status: ['submitted', 'failed'].includes(row.state) ? row.state : 'pending', ...(row.progress ? JSON.parse(row.progress) : {}) })
  const progressRequests = new Map()
  const recordEvent = event => { try { onEvent(event) } catch {} }

  async function pump() {
    if (closed) return
    if (active) return active
    active = (async () => {
      const rows = db.prepare("SELECT * FROM feedback WHERE state IN ('pending','uncertain') AND next_at<=? ORDER BY created_at LIMIT 10").all(clock())
      for (const row of rows) {
        if (closed) break
        const uncertain = row.state === 'uncertain'
        if (!uncertain) db.prepare("UPDATE feedback SET state='submitting', attempts=attempts+1 WHERE id=?").run(row.id)
        try {
          const issue = uncertain ? await github.find(row.id, row.created_at) : await github.create(JSON.parse(row.payload))
          if (issue) {
            db.prepare("UPDATE feedback SET state='submitted', issue=?, payload=NULL, error=NULL WHERE id=?").run(issue, row.id)
            recordEvent({ event: 'submitted', feedbackId: row.id, issue })
          } else {
            db.prepare("UPDATE feedback SET next_at=? WHERE id=?").run(clock() + 900000, row.id)
            recordEvent({ event: 'awaiting_reconciliation', feedbackId: row.id })
          }
        } catch (error) {
          const confirmedNoWrite = error instanceof DeliveryError && !error.uncertain
          const nextState = uncertain || !confirmedNoWrite ? 'uncertain' : error.permanent ? 'failed' : 'pending'
          const code = /^github_[a-z0-9_]+$/.test(error.code ?? '') ? error.code : 'delivery_unavailable'
          const delay = Math.min(3600000, 60000 * 2 ** Math.min(row.attempts, 6))
          db.prepare("UPDATE feedback SET state=?, error=?, next_at=? WHERE id=?").run(nextState, code, clock() + delay, row.id)
          recordEvent({ event: 'delivery_deferred', feedbackId: row.id, state: nextState, code })
        }
      }
    })()
    try { await active } finally { active = null }
  }

  function clientHash(req) {
    const remote = req.socket.remoteAddress ?? ''
    const trustedProxy = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote)
    const header = req.headers['x-real-ip']
    const ip = trustedProxy && typeof header === 'string' && isIP(header) ? header : remote
    return createHmac('sha256', rateSalt).update(ip).digest('hex')
  }

  async function readBody(req) {
    if (Number(req.headers['content-length']) > 65536) throw new InputError(413, 'request_too_large')
    return new Promise((accept, reject) => {
      let bytes = 0
      let exceeded = false
      const chunks = []
      req.on('data', chunk => {
        bytes += chunk.length
        if (bytes > 65536) {
          if (!exceeded) reject(new InputError(413, 'request_too_large'))
          exceeded = true
          chunks.length = 0
        } else if (!exceeded) chunks.push(chunk)
      })
      req.on('end', () => {
        if (exceeded) return
        try { accept(JSON.parse(Buffer.concat(chunks).toString('utf8'))) } catch { reject(new InputError(400, 'invalid_json')) }
      })
      req.on('error', reject)
      req.on('aborted', () => reject(new InputError(400, 'request_aborted')))
    })
  }

  const server = createServer(async (req, res) => {
    const reply = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Connection: 'close' })
      res.end(JSON.stringify(body))
    }
    try {
      if (req.method === 'GET' && req.url === '/health') return reply(200, { ok: true })
      const statusMatch = /^\/api\/feedback\/([a-f0-9-]+)$/.exec(req.url ?? '')
      if (req.method === 'GET' && statusMatch && validId(statusMatch[1])) {
        const row = lookup.get(statusMatch[1])
        if (row?.state === 'submitted' && github.progress && clock() - row.progress_at > 60000) {
          let request = progressRequests.get(row.id)
          if (!request) {
            request = (async () => {
              try {
                const progress = await github.progress(row.issue, row.id)
                db.prepare('UPDATE feedback SET progress=?, progress_at=? WHERE id=?').run(JSON.stringify(progress), clock(), row.id)
              } catch { db.prepare('UPDATE feedback SET progress_at=? WHERE id=?').run(clock(), row.id) }
            })().finally(() => progressRequests.delete(row.id))
            progressRequests.set(row.id, request)
          }
          await request
          return reply(200, state(lookup.get(row.id)))
        }
        return row ? reply(200, state(row)) : reply(404, { error: 'not_found' })
      }
      if (req.url !== '/api/feedback' || req.method !== 'POST') return reply(404, { error: 'not_found' })
      if (req.headers.origin !== undefined) throw new InputError(403, 'browser_origin_not_allowed')
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) throw new InputError(415, 'json_required')
      const payload = normalize(await readBody(req))
      const hash = payloadHash(payload)
      const existing = lookup.get(payload.feedbackId)
      if (existing) {
        if (existing.hash !== hash) throw new InputError(409, 'feedback_id_conflict')
        return reply(existing.state === 'submitted' ? 200 : 202, state(existing))
      }
      const now = clock()
      const client = clientHash(req)
      const recent = db.prepare('SELECT COUNT(*) AS count FROM feedback WHERE client=? AND created_at>?').get(client, now - 3600000).count
      const daily = db.prepare('SELECT COUNT(*) AS count FROM feedback WHERE created_at>?').get(now - 86400000).count
      const pending = db.prepare("SELECT COUNT(*) AS count FROM feedback WHERE state!='submitted'").get().count
      if (recent >= perIpLimit || daily >= dailyLimit) throw new InputError(429, 'submission_limit')
      if (pending >= maxPending) throw new InputError(503, 'queue_full')
      db.prepare("INSERT INTO feedback (id,hash,payload,client,created_at,state,next_at) VALUES (?,?,?,?,?,'pending',?)").run(payload.feedbackId, hash, JSON.stringify(payload), client, now, now)
      reply(202, { feedbackId: payload.feedbackId, status: 'pending' })
      setImmediate(() => { void pump().catch(() => recordEvent({ event: 'queue_unavailable' })) })
    } catch (error) {
      if (!res.headersSent) reply(error instanceof InputError ? error.status : 503, { error: error instanceof InputError ? error.code : 'temporarily_unavailable' })
      req.resume()
    }
  })
  server.requestTimeout = 15000
  server.headersTimeout = 10000
  server.maxHeadersCount = 50
  const timer = workerInterval > 0 ? setInterval(() => { void pump().catch(() => recordEvent({ event: 'queue_unavailable' })) }, workerInterval).unref() : null
  return {
    server,
    pump,
    async close() {
      closed = true
      if (timer) clearInterval(timer)
      if (server.listening) await new Promise((accept, reject) => server.close(error => error ? reject(error) : accept()))
      if (active) await active
      await Promise.allSettled(progressRequests.values())
      db.close()
    },
  }
}

async function main() {
  process.umask(0o077)
  const github = new GitHubDelivery({
    appId: process.env.GITHUB_APP_ID,
    installationId: process.env.GITHUB_INSTALLATION_ID,
    privateKeyFile: process.env.GITHUB_PRIVATE_KEY_FILE,
    repository: process.env.GITHUB_REPOSITORY,
  })
  if (!process.env.FEEDBACK_RATE_SALT || process.env.FEEDBACK_RATE_SALT.length < 32) throw new Error('FEEDBACK_RATE_SALT must be configured')
  const receiver = createReceiver({
    github,
    dbPath: process.env.FEEDBACK_DB_PATH ?? '/var/lib/onosan-feedback/queue.db',
    rateSalt: process.env.FEEDBACK_RATE_SALT,
    onEvent: event => console.log(JSON.stringify(event)),
  })
  receiver.server.listen(Number(process.env.PORT ?? 4187), '127.0.0.1', () => {
    console.log(JSON.stringify({ event: 'listening', host: '127.0.0.1', port: receiver.server.address().port }))
  })
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => { void receiver.close().then(() => { process.exitCode = 0 }) })
  await receiver.pump()
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(() => { console.error('Feedback receiver startup failed; check the server configuration and GitHub connectivity.'); process.exitCode = 1 })
}
