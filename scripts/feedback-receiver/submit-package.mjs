import { readFileSync } from 'node:fs'
import { normalize } from './payload.mjs'

const [flag, file] = process.argv.slice(2)
if (!['--check', '--submit'].includes(flag) || !file) {
  console.error('Usage: node submit-package.mjs --check|--submit <feedback.json>')
  process.exitCode = 1
} else {
  try {
    const bytes = readFileSync(file)
    if (bytes.length > 65536) throw new Error('Feedback package exceeds 64 KiB')
    const input = JSON.parse(bytes.toString('utf8'))
    const checked = normalize(input)
    if (flag === '--check') console.log(JSON.stringify({ feedbackId: checked.feedbackId, product: checked.product, valid: true }))
    else {
      const origin = 'https://139.224.232.131/api/feedback'
      let response = await fetch(origin + '/' + checked.feedbackId, { signal: AbortSignal.timeout(30000), redirect: 'error' })
      if (response.status !== 404 && response.status !== 200) throw new Error('Could not reconcile original feedback ID')
      response = await fetch(origin, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input), signal: AbortSignal.timeout(30000), redirect: 'error' })
      if (![200, 202].includes(response.status)) throw new Error('Receiver returned HTTP ' + response.status)
      console.log(JSON.stringify(await response.json()))
    }
  } catch {
    console.error('Package was not confirmed delivered. Keep the original file and retry with the same feedback ID. Check the JSON and network connection.')
    process.exitCode = 1
  }
}
