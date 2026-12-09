import { crc32 } from 'node:zlib'
import { normalize } from './payload.mjs'
import { validateImages, uploadBytes } from './images.mjs'

export function readFeedbackPackage(bytes) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > uploadBytes) throw new Error('Invalid feedback package size')
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    if (bytes.length > 65536) throw new Error('Invalid feedback JSON size')
    return { payload: normalize(JSON.parse(bytes.toString('utf8'))), images: [] }
  }
  const end = bytes.length - 22
  if (end < 0 || bytes.readUInt32LE(end) !== 0x06054b50 || bytes.readUInt16LE(end + 4) || bytes.readUInt16LE(end + 6) || bytes.readUInt16LE(end + 20)) throw new Error('Invalid ZIP footer')
  const count = bytes.readUInt16LE(end + 10), directory = bytes.readUInt32LE(end + 16), directorySize = bytes.readUInt32LE(end + 12)
  if (count < 2 || count > 6 || bytes.readUInt16LE(end + 8) !== count || directory + directorySize !== end) throw new Error('Invalid ZIP directory')
  const entries = new Map()
  let offset = 0, central = directory
  for (let index = 0; index < count; index++) {
    if (offset + 30 > directory || central + 46 > end || bytes.readUInt32LE(offset) !== 0x04034b50 || bytes.readUInt32LE(central) !== 0x02014b50) throw new Error('Invalid ZIP entry')
    const flags = bytes.readUInt16LE(offset + 6), method = bytes.readUInt16LE(offset + 8), sum = bytes.readUInt32LE(offset + 14), length = bytes.readUInt32LE(offset + 18)
    const nameLength = bytes.readUInt16LE(offset + 26), extraLength = bytes.readUInt16LE(offset + 28), start = offset + 30 + nameLength + extraLength
    const centralName = bytes.readUInt16LE(central + 28), centralExtra = bytes.readUInt16LE(central + 30), centralComment = bytes.readUInt16LE(central + 32)
    if (flags !== 0x800 || method !== 0 || length !== bytes.readUInt32LE(offset + 22) || start + length > directory || central + 46 + centralName + centralExtra + centralComment > end) throw new Error('Unsupported ZIP entry')
    const name = bytes.toString('utf8', offset + 30, offset + 30 + nameLength)
    if (entries.has(name) || !/^((ai_bot|onosan_workbench|cmo_workbench|echobuddy)-feedback-[a-f0-9-]{36}\.json|0[1-5]\.(png|jpg|webp|gif))$/.test(name)) throw new Error('Invalid package filename')
    if (bytes.toString('utf8', central + 46, central + 46 + centralName) !== name || bytes.readUInt32LE(central + 42) !== offset || bytes.readUInt32LE(central + 16) !== sum || bytes.readUInt32LE(central + 20) !== length || bytes.readUInt32LE(central + 24) !== length || bytes.readUInt16LE(central + 10) !== method || bytes.readUInt16LE(central + 8) !== flags || bytes.readUInt16LE(central + 34)) throw new Error('Conflicting ZIP directory')
    const data = bytes.subarray(start, start + length)
    if ((crc32(data) >>> 0) !== sum) throw new Error('Corrupt package entry')
    entries.set(name, data)
    offset = start + length
    central += 46 + centralName + centralExtra + centralComment
  }
  if (offset !== directory || central !== end) throw new Error('Unexpected ZIP content')
  const json = [...entries].filter(([name]) => name.endsWith('.json'))
  if (json.length !== 1 || json[0][1].length > 65536) throw new Error('Invalid package metadata')
  const payload = normalize(JSON.parse(json[0][1].toString('utf8')))
  if (json[0][0] !== `${payload.product}-feedback-${payload.feedbackId}.json`) throw new Error('Conflicting package metadata')
  const types = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }
  return { payload, images: validateImages([...entries].filter(([name]) => !name.endsWith('.json')).map(([name, data]) => ({ name, data, type: types[name.split('.').at(-1)] }))) }
}

export function feedbackImageForm(payload, images) {
  const form = new FormData()
  form.set('feedback', JSON.stringify(payload))
  for (const image of images) form.append('images', new Blob([image.data], { type: image.type }), image.name)
  return form
}
