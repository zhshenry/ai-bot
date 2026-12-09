import { execFileSync } from 'node:child_process'
import { createCipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { isIP } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { redact } from './payload.mjs'

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, item, index, all) => index % 2 ? pairs : [...pairs, [item.replace(/^--/, ''), all[index + 1]]], []))
if (!args.config || !['backend', 'tls'].includes(args.phase)) throw new Error('Usage: node deploy.mjs --config <local-config.json> --phase backend|tls')
const config = JSON.parse(readFileSync(args.config, 'utf8'))
if (!/^[a-f0-9]{32}$/.test(config.instanceId) || !/^[a-z0-9-]+$/.test(config.region) || isIP(config.publicIp) !== 4) throw new Error('Explicit instance ID, region and IPv4 are required')
if (!/^\d+$/.test(String(config.appId)) || !/^\d+$/.test(String(config.installationId)) || !/^[\w.-]+\/[\w.-]+$/.test(config.repository) || !/^[\w.-]+$/.test(config.profile)) throw new Error('Invalid GitHub or CLI configuration')
const sourceRoot = dirname(fileURLToPath(import.meta.url))
const cli = config.aliyunCli ?? join(homedir(), '.local', 'bin', 'aliyun.exe')
const session = randomBytes(16).toString('hex')
const report = { instanceId: config.instanceId, region: config.region, publicIp: config.publicIp, appId: config.appId, installationId: config.installationId, repository: config.repository, phase: args.phase, steps: [] }
const saveReport = () => { if (config.reportPath) writeFileSync(config.reportPath, JSON.stringify(report, null, 2) + '\n') }

function api(action, parameters) {
  const argv = ['swas-open', action, '--RegionId', config.region, '--profile', config.profile, '--region', config.region, '--user-agent', 'AlibabaCloud-Agent-Skills/aliyun-swas-manage/' + session]
  for (const [key, value] of Object.entries(parameters)) argv.push('--' + key, String(value))
  let text
  try { text = execFileSync(cli, argv, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 2 * 1024 * 1024, timeout: 45000, windowsHide: true }) } catch { throw new Error('Alibaba Cloud API failed: ' + action + '; check the OAuth profile and any submitted invocation before retrying.') }
  return JSON.parse(text)
}

async function remote(step, script, timeout = 120) {
  const submitted = api('RunCommand', { InstanceId: config.instanceId, Name: 'onosan-feedback-' + step, Type: 'RunShellScript', CommandContent: script, Timeout: timeout, WorkingDir: '/' })
  if (!submitted.InvokeId) throw new Error('No invocation ID returned for ' + step)
  const record = { step, invokeId: submitted.InvokeId, startedAt: new Date().toISOString(), status: 'submitted' }
  report.steps.push(record)
  saveReport()
  console.log(JSON.stringify(record))
  const deadline = Date.now() + (timeout + 45) * 1000
  while (Date.now() < deadline) {
    const value = api('DescribeInvocationResult', { InstanceId: config.instanceId, InvokeId: submitted.InvokeId }).InvocationResult
    if (value && ['Success', 'Failed', 'Timeout', 'Stopped', 'Terminated'].includes(value.InvocationStatus)) {
      record.status = value.InvocationStatus
      record.exitCode = value.ExitCode
      record.finishedAt = new Date().toISOString()
      const output = Buffer.from(value.Output ?? '', 'base64').toString('utf8')
      record.output = redact(output).slice(-7000)
      saveReport()
      if (value.InvocationStatus !== 'Success' || value.ExitCode !== 0) throw new Error('Remote step failed: ' + step + '\n' + record.output)
      console.log(JSON.stringify({ step, status: 'success', output: record.output.slice(-1200) }))
      return output
    }
    await delay(2000)
  }
  throw new Error('Invocation is still unresolved: ' + submitted.InvokeId + '; inspect its result before another modifying call.')
}

const encoded = value => Buffer.from(value).toString('base64')
const template = name => readFileSync(join(sourceRoot, name), 'utf8').replaceAll('__PUBLIC_IP__', config.publicIp)

async function installNginx(name) {
  const payload = encoded(template(name))
  await remote('nginx-' + name.replaceAll('.', '-'), [
    '#!/bin/bash',
    'set -e',
    "python3 - <<'PY'",
    'import base64, os, pathlib, subprocess',
    "path = pathlib.Path('/etc/nginx/sites-available/onosan-feedback')",
    "link = pathlib.Path('/etc/nginx/sites-enabled/onosan-feedback')",
    'old = path.read_bytes() if path.exists() else None',
    "if old is not None and not old.startswith(b'# onosan-feedback receiver'): raise SystemExit('Existing feedback vhost has a different owner')",
    'was_link = link.is_symlink()',
    "if link.exists() and (not was_link or link.resolve() != path): raise SystemExit('Existing enabled vhost has a different owner')",
    "if '" + name + "' == 'nginx-http.conf' and old and b'listen 443 ssl' in old and pathlib.Path('/etc/onosan-feedback/acme/live/feedback-ip/fullchain.pem').exists():",
    "    print('Existing feedback HTTPS configuration retained')",
    '    raise SystemExit(0)',
    "path.write_bytes(base64.b64decode('" + payload + "'))",
    'if not was_link: link.symlink_to(path)',
    "checked = subprocess.run(['nginx', '-t'])",
    'if checked.returncode:',
    '    if old is None: path.unlink()',
    '    else: path.write_bytes(old)',
    '    if not was_link: link.unlink()',
    "    raise SystemExit('Nginx check failed; feedback configuration restored')",
    "subprocess.run(['systemctl', 'reload', 'nginx'], check=True)",
    "print('Feedback vhost installed; existing domain vhost retained')",
    'PY',
  ].join('\n'))
}

async function backend() {
  const files = Object.fromEntries(['server.mjs', 'github.mjs', 'payload.mjs', 'images.mjs', 'package.mjs'].map(name => [name, readFileSync(join(sourceRoot, name), 'utf8')]))
  const sourceHash = createHash('sha256').update(JSON.stringify(files)).digest('hex')
  files['release.json'] = JSON.stringify({ project: 'onosan-feedback', sourceHash, createdAt: new Date().toISOString(), nodeMajor: 24 })
  const packed = gzipSync(Buffer.from(JSON.stringify(files))).toString('base64')
  report.sourceHash = sourceHash
  await remote('prepare-runtime', [
    '#!/bin/bash', 'set -e',
    "python3 - <<'PY'",
    'import base64, gzip, json, pathlib, pwd, subprocess',
    "root = pathlib.Path('/opt/onosan-feedback')",
    "if root.is_symlink(): raise SystemExit('Unexpected application symlink')",
    "if root.exists() and not (root / 'release.json').exists(): raise SystemExit('Application directory already exists without ownership marker')",
    "if (root / 'release.json').exists() and json.loads((root / 'release.json').read_text()).get('project') != 'onosan-feedback': raise SystemExit('Application owner mismatch')",
    "subprocess.run(['/usr/bin/node', '-e', \"if(Number(process.versions.node.split('.')[0])<24)process.exit(1);require('node:sqlite')\"], check=True)",
    'try:',
    "    account = pwd.getpwnam('onosan-feedback')",
    "    if account.pw_dir != '/var/lib/onosan-feedback': raise SystemExit('Service account already exists for a different purpose')",
    'except KeyError:',
    "    subprocess.run(['useradd', '--system', '--no-create-home', '--home-dir', '/var/lib/onosan-feedback', '--shell', '/usr/sbin/nologin', 'onosan-feedback'], check=True)",
    "for directory in ['/opt/onosan-feedback', '/etc/onosan-feedback']:",
    '    pathlib.Path(directory).mkdir(mode=0o750, parents=True, exist_ok=True)',
    "for directory in ['/var/lib/onosan-feedback-acme/webroot/.well-known/acme-challenge', '/var/log/onosan-feedback-acme']:",
    '    pathlib.Path(directory).mkdir(mode=0o755, parents=True, exist_ok=True)',
    "data = pathlib.Path('/var/lib/onosan-feedback')",
    'data.mkdir(mode=0o700, exist_ok=True)',
    "subprocess.run(['chown', 'onosan-feedback:onosan-feedback', str(data)], check=True)",
    "files = json.loads(gzip.decompress(base64.b64decode('" + packed + "')))",
    "if set(files) != {'server.mjs', 'github.mjs', 'payload.mjs', 'images.mjs', 'package.mjs', 'release.json'}: raise SystemExit('Unexpected package files')",
    'for name, content in files.items():',
    '    target = root / name',
    "    if target.is_symlink(): raise SystemExit('Unexpected source symlink')",
    '    target.write_text(content, encoding="utf-8")',
    '    target.chmod(0o644)',
    "subprocess.run(['chmod', '755', str(root)], check=True)",
    "print(json.dumps({'sourceHash': json.loads(files['release.json'])['sourceHash'], 'installed': True}))",
    'PY',
  ].join('\n'))

  const bootstrapPath = '/run/onosan-feedback-bootstrap-' + randomBytes(12).toString('hex') + '.pem'
  const publicReply = await remote('bootstrap-key', [
    '#!/bin/bash', 'set -e', "node - <<'JS'",
    "const fs=require('node:fs'),crypto=require('node:crypto');",
    "const keys=crypto.generateKeyPairSync('x25519');",
    "fs.writeFileSync('" + bootstrapPath + "',keys.privateKey.export({type:'pkcs8',format:'pem'}),{flag:'wx',mode:0o600});",
    "console.log(JSON.stringify({publicKey:keys.publicKey.export({type:'spki',format:'der'}).toString('base64')}));",
    'JS',
  ].join('\n'))
  const remotePublic = createPublicKey({ key: Buffer.from(JSON.parse(publicReply.trim()).publicKey, 'base64'), type: 'spki', format: 'der' })
  const ephemeral = generateKeyPairSync('x25519')
  const salt = randomBytes(16)
  const derived = hkdfSync('sha256', diffieHellman({ privateKey: ephemeral.privateKey, publicKey: remotePublic }), salt, Buffer.from('onosan-feedback-key-transfer-v1'), 32)
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', derived, iv)
  const privateKey = readFileSync(config.privateKeyFile)
  const fingerprint = createHash('sha256').update(createPublicKey(createPrivateKey(privateKey)).export({ type: 'spki', format: 'der' })).digest('hex')
  const ciphertext = Buffer.concat([cipher.update(privateKey), cipher.final()])
  const envelope = encoded(JSON.stringify({ publicKey: ephemeral.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), salt: salt.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') }))
  await remote('install-app-key', [
    '#!/bin/bash', 'set -e', "node - <<'JS'",
    "const fs=require('node:fs'),crypto=require('node:crypto');",
    "const envelope=JSON.parse(Buffer.from('" + envelope + "','base64').toString('utf8'));",
    "const own=crypto.createPrivateKey(fs.readFileSync('" + bootstrapPath + "'));",
    "const peer=crypto.createPublicKey({key:Buffer.from(envelope.publicKey,'base64'),type:'spki',format:'der'});",
    "const key=crypto.hkdfSync('sha256',crypto.diffieHellman({privateKey:own,publicKey:peer}),Buffer.from(envelope.salt,'base64'),Buffer.from('onosan-feedback-key-transfer-v1'),32);",
    "const decipher=crypto.createDecipheriv('aes-256-gcm',key,Buffer.from(envelope.iv,'base64'));",
    "decipher.setAuthTag(Buffer.from(envelope.tag,'base64'));",
    "const pem=Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext,'base64')),decipher.final()]);",
    "const hash=crypto.createHash('sha256').update(crypto.createPublicKey(crypto.createPrivateKey(pem)).export({type:'spki',format:'der'})).digest('hex');",
    "if(hash!=='" + fingerprint + "')throw new Error('App key fingerprint mismatch');",
    "fs.writeFileSync('/etc/onosan-feedback/github-app.pem',pem,{mode:0o640});",
    "fs.chmodSync('/etc/onosan-feedback/github-app.pem',0o640);",
    "fs.unlinkSync('" + bootstrapPath + "');",
    "console.log(JSON.stringify({installed:true,fingerprint:hash}));",
    'JS',
    'chown root:onosan-feedback /etc/onosan-feedback /etc/onosan-feedback/github-app.pem',
    'chmod 750 /etc/onosan-feedback',
  ].join('\n'))

  const envValues = {
    GITHUB_APP_ID: String(config.appId), GITHUB_INSTALLATION_ID: String(config.installationId),
    GITHUB_REPOSITORY: config.repository, GITHUB_PRIVATE_KEY_FILE: '/etc/onosan-feedback/github-app.pem',
    FEEDBACK_DB_PATH: '/var/lib/onosan-feedback/queue.db', PORT: '4187',
  }
  await remote('start-backend', [
    '#!/bin/bash', 'set -e', "python3 - <<'PY'",
    'import base64, json, pathlib, secrets, subprocess',
    "path=pathlib.Path('/etc/onosan-feedback/receiver.env')",
    "salt=next((line.split('=',1)[1] for line in path.read_text().splitlines() if line.startswith('FEEDBACK_RATE_SALT=')),None) if path.exists() else None",
    "values=json.loads(base64.b64decode('" + encoded(JSON.stringify(envValues)) + "'))",
    "values['FEEDBACK_RATE_SALT']=salt or secrets.token_hex(32)",
    "path.write_text(''.join(key+'='+value+'\\n' for key,value in values.items()))",
    'path.chmod(0o600)',
    "pathlib.Path('/etc/systemd/system/onosan-feedback.service').write_bytes(base64.b64decode('" + encoded(template('onosan-feedback.service')) + "'))",
    "subprocess.run(['systemctl','daemon-reload'],check=True)",
    "subprocess.run(['systemctl','enable','onosan-feedback.service'],check=True)",
    "subprocess.run(['systemctl','restart','onosan-feedback.service'],check=True)",
    'PY',
    'for attempt in $(seq 1 20); do',
    '  if curl --fail --silent --max-time 5 http://127.0.0.1:4187/health; then exit 0; fi',
    '  sleep 2',
    'done',
    'systemctl show onosan-feedback.service --property=ActiveState,SubState,ExecMainStatus',
    'exit 1',
  ].join('\n'))
  await installNginx('nginx-http.conf')
  const probe = randomUUID()
  report.acmeProbe = probe
  await remote('http-challenge-probe', [
    '#!/bin/bash', 'set -e',
    "printf '%s' '" + probe + "' > /var/lib/onosan-feedback-acme/webroot/.well-known/acme-challenge/onosan-setup",
    'chmod 644 /var/lib/onosan-feedback-acme/webroot/.well-known/acme-challenge/onosan-setup',
    "curl --fail --silent --max-time 10 -H 'Host: " + config.publicIp + "' http://127.0.0.1/.well-known/acme-challenge/onosan-setup",
  ].join('\n'))
}

async function tls() {
  await remote('install-certbot', [
    '#!/bin/bash', 'set -e',
    'if [ ! -x /opt/onosan-feedback-certbot/bin/python ]; then',
    '  if ! python3 -m venv /opt/onosan-feedback-certbot; then',
    '    apt-get update -q',
    '    DEBIAN_FRONTEND=noninteractive apt-get install -y python3-venv',
    '    python3 -m venv /opt/onosan-feedback-certbot',
    '  fi',
    'fi',
    '/opt/onosan-feedback-certbot/bin/python -m pip install --disable-pip-version-check --index-url https://mirrors.aliyun.com/pypi/simple/ certbot==5.10.0',
    '/opt/onosan-feedback-certbot/bin/certbot --version',
  ].join('\n'), 600)
  const common = '/opt/onosan-feedback-certbot/bin/certbot certonly --non-interactive --agree-tos --register-unsafely-without-email --preferred-profile shortlived --webroot --webroot-path /var/lib/onosan-feedback-acme/webroot --ip-address ' + config.publicIp + ' --cert-name feedback-ip --work-dir /var/lib/onosan-feedback-acme/work --logs-dir /var/log/onosan-feedback-acme'
  await remote('acme-staging', '#!/bin/bash\nset -e\n' + common + ' --staging --config-dir /etc/onosan-feedback/acme-staging', 240)
  await remote('acme-production', '#!/bin/bash\nset -e\n' + common + ' --config-dir /etc/onosan-feedback/acme', 240)
  await installNginx('nginx.conf')
  await remote('enable-renewal', [
    '#!/bin/bash', 'set -e', "python3 - <<'PY'",
    'import base64, pathlib',
    ...['onosan-feedback-cert-renew.service', 'onosan-feedback-cert-renew.timer'].map(name => "pathlib.Path('/etc/systemd/system/" + name + "').write_bytes(base64.b64decode('" + encoded(template(name)) + "'))"),
    'PY',
    'systemctl daemon-reload',
    'systemctl enable --now onosan-feedback-cert-renew.timer',
    'systemctl start onosan-feedback-cert-renew.service',
    'systemctl is-active onosan-feedback.service nginx.service',
    'systemctl list-timers onosan-feedback-cert-renew.timer --no-pager',
    "curl --fail --silent --max-time 10 'https://" + config.publicIp + "/health'",
    "curl --fail --silent --max-time 10 http://127.0.0.1:4173/api/health",
    'openssl x509 -in /etc/onosan-feedback/acme/live/feedback-ip/cert.pem -noout -dates -ext subjectAltName',
  ].join('\n'))
}

try {
  if (args.phase === 'backend') await backend()
  else await tls()
  report.status = 'success'
  saveReport()
  console.log(JSON.stringify({ phase: args.phase, status: 'success', publicIp: config.publicIp }))
} catch (error) {
  report.status = 'failed'
  report.error = redact(error.message).slice(0, 2500)
  saveReport()
  console.error(report.error)
  process.exitCode = 1
}
