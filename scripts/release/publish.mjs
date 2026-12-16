import { spawnSync } from 'node:child_process';
import { parse as parseYaml } from 'yaml';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { downloadRelease, findRelease, inspectReleaseFiles, releaseFiles, requireCheck } from './release-assets.mjs';
import { PRERELEASE_NOTICE, prepareStableRelease, verifyStableSource } from './promote-release.mjs';
import { publicationChannel, releaseTag } from './release-version.mjs';
import { openProgress, releaseStage, uploadDraftAssets, validateCiProof } from './release-progress.mjs';
import { collectActionsVerification } from './actions-verification.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const gh = process.platform === 'win32' ? 'gh.exe' : 'gh';
const curl = process.platform === 'win32' ? 'curl.exe' : 'curl';
const read = file => readFileSync(path.join(root, file), 'utf8').replace(/^\uFEFF/, '');
function run(command, args, inherit = false) {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', stdio: inherit ? 'inherit' : 'pipe' });
  requireCheck(result.status === 0, result.error?.message ?? result.stderr?.trim() ?? `${command} 执行失败。`);
  return result.stdout?.trim() ?? '';
}
async function main() {
  const stages = ['--dry-run', '--verify', '--upload', '--verify-draft', '--publish', '--promote'];
  const { values, tokens } = parseArgs({ tokens: true, options: Object.fromEntries([
    ...[...stages.map(stage => stage.slice(2)), 'prerelease', 'stable', 'remote-only'].map(name => [name, { type: 'boolean' }]),
    ...['ci-run', 'actions-run', 'upgrade-run', 'verifier-sha'].map(name => [name, { type: 'string' }]),
  ]) });
  const args = tokens.map(token => `--${token.name}`);
  requireCheck(new Set(args).size === args.length && args.filter(arg => stages.includes(arg)).length <= 1 && (!args.includes('--remote-only') || args.includes('--verify') || args.includes('--verify-draft')) && !(args.includes('--promote') && (args.includes('--prerelease') || args.includes('--stable'))), 'Choose one explicit release stage; --remote-only is verification-only.');
  const mode = args.find(arg => stages.includes(arg));
  requireCheck(mode, 'Choose an explicit stage: --dry-run, --upload, --verify-draft, --publish or --verify.');
  for (const name of ['ci-run', 'actions-run', 'upgrade-run']) if (values[name]) requireCheck(/^[1-9]\d*$/.test(values[name]), `${name} must be a numeric Actions run ID.`);
  requireCheck(!values['actions-run'] || ['--verify', '--verify-draft', '--publish'].includes(mode), '--actions-run is only for download, installed acceptance and publication.');
  requireCheck(!values['upgrade-run'] || mode === '--verify', '--upgrade-run is only for public upgrade verification.');
  requireCheck(!values['verifier-sha'] || /^[a-f0-9]{40}$/.test(values['verifier-sha']) && (values['actions-run'] || values['upgrade-run']), 'Use --verifier-sha <exact SHA> only with an explicit verification run.');
  const remoteOnly = args.includes('--remote-only');
  requireCheck(!remoteOnly || !values['actions-run'] && !values['upgrade-run'], 'Actions receipts require the locally frozen build hashes.');
  const pkg = JSON.parse(read('package.json'));
  const baseConfig = parseYaml(read('electron-builder.yml'));
  const releaseConfig = parseYaml(read('electron-builder.release.yml'));
  requireCheck(pkg.name === 'ai-bot' && baseConfig.appId === 'com.aibot.app' && releaseConfig.publish?.provider === 'github' && releaseConfig.publish.owner === 'zhshenry' && releaseConfig.publish.repo === 'ai-bot', 'Expected the independent AI Bot package and release feed.');
  requireCheck(read('pnpm-lock.yaml').includes('lockfileVersion:'), 'The pnpm lockfile is required. Run pnpm install --frozen-lockfile before packaging.');
  const repo = 'zhshenry/ai-bot';
  if (mode === '--promote') {
    const prepared = prepareStableRelease({ run, gh, repo, root });
    console.log(`Formal candidate prepared from the latest published RC; build and installed acceptance are required before --publish --stable.\n${JSON.stringify(prepared, null, 2)}`);
    return;
  }
  const tag = process.env.AI_BOT_RELEASE_TAG || `v${pkg.version}`;
  const version = releaseTag(tag).version;
  requireCheck(remoteOnly || version === pkg.version, 'Release tag must match the built package version.');
  const readOnly = ['--verify', '--verify-draft'].includes(mode);
  const prerelease = publicationChannel(version, { stable: args.includes('--stable'), prerelease: args.includes('--prerelease'), readOnly });
  const releaseTitle = `AI Bot ${tag}`;
  const files = releaseFiles(version).map(file => `release/${file}`);
  const expected = remoteOnly ? undefined : await inspectReleaseFiles(path.join(root, 'release'), version);
  const changelog = read('CHANGELOG.md');
  const entryStart = new RegExp(`^## \\[${version.replaceAll('.', '\\.')}\\][^\\n]*\\n`, 'm').exec(changelog);
  requireCheck(entryStart, `CHANGELOG.md 中没有 ${version} 的条目。`);
  const bodyStart = entryStart.index + entryStart[0].length;
  const entryEnd = changelog.indexOf('\n## [', bodyStart);
  const changes = changelog.slice(bodyStart, entryEnd === -1 ? undefined : entryEnd).trim();
  requireCheck(changes && /^\s*-\s+\S/m.test(changes), `CHANGELOG.md 中 ${version} 的条目为空。`);
  const notes = [
    `Windows x64，版本 ${version}。`,
    ...(prerelease ? [PRERELEASE_NOTICE] : []),
    '', '## 更新内容', '', changes,
    '', '## 安装与数据', '',
    '安装版（Setup）支持应用内自动下载更新和重启安装。',
    '桌面设置保存在 %APPDATA%/AI Bot，工作区数据保存在 %USERPROFILE%/.aibot；不共享 ONOSAN 或 CMO 数据。',
  ].join('\n');
  const createArgs = ['release', 'create', tag, '--repo', repo, '--verify-tag', '--draft', ...(prerelease ? ['--prerelease'] : []), '--title', releaseTitle, '--notes-file', 'release/metadata/release-notes.md'];
  if (!readOnly) {
    const { verifyNotes, verifyDelivery } = await import('./notes.mjs');
    if (prerelease) requireCheck(await verifyNotes(root, version) === changes.replaceAll('\r\n', '\n'), 'Release notes differ from the reviewed candidate.');
    const html = verifyDelivery(root, version, notes);
    if (mode === '--publish') {
      const preview = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', 'src/components/UpdateIndicator.test.ts'], {
        cwd: root, stdio: 'inherit', env: {...process.env, AI_BOT_RELEASE_PREVIEW: JSON.stringify({html, version})},
      });
      requireCheck(preview.status === 0, 'The update dialog did not render the complete release.');
    }
  }
  if (mode === '--dry-run') {
    console.log(`本地发布检查通过：${repo} / ${tag}\n${files.join('\n')}\n\n${gh} ${createArgs.map(arg => /\s/.test(arg) ? JSON.stringify(arg) : arg).join(' ')}\n\n${notes}`);
    return;
  }
  run(gh, ['--version']);
  const candidate = run('git', ['rev-parse', readOnly && !remoteOnly ? `${tag}^{commit}` : 'HEAD']);
  const readApi = endpoint => JSON.parse(run(gh, ['api', endpoint]));
  const startProgress = () => openProgress(path.join(root, '.aibot-scratch/verify-evidence/release-progress', tag, 'progress.json'), { repo, tag, candidate, assets: expected });
  let progress;
  const stage = (name, action) => progress ? releaseStage(progress, name, action) : action();
  if (!readOnly) {
    requireCheck(/^(?:https:\/\/github\.com\/|git@github\.com:)zhshenry\/ai-bot(?:\.git)?$/i.test(run('git', ['remote', 'get-url', 'origin'])), 'Release origin must be zhshenry/ai-bot.');
    requireCheck(process.env.AI_BOT_RELEASE_APPROVED_SHA === run('git', ['rev-parse', 'HEAD']), 'An exact candidate SHA must be explicitly approved before upload or publication. This guard does not authenticate approval; follow docs/operations/release.md.');
    requireCheck(run('git', ['status', '--porcelain']) === '', '工作区尚未提交。请先按提交清单提交、推送获准候选分支和本次版本标签。');
    const branch = run('git', ['branch', '--show-current']);
    requireCheck((prerelease ? branch === 'main' : branch.startsWith('codex/stable-')) || process.env.GITHUB_ACTIONS === 'true', 'RC 应从 main，正式版应从冻结 RC 的准备分支或受控 Actions 执行。');
    const head = run('git', ['rev-parse', 'HEAD']);
    requireCheck(run('git', ['rev-parse', `${tag}^{commit}`]) === head, `${tag} 必须指向当前提交。`);
    if (prerelease) requireCheck(run('git', ['ls-remote', 'origin', 'refs/heads/main']).split('\t')[0] === head, 'RC source must match remote main.');
    else verifyStableSource({ run, gh, repo, root, version, source: JSON.parse(read('release/metadata/source-rc.json')) });
    const remoteTags = run('git', ['ls-remote', '--tags', 'origin', `refs/tags/${tag}`, `refs/tags/${tag}^{}`]).split(/\r?\n/);
    const remoteTag = remoteTags.find(line => line.endsWith(`refs/tags/${tag}^{}`)) ?? remoteTags.find(line => line.endsWith(`refs/tags/${tag}`));
    requireCheck(remoteTag?.split('\t')[0] === head, `远端 ${tag} 未推送或未指向当前提交。请推送获准候选分支和本次版本标签。`);
    progress = startProgress();
    const ciRun = values['ci-run'] || progress.data.ci?.runId;
    requireCheck(ciRun, 'Provide --ci-run <full Windows CI run ID>; subsequent stages revalidate the recorded run.');
    progress.data.ci = await stage('full-windows-ci', () => {
      const ci = readApi(`repos/${repo}/actions/runs/${ciRun}`);
      return validateCiProof({ run: ci,
        jobs: readApi(`repos/${repo}/actions/runs/${ciRun}/attempts/${ci.run_attempt}/jobs?per_page=100`).jobs,
        artifacts: readApi(`repos/${repo}/actions/runs/${ciRun}/artifacts?per_page=100`).artifacts, candidate, repo });
    });
    progress.save();
  }
  if (readOnly && !remoteOnly) progress = startProgress();
  let release = findRelease(run, gh, repo, tag);
  if (!release) {
    requireCheck(!['--verify', '--verify-draft', '--publish'].includes(mode), 'Release does not exist; upload the draft first.');
    writeFileSync(path.join(root, 'release/metadata/release-notes.md'), notes, 'utf8');
    run(gh, createArgs, true);
    for (let attempt = 0; attempt < 5 && !release; attempt++) {
      if (attempt) await delay(1000);
      release = findRelease(run, gh, repo, tag);
    }
    requireCheck(release, 'Created release draft is not visible yet; retry --upload.');
  }
  requireCheck(release?.prerelease === prerelease, 'GitHub Release 必须是对应版本的正式/Pre-release 通道。');
  requireCheck(release.name === releaseTitle, `GitHub Release 标题必须是 ${releaseTitle}。`);
  const checkBody = current => requireCheck(current.body?.replaceAll('\r\n', '\n').trim() === notes.replaceAll('\r\n', '\n').trim(), 'GitHub release notes differ from the candidate.');
  checkBody(release);
  if (progress) {
    requireCheck(!progress.data.releaseId || progress.data.releaseId === release.id, 'Release ID changed; do not reuse the old release progress.');
    progress.data.releaseId = release.id; progress.save();
  }
  if (release.draft && !['--verify', '--verify-draft', '--publish'].includes(mode)) {
    await stage('upload-draft', () => uploadDraftAssets({ expected, measure: stage,
      refresh: () => readApi(`repos/${repo}/releases/${release.id}`),
      upload: asset => run(gh, ['release', 'upload', tag, '--repo', repo, asset.file, '--clobber']),
    }));
    release = JSON.parse(run(gh, ['api', `repos/${repo}/releases/${release.id}`]));
    console.log(`RELEASE_ASSET_HASHES ${JSON.stringify(expected.map(({ name, size, sha256 }) => ({ name, size, sha256 })))}`);
    if (mode === '--upload') { console.log(`Release draft uploaded: id=${release.id}`); return; }
  }
  requireCheck(mode !== '--verify' || !release.draft, 'GitHub Release 必须是对应版本的正式发布，不能是 Draft。');
  requireCheck(mode !== '--verify-draft' || release.draft, 'Expected a release draft.');
  const verify = async draft => {
    const channel = draft ? 'draft' : 'published';
    const actionsRun = values['actions-run'] || progress?.data.verification?.[channel]?.runId;
    if (actionsRun) {
      const receipt = await stage(`${channel}-actions-verification`, () => collectActionsVerification({ read: readApi, root, repo,
        runId: actionsRun, candidate, verifier: values['verifier-sha'] || progress?.data.verification?.[channel]?.verifier || candidate, release, expected,
      }));
      mkdirSync(path.join(root, 'release/metadata'), { recursive: true });
      writeFileSync(path.join(root, 'release/metadata/installed-acceptance.json'), JSON.stringify(receipt.installed, null, 2) + '\n');
      progress.data.verification ??= {}; progress.data.verification[channel] = receipt; progress.save();
      return receipt;
    }
    return stage(`${channel}-download`, () => downloadRelease({ run, gh, curl, repo, tag, release, expected, draft,
      directory: path.resolve(process.env.AI_BOT_RELEASE_DOWNLOAD_DIR || path.join(root, 'release/downloads'), `${tag}-${channel}`) }));
  };
  await verify(release.draft);
  if (release.draft && mode !== '--verify-draft') {
    requireCheck(mode === '--publish', 'Only --publish may make a release public.');
    const acceptance = JSON.parse(read('release/metadata/installed-acceptance.json'));
    requireCheck(acceptance.status === 'passed' && acceptance.version === version && acceptance.candidate === run('git', ['rev-parse', 'HEAD']) && acceptance.installerSha256 === expected[0].sha256, 'Installed acceptance must match this exact installer and candidate.');
    const current = readApi(`repos/${repo}/releases/${release.id}`);
    requireCheck(current.draft && current.tag_name === tag, 'Expected the accepted draft.');
    checkBody(current);
    await stage('publish', () => run(gh, ['api', '--method', 'PATCH', `repos/${repo}/releases/${release.id}`, '--raw-field', `tag_name=${tag}`, '--field', 'draft=false', '--field', `prerelease=${prerelease}`, '--raw-field', `make_latest=${!prerelease}`]));
    release = JSON.parse(run(gh, ['api', `repos/${repo}/releases/${release.id}`]));
    requireCheck(!release.draft, 'Release is still a draft.');
    checkBody(release);
    if (mode === '--publish') {
      console.log(`Release published: ${release.html_url}; public download and upgrade acceptance are separate remaining stages.`);
      return;
    }
    await verify(false);
  }
  if (values['upgrade-run']) {
    const bundleSha256 = progress?.data.verification?.published?.installedBundleSha256;
    requireCheck(bundleSha256, 'Verify the public downloaded installer with --actions-run before consuming upgrade evidence.');
    const receipt = await stage('public-upgrade', () => collectActionsVerification({ read: readApi, root, repo, candidate, release, expected,
      runId: values['upgrade-run'], verifier: values['verifier-sha'] || candidate, upgrading: true, bundleSha256,
    }));
    progress.data.upgrades ??= {}; progress.data.upgrades[receipt.oldVersion] = receipt; progress.save();
  }
  console.log(`${release.draft ? '草稿' : prerelease ? '预发布' : '正式'} Release ${release.assets.length} 项文件已完整下载并通过 SHA256/SHA512 校验：${release.html_url}`);
}

main().catch(error => {
  console.error(error.message);
  console.error('草稿可用 --upload / --verify-draft / --publish 继续；已发布版本用 pnpm release:verify 只读重试。独立核验远端版本可追加 --remote-only。');
  process.exitCode = 1;
});
