import { createHash, randomBytes } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { InputError } from './payload.mjs'

export const uploadBytes = 27 * 1024 * 1024
export const imageBytes = 5 * 1024 * 1024
export const imageRetention = 30 * 86400000

export function validateImages(images) {
  if (!Array.isArray(images) || !images.length || images.length > 5) throw new InputError(400, 'invalid_image_count')
  const names = new Set()
  return images.map(image => {
    if (!image || typeof image.name !== 'string' || !/^0[1-5]\.(png|jpg|webp|gif)$/.test(image.name) || names.has(image.name)) throw new InputError(400, 'invalid_image_name')
    names.add(image.name)
    const data = image.data
    if (!Buffer.isBuffer(data) || !data.length || data.length > imageBytes) throw new InputError(413, 'invalid_image_size')
    const type = data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? 'image/png'
      : data.length >= 3 && data[0] === 255 && data[1] === 216 && data[2] === 255 ? 'image/jpeg'
        : ['GIF89a', 'GIF87a'].includes(data.toString('ascii', 0, 6)) ? 'image/gif'
          : data.length >= 12 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp' : undefined
    const extension = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }[type]
    if (!type || image.type !== type || !image.name.endsWith('.' + extension)) throw new InputError(400, 'invalid_image_type')
    return { name: image.name, type, bytes: data.length, hash: createHash('sha256').update(data).digest('hex'), data }
  }).sort((a, b) => a.name.localeCompare(b.name))
}

export async function readImageForm(body, type) {
  let form
  try { form = await new Request('http://localhost/', { method: 'POST', headers: { 'Content-Type': type }, body }).formData() }
  catch { throw new InputError(400, 'invalid_image_form') }
  const metadata = form.getAll('feedback'), fields = [...form.entries()]
  if (metadata.length !== 1 || typeof metadata[0] !== 'string' || Buffer.byteLength(metadata[0]) > 65536 || fields.some(([key]) => !['feedback', 'images'].includes(key))) throw new InputError(400, 'invalid_image_form')
  let payload
  try { payload = JSON.parse(metadata[0]) } catch { throw new InputError(400, 'invalid_json') }
  const files = form.getAll('images')
  if (!files.length || files.length > 5 || files.some(file => typeof file === 'string')) throw new InputError(400, 'invalid_image_count')
  if (files.some(file => file.size > imageBytes)) throw new InputError(413, 'invalid_image_size')
  const images = []
  for (const file of files) images.push({ name: file.name, type: file.type, data: Buffer.from(await file.arrayBuffer()) })
  return { payload, images: validateImages(images) }
}

export function imageHash(images) {
  return createHash('sha256').update(JSON.stringify(images.map(({ name, type, bytes, hash }) => ({ name, type, bytes, hash })))).digest('hex')
}
export const imageMarker = id => '<!-- ai-bot-feedback-images:' + id + ' -->'
export function imageSection(id, images, expiresAt, origin) {
  return [imageMarker(id), '## 图片附件', '', '服务器图片保留至 ' + new Date(expiresAt).toISOString() + '，到期自动清理。',
    ...images.flatMap(image => ['', '![' + image.name + '](' + origin + '/api/feedback/images/' + image.token + '/' + image.name + ')'])].join('\n')
}

export class FeedbackImages {
  constructor(db, directory, { clock = Date.now, retention = imageRetention, maxBytes = 1024 * 1024 * 1024 } = {}) {
    this.db = db
    this.directory = directory
    this.clock = clock
    this.retention = retention
    this.maxBytes = maxBytes
    const columns = new Set(db.prepare('PRAGMA table_info(feedback)').all().map(column => column.name))
    for (const [name, type] of [['image_hash', 'TEXT'], ['image_count', 'INTEGER NOT NULL DEFAULT 0'], ['image_state', 'TEXT'], ['image_expires_at', 'INTEGER'], ['image_next_at', 'INTEGER NOT NULL DEFAULT 0']]) {
      if (!columns.has(name)) db.exec('ALTER TABLE feedback ADD COLUMN ' + name + ' ' + type)
    }
    db.exec('CREATE TABLE IF NOT EXISTS feedback_images (token TEXT PRIMARY KEY, feedback_id TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL, bytes INTEGER NOT NULL, hash TEXT NOT NULL, expires_at INTEGER NOT NULL) STRICT')
    db.exec('CREATE INDEX IF NOT EXISTS feedback_images_id ON feedback_images(feedback_id); CREATE INDEX IF NOT EXISTS feedback_images_expiry ON feedback_images(expires_at)')
  }
  list(id) { return this.db.prepare('SELECT * FROM feedback_images WHERE feedback_id=? ORDER BY name').all(id) }
  path(image) {
    if (!/^[a-f0-9]{64}$/.test(image.token) || !existsSync(this.directory) || lstatSync(this.directory).isSymbolicLink()) throw new InputError(404, 'image_unavailable')
    const path = join(this.directory, image.token)
    if (!existsSync(path) || lstatSync(path).isSymbolicLink()) throw new InputError(404, 'image_unavailable')
    return path
  }
  store(id, images) {
    this.cleanup()
    const needed = images.reduce((sum, image) => sum + image.bytes, 0)
    if (Number(this.db.prepare('SELECT COALESCE(SUM(bytes),0) AS bytes FROM feedback_images').get().bytes) + needed > this.maxBytes) throw new InputError(507, 'image_storage_full')
    if (existsSync(this.directory) && lstatSync(this.directory).isSymbolicLink()) throw new InputError(503, 'image_storage_unavailable')
    mkdirSync(this.directory, { recursive: true, mode: 0o700 })
    const written = [], expiresAt = this.clock() + this.retention
    this.db.exec('BEGIN IMMEDIATE')
    try {
      for (const image of images) {
        const token = randomBytes(32).toString('hex'), path = join(this.directory, token)
        writeFileSync(path, image.data, { mode: 0o600, flag: 'wx' })
        written.push(path)
        this.db.prepare('INSERT INTO feedback_images (token,feedback_id,name,type,bytes,hash,expires_at) VALUES (?,?,?,?,?,?,?)').run(token, id, image.name, image.type, image.bytes, image.hash, expiresAt)
      }
      this.db.prepare("UPDATE feedback SET image_hash=?,image_count=?,image_state='pending',image_expires_at=?,image_next_at=? WHERE id=?").run(imageHash(images), images.length, expiresAt, this.clock(), id)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      for (const path of written) unlinkSync(path)
      throw error
    }
  }
  cleanup() {
    const now = this.clock()
    let count = 0
    for (const image of this.db.prepare('SELECT * FROM feedback_images WHERE expires_at<=?').all(now)) {
      try { unlinkSync(this.path(image)) } catch (error) { if (!(error instanceof InputError) && error.code !== 'ENOENT') throw error }
      this.db.prepare('DELETE FROM feedback_images WHERE token=?').run(image.token)
      count++
    }
    this.db.prepare("UPDATE feedback SET image_state='expired' WHERE image_count>0 AND image_expires_at<=?").run(now)
    if (existsSync(this.directory) && !lstatSync(this.directory).isSymbolicLink()) {
      const known = new Set(this.db.prepare('SELECT token FROM feedback_images').all().map(image => image.token))
      for (const token of readdirSync(this.directory)) {
        if (!/^[a-f0-9]{64}$/.test(token) || known.has(token)) continue
        const path = join(this.directory, token), stat = lstatSync(path)
        if (stat.isFile() && !stat.isSymbolicLink() && now - stat.mtimeMs > 86400000) unlinkSync(path)
      }
    }
    return count
  }
}
