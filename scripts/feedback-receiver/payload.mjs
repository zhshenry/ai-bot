import { createHash } from 'node:crypto'

export class InputError extends Error {
  constructor(status, code) {
    super(code)
    this.status = status
    this.code = code
  }
}

export const validId = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value)

export const PRODUCTS = Object.freeze({
  ai_bot: { name: 'AI Bot', repository: 'zhshenry/ai-bot' },
  onosan_workbench: { name: 'ONOSAN Workbench', repository: 'zhshenry/onosan_workbench' },
  cmo_workbench: { name: 'CMO Workbench', repository: 'zhshenry/cmo_workbench' },
  echobuddy: { name: 'EchoBuddy', repository: 'zhshenry/EchoBuddy' },
})
export const productId = value => value === 'onosan' ? 'onosan_workbench' : value

export function redact(value) {
  return value
    .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/gi, '[private key removed]')
    .replace(/\b(?:github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9_-]{16,}|LTAI[A-Za-z0-9]{12,})\b/g, '[credential removed]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[token removed]')
    .replace(/\b(authorization|cookie|set-cookie)["']?\s*[:=]\s*[^\r\n]*/gi, '$1: [credential removed]')
    .replace(/\b(?:bearer|basic)\s+[a-z0-9_.+~/-]+=*/gi, '[credential removed]')
    .replace(/(["']?(?:password|passwd|token|secret|api[_-]?key|access[_-]?key(?:[_-]?(?:id|secret))?|密码|口令|密钥|验证码|工号)["']?\s*(?:[:=：]|是|为)\s*|--(?:token|password|api-key)\s+)(?:\[credential removed\]|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;}\]，。；]+)/gi, '$1[credential removed]')
    .replace(/\b(?:https?|wss?|file):\/\/[^\s"'<>，。；]+/gi, '[url removed]')
    .replace(/(?:\b[A-Z]:[\\/]|\\\\|\/(?:home|Users|private|var|tmp|mnt|opt|etc)\/)[^"'<>\r\n，。；]*/gi, '[path removed]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[email removed]')
    .replace(/(?<!\d)(?:\+?86[ -]?)?1[3-9]\d[ -]?\d{4}[ -]?\d{4}(?!\d)|(?<!\d)\d{17}[\dX](?!\d)|\b[a-z]\d{8}\b/gi, '[id removed]')
    .replace(/\b(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}\b/g, '[ip removed]')
    .replace(/(?<![\w:])(?:[a-f\d]{1,4}:){7}[a-f\d]{1,4}\b|(?<![\w:])(?:[a-f\d]{1,4}:)*[a-f\d]{0,4}::(?:[a-f\d]{1,4}:)*[a-f\d]{1,4}(?![\w:])/gi, '[ip removed]')
    .replace(/@(?!\u200b)/g, '@\u200b')
}

function text(value, max, required = false) {
  if (value === undefined && !required) return undefined
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) throw new InputError(400, 'invalid_text')
  return redact(value.trim())
}

export function normalize(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !validId(input.feedbackId)) throw new InputError(400, 'invalid_feedback')
  if (!Object.hasOwn(PRODUCTS, productId(input.product))) throw new InputError(400, 'unsupported_product')
  const result = {
    feedbackId: input.feedbackId,
    product: input.product,
    appVersion: text(input.appVersion, 80, true),
    buildCommit: text(input.buildCommit, 80),
    description: text(input.description, 4000, true),
  }
  const source = input.diagnostics ?? {}
  if (!source || typeof source !== 'object' || Array.isArray(source)) throw new InputError(400, 'invalid_diagnostics')
  const diagnostics = {}
  for (const key of ['platform', 'arch', 'osVersion', 'electronVersion', 'nodeVersion', 'page', 'bot', 'operationId']) {
    const value = text(source[key], 160)
    if (value !== undefined) diagnostics[key] = value
  }
  if (source.logs !== undefined) diagnostics.logs = text(source.logs, 12000)
  if (source.events !== undefined) {
    if (!Array.isArray(source.events) || source.events.length > 100) throw new InputError(400, 'invalid_events')
    const aliases = new Map()
    const alias = id => {
      if (typeof id !== 'string' || id.length > 160 || !id) throw new InputError(400, 'invalid_item_reference')
      if (!aliases.has(id)) aliases.set(id, 'item-' + (aliases.size + 1))
      return aliases.get(id)
    }
    diagnostics.events = source.events.map(event => {
      if (!event || typeof event !== 'object' || Array.isArray(event)) throw new InputError(400, 'invalid_event')
      const item = {}
      for (const key of ['time', 'stage', 'messageId', 'operationId', 'toolCallId', 'tool', 'status', 'errorCode']) {
        const value = text(event[key], 160)
        if (value !== undefined) item[key] = value
      }
      for (const key of ['itemId', 'targetId']) if (event[key] !== undefined) item[key] = alias(event[key])
      if (event.selectedItemIds !== undefined) {
        if (!Array.isArray(event.selectedItemIds) || event.selectedItemIds.length > 20) throw new InputError(400, 'invalid_item_reference')
        item.selectedItemIds = event.selectedItemIds.map(alias)
      }
      return item
    })
  }
  result.diagnostics = diagnostics
  return result
}

export const payloadHash = payload => createHash('sha256').update(JSON.stringify(payload)).digest('hex')
export const issueMarker = id => '<!-- onosan-feedback:' + id + ' -->'

export function formatIssue(payload) {
  const id = productId(payload.product)
  const product = PRODUCTS[id]
  return {
    title: '[' + product.name + ' ' + payload.appVersion.replace(/[\r\n]/g, ' ') + '] ' + (payload.product === 'ai_bot' ? payload.feedbackId : payload.description.split(/\r?\n/)[0].slice(0, 100)),
    labels: ['product:' + id, 'status:received'],
    body: [
      issueMarker(payload.feedbackId),
      '反馈编号：' + payload.feedbackId,
      '产品：' + product.name,
      '源码仓库：' + product.repository,
      '版本：' + payload.appVersion,
      payload.buildCommit ? '源码提交：' + payload.buildCommit : '',
      '',
      '## 问题描述',
      '',
      payload.description,
      '',
      '## 脱敏诊断',
      '',
      '~~~~json',
      JSON.stringify(payload.diagnostics, null, 2).replaceAll('~', '\\u007e'),
      '~~~~',
    ].filter(line => line !== undefined).join('\n'),
  }
}
