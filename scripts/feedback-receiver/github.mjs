import { createPrivateKey, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { formatIssue, issueMarker } from './payload.mjs'
import { imageMarker } from './images.mjs'

export class DeliveryError extends Error {
  constructor(code, uncertain = false, permanent = false) {
    super(code)
    this.code = code
    this.uncertain = uncertain
    this.permanent = permanent
  }
}

export class GitHubDelivery {
  constructor({ appId, installationId, privateKeyFile, repository }) {
    if (!/^\d+$/.test(String(appId)) || !/^\d+$/.test(String(installationId)) || !/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error('Invalid GitHub App configuration')
    this.appId = String(appId)
    this.installationId = String(installationId)
    this.key = createPrivateKey(readFileSync(privateKeyFile))
    if (this.key.asymmetricKeyType !== 'rsa') throw new Error('GitHub App requires an RSA private key')
    this.repository = repository
    this.token = null
    this.expires = 0
    this.labels = new Set()
  }

  async request(path, { token, method = 'GET', body } = {}) {
    return fetch('https://api.github.com' + path, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer ' + token,
        'X-GitHub-Api-Version': '2026-03-10',
        'User-Agent': 'onosan-feedback-receiver',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
  }

  jwt() {
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
    const now = Math.floor(Date.now() / 1000)
    const value = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + encode({ iat: now - 60, exp: now + 540, iss: this.appId })
    return value + '.' + sign('RSA-SHA256', Buffer.from(value), this.key).toString('base64url')
  }

  async accessToken() {
    if (this.token && Date.now() < this.expires - 60000) return this.token
    let response
    try {
      response = await this.request('/app/installations/' + this.installationId + '/access_tokens', {
        token: this.jwt(), method: 'POST',
        body: { repositories: [this.repository.split('/')[1]], permissions: { issues: 'write' } },
      })
      if (response.status !== 201) throw new Error('Token request rejected')
      const body = await response.json()
      if (!body.token || !Number.isFinite(Date.parse(body.expires_at))) throw new Error('Invalid token response')
      this.token = body.token
      this.expires = Date.parse(body.expires_at)
      return this.token
    } catch {
      throw new DeliveryError('github_auth_unavailable')
    }
  }

  async checkAccess() {
    try {
      const token = await this.accessToken()
      const response = await this.request('/repos/' + this.repository, { token })
      if (response.status !== 200) throw new DeliveryError('github_repository_unavailable')
      const repository = await response.json()
      if (!repository.private || repository.full_name?.toLowerCase() !== this.repository.toLowerCase()) throw new DeliveryError('github_private_repository_required', false, true)
      return { repository: repository.full_name, private: repository.private }
    } catch (error) {
      if (error instanceof DeliveryError) throw error
      throw new DeliveryError('github_repository_unavailable')
    }
  }

  async create(payload, images = '') {
    await this.checkAccess()
    const token = await this.accessToken()
    const content = formatIssue(payload)
    if (images) content.body += '\n\n' + images
    try { for (const name of content.labels) {
      if (this.labels.has(name)) continue
      const path = '/repos/' + this.repository + '/labels'
      let response = await this.request(path + '/' + encodeURIComponent(name), { token })
      if (response.status === 404) {
        response = await this.request(path, { token, method: 'POST', body: { name, color: name.startsWith('product:') ? '4968ad' : 'ededed' } })
        if (response.status === 422) response = await this.request(path + '/' + encodeURIComponent(name), { token })
      }
      if (![200, 201].includes(response.status) || (await response.json()).name !== name) throw new DeliveryError('github_label_unavailable')
      this.labels.add(name)
    } } catch { throw new DeliveryError('github_label_unavailable') }
    let response
    try {
      response = await this.request('/repos/' + this.repository + '/issues', { token, method: 'POST', body: content })
    } catch {
      throw new DeliveryError('github_write_outcome_unknown', true)
    }
    if (response.status !== 201) {
      if (response.status === 401) this.token = null
      if (response.status >= 500) throw new DeliveryError('github_write_outcome_unknown', true)
      throw new DeliveryError('github_write_rejected_' + response.status, false, [400, 404, 410, 422].includes(response.status))
    }
    try {
      const issue = await response.json()
      if (!Number.isSafeInteger(issue.number) || issue.number < 1) throw new Error('Invalid issue')
      return issue.number
    } catch {
      throw new DeliveryError('github_write_outcome_unknown', true)
    }
  }

  async attachImages(number, id, section) {
    await this.checkAccess()
    const token = await this.accessToken(), path = '/repos/' + this.repository + '/issues/' + number
    const response = await this.request(path, { token })
    if (response.status !== 200) throw new DeliveryError('github_images_unavailable', false, [404, 410].includes(response.status))
    const issue = await response.json()
    if (typeof issue.body !== 'string' || !issue.body.includes(issueMarker(id))) throw new DeliveryError('github_images_unavailable', false, true)
    if (issue.body.includes(imageMarker(id))) return
    const updated = await this.request(path, { token, method: 'PATCH', body: { body: issue.body + '\n\n' + section } })
    if (updated.status !== 200) throw new DeliveryError('github_images_unavailable', false, [400, 404, 410, 422].includes(updated.status))
  }

  async progress(number, id) {
    await this.checkAccess()
    const response = await this.request('/repos/' + this.repository + '/issues/' + number, { token: await this.accessToken() })
    if (response.status !== 200) throw new DeliveryError('github_progress_unavailable')
    const issue = await response.json()
    if (!issue.body?.includes(issueMarker(id))) throw new DeliveryError('github_progress_unavailable')
    const labels = (issue.labels ?? []).map(value => value.name)
    const fixVersion = labels.find(name => /^fixed-in:[0-9A-Za-z.+_-]{1,80}$/.test(name))?.slice(9)
    const progress = issue.state === 'closed' && labels.includes('status:resolved') && fixVersion ? 'resolved'
      : labels.includes('status:waiting-release') ? 'waiting-release'
        : labels.includes('status:in-progress') ? 'in-progress'
          : issue.state === 'closed' ? 'closed' : 'received'
    return { progress, ...(progress === 'resolved' ? { fixVersion } : {}) }
  }

  async find(id, createdAt) {
    const token = await this.accessToken()
    for (let page = 1; page <= 10; page++) {
      const response = await this.request('/repos/' + this.repository + '/issues?state=all&sort=created&direction=desc&per_page=100&page=' + page, { token })
      if (response.status !== 200) throw new DeliveryError('github_reconciliation_unavailable')
      const issues = await response.json()
      if (!Array.isArray(issues)) throw new DeliveryError('github_reconciliation_unavailable')
      const issue = issues.find(item => !item.pull_request && item.body?.includes(issueMarker(id)))
      if (issue) return issue.number
      if (issues.length < 100 || Date.parse(issues.at(-1).created_at) < createdAt - 300000) return null
    }
    return null
  }
}
