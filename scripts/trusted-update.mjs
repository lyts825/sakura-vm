/** 中文：认证发布者与本地更新包，执行前再次验证并持久化防重放记录。English: Authenticate publishers/local releases and revalidate before execution with durable replay protection. */
import { createHash, createPublicKey, randomUUID, verify } from 'node:crypto';
import { lstat, mkdir, open, readFile, readdir, realpath, rm } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pointer, versionPath, stageUpdate, activateUpdate, rollbackUpdate, validateInstallationPath } from './self-update.mjs';
import { ReleaseValidationError, requireReleaseHost, verifyCandidateGpgAssets, verifyReleaseManifest } from './release-manifest.mjs';

const signatureName = 'sakura-release-signature.json';
const hash = (value) => createHash('sha256').update(value).digest('hex');
const defaultTrust = () => ({ schemaVersion: 1, revision: 0, publishers: [], accepted: {} });
const trustPath = (installation) => join(installation, '.sakura-update', 'trusted-publishers.json');

export function signingPayload(envelope) {
  const { schemaVersion, keyId, source, version, fingerprint, sequence, issuedAt, expiresAt } = envelope;
  return JSON.stringify({ schemaVersion, keyId, source, version, fingerprint, sequence, issuedAt, expiresAt });
}
export function publisherKey(publicKey) {
  if (typeof publicKey !== 'string' || !publicKey.trim().startsWith('-----BEGIN PUBLIC KEY-----')) throw new Error('请提供 Ed25519 公钥，禁止私钥');
  const key = createPublicKey(publicKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('更新发布者必须使用 Ed25519 公钥');
  return { id: hash(key.export({ type: 'spki', format: 'der' })), publicKey: key.export({ type: 'spki', format: 'pem' }).toString() };
}
async function trust(installation) {
  await validateInstallationPath(installation, trustPath(installation), true);
  let state;
  try { state = JSON.parse(await readFile(trustPath(installation), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return defaultTrust(); throw error; }
  if (state.schemaVersion !== 1 || !Number.isSafeInteger(state.revision) || state.revision < 0 ||
      !Array.isArray(state.publishers) || !state.accepted || typeof state.accepted !== 'object') throw new Error('发布者信任存储无效');
  for (const publisher of state.publishers) {
    if (publisherKey(publisher.publicKey).id !== publisher.id || typeof publisher.source !== 'string' || typeof publisher.label !== 'string') throw new Error('发布者记录无效');
  }
  if (new Set(state.publishers.map((publisher) => publisher.id)).size !== state.publishers.length) throw new Error('发布者记录重复');
  for (const [id, record] of Object.entries(state.accepted)) {
    if (!/^[a-f0-9]{64}$/.test(id) || !record || !Number.isSafeInteger(record.sequence) || record.sequence < 1 ||
        typeof record.version !== 'string' || !/^[a-f0-9]{64}$/.test(record.fingerprint) ||
        (record.versions !== undefined && (!record.versions || typeof record.versions !== 'object' ||
          Object.values(record.versions).some((fingerprint) => typeof fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(fingerprint)))))
      throw new Error('已接受发行记录无效');
  }
  return state;
}
/** 中文：跨进程独占锁防止并发更新丢失信任状态。English: A cross-process exclusive lock prevents lost trust updates. */
async function locked(installation, work) {
  const folder = join(installation, '.sakura-update');
  await validateInstallationPath(installation, folder, true); await mkdir(folder, { recursive: true });
  const lock = join(folder, 'trusted-update.lock');
  let handle;
  try { handle = await open(lock, 'wx'); }
  catch (error) { if (error.code === 'EEXIST') throw new Error('其他可信更新正在运行；若进程已退出，请核对后移除 trusted-update.lock'); throw error; }
  try { return await work(); } finally { await handle.close(); await validateInstallationPath(installation, lock); await rm(lock, { force: true }); }
}
async function saveTrust(installation, state, check = () => {}) {
  const { rename } = await import('node:fs/promises');
  const file = trustPath(installation), temp = file + '.' + randomUUID() + '.tmp';
  await validateInstallationPath(installation, file, true);
  // Open outside the cleanup scope: a colliding path was not created by this operation.
  const handle = await open(temp, 'wx', 0o600);
  let identity, workError, workFailed = false;
  try {
    identity = await handle.stat();
    await handle.writeFile(JSON.stringify(state, null, 2) + '\n');
    await handle.close();
    await check(); await validateInstallationPath(installation, file, true);
    // Path validation yields; permission must still hold when publishing the new state.
    await check(); await rename(temp, file);
  } catch (error) {
    workFailed = true; workError = error; throw error;
  } finally {
    try {
      await handle.close();
      await validateInstallationPath(installation, temp, true);
      const current = await lstat(temp).catch((error) => { if (error.code === 'ENOENT') return null; throw error; });
      if (current) {
        if (!identity || current.dev !== identity.dev || current.ino !== identity.ino)
          throw new Error('信任配置临时文件归属已变化，保留原路径供核对');
        await rm(temp);
      }
    } catch (cleanupError) {
      if (workFailed) throw new AggregateError([workError, cleanupError],
        `${workError?.message ?? String(workError)}；信任配置临时文件清理失败：${cleanupError.message}`);
      throw cleanupError;
    }
  }
}
function requireRevision(state, revision) {
  if (state.revision !== revision) throw new Error('发布者信任配置已变化，请刷新后重试');
}
/** 中文：先保存接受上限，再允许启用；崩溃恢复的候选复用也必须补齐记录。English: Persist the acceptance floor before activation; recovered candidate reuse must repair this record too. */
async function rememberAccepted(installation, state, source, check = () => {}) {
  const previous = state.accepted[source.envelope.keyId];
  if (previous?.sequence === source.envelope.sequence && previous?.fingerprint === source.manifest.fingerprint &&
      previous?.versions?.[source.manifest.version] === source.manifest.fingerprint) return;
  state.accepted[source.envelope.keyId] = { sequence: source.envelope.sequence,
    version: source.manifest.version, fingerprint: source.manifest.fingerprint,
    versions: { ...previous?.versions, [source.manifest.version]: source.manifest.fingerprint } };
  state.revision++; await saveTrust(installation, state, check);
}
export async function changePublisher(installation, input, check = () => {}) {
  return locked(installation, async () => {
    const state = await trust(installation); requireRevision(state, input.revision);
    if (input.action === 'add-publisher') {
      const key = publisherKey(input.publicKey);
      if (state.publishers.some((publisher) => publisher.id === key.id)) throw new Error('此公钥已登记；修改来源需先撤销旧记录');
      state.publishers.push({ ...key, label: input.label, source: new URL(input.source).href });
    } else state.publishers = state.publishers.filter((publisher) => publisher.id !== input.id);
    await check(); state.revision++; await saveTrust(installation, state, check);
  });
}
function verifyEnvelope(envelope, manifest, state, now = Date.now(), allowOlder = false) {
  if (!envelope || envelope.schemaVersion !== 1 || !/^[a-f0-9]{64}$/.test(envelope.keyId) ||
      typeof envelope.source !== 'string' || !Number.isSafeInteger(envelope.sequence) || envelope.sequence < 1 ||
      typeof envelope.signature !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(envelope.signature) ||
      !Number.isFinite(Date.parse(envelope.issuedAt)) || !Number.isFinite(Date.parse(envelope.expiresAt)) ||
      Date.parse(envelope.issuedAt) > now + 300_000 || Date.parse(envelope.expiresAt) <= now ||
      Date.parse(envelope.expiresAt) <= Date.parse(envelope.issuedAt)) throw new ReleaseValidationError('发行签名格式或有效期无效');
  const publisher = state.publishers.find((entry) => entry.id === envelope.keyId && entry.source === envelope.source);
  if (!publisher) throw new ReleaseValidationError('发布者或来源尚未受信任');
  if (envelope.fingerprint !== manifest.fingerprint || envelope.version !== manifest.version) throw new ReleaseValidationError('签名与发行清单不匹配');
  if (!verify(null, Buffer.from(signingPayload(envelope)), publisher.publicKey, Buffer.from(envelope.signature, 'base64'))) throw new ReleaseValidationError('发行发布者签名校验失败');
  const accepted = state.accepted[envelope.keyId];
  if (accepted?.versions?.[envelope.version] && accepted.versions[envelope.version] !== envelope.fingerprint)
    throw new ReleaseValidationError('同一发行版本的内容指纹发生变化');
  if (!allowOlder && accepted && (envelope.sequence < accepted.sequence ||
      (envelope.sequence === accepted.sequence && (envelope.fingerprint !== accepted.fingerprint || envelope.version !== accepted.version))))
    throw new ReleaseValidationError('发行序号回退或同序号内容发生变化');
  return publisher;
}
async function verified(directory, state, allowOlder = false) {
  const info = await lstat(directory);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new ReleaseValidationError('发行包必须是普通目录');
  const manifest = await verifyReleaseManifest(directory);
  const signatureInfo = await lstat(join(directory, signatureName));
  if (!signatureInfo.isFile() || signatureInfo.isSymbolicLink()) throw new ReleaseValidationError('发行签名必须是普通文件');
  const envelope = JSON.parse(await readFile(join(directory, signatureName), 'utf8'));
  const publisher = verifyEnvelope(envelope, manifest, state, Date.now(), allowOlder);
  return { manifest, envelope, publisher };
}
export async function checkTrustedUpdate(installation, source) {
  const state = await trust(installation), path = await realpath(source);
  const result = await verified(path, state);
  return { path, revision: state.revision, ...result };
}
// 只向候选列表提供可公开的固定诊断。系统异常可能包含绝对路径，解析器可能回显文件片段。
function candidateIssue(error) {
  if (error instanceof ReleaseValidationError) return error.message;
  if (error?.code === 'ENOENT') {
    if (typeof error.path === 'string') {
      switch (basename(error.path)) {
        case 'sakura-release.json': return '缺少发行清单';
        case signatureName: return '缺少发行签名';
        case '.sakura-verified.json': return '缺少候选健康记录';
      }
    }
    return '发行包文件不完整';
  }
  if (error?.code === 'EACCES' || error?.code === 'EPERM') return '无法读取候选文件，请核对访问权限';
  if (error instanceof SyntaxError) return '发行清单、签名或健康记录格式错误';
  return '无法核对版本目录或发行文件，请检查后重新暂存';
}

async function describe(installation, path, state) {
  const entry = { path, verified: false };
  try {
    const directory = versionPath(installation, path);
    await validateInstallationPath(installation, directory);
    const result = await verified(directory, state, true);
    await validateInstallationPath(installation, join(directory, '.sakura-verified.json'));
    const marker = JSON.parse(await readFile(join(directory, '.sakura-verified.json'), 'utf8'));
    if (!marker || marker.fingerprint !== result.manifest.fingerprint) throw new ReleaseValidationError('候选健康记录无效');
    if (path !== '.') await verifyCandidateGpgAssets(directory, result.manifest);
    return { ...entry, verified: true, version: result.manifest.version, fingerprint: result.manifest.fingerprint,
      publisher: result.publisher.label, source: result.publisher.source };
  } catch (error) { return { ...entry, error: '未认证或不可用：' + candidateIssue(error) }; }
}
export async function trustedUpdateView(installation) {
  const state = await trust(installation), current = await pointer(installation);
  await validateInstallationPath(installation, join(installation, 'versions'), true);
  const entries = await readdir(join(installation, 'versions'), { withFileTypes: true }).catch((error) => {
    if (error.code === 'ENOENT') return []; throw error;
  });
  const candidates = [];
  for (const entry of entries) if (/^[a-f0-9]{32}$/.test(entry.name)) candidates.push(await describe(installation, 'versions/' + entry.name, state));
  const status = path => candidates.find(candidate => candidate.path === path) ?? describe(installation, path, state);
  return { trustRevision: state.revision, publishers: state.publishers, candidates,
    active: await status(current.active), previous: current.previous ? await status(current.previous) : null };
}
export async function stageTrustedUpdate(installation, input, options = {}) {
  return locked(installation, async () => {
    const state = await trust(installation); requireRevision(state, input.revision);
    const selected = await realpath(input.path), source = await verified(selected, state);
    if (source.manifest.fingerprint !== input.fingerprint) throw new Error('候选发行包已变化，请重新检查');
    await requireReleaseHost(installation);
    await requireReleaseHost(selected);
    // 中文：仅精确重复的已暂存内容可以复用。English: Only an exactly matching, verified stage can be reused.
    const current = await trustedUpdateView(installation);
    for (const candidate of current.candidates) if (candidate.verified && candidate.fingerprint === input.fingerprint) {
      const old = await verified(versionPath(installation, candidate.path), state);
      if (signingPayload(old.envelope) === signingPayload(source.envelope)) {
        await rememberAccepted(installation, state, source); return candidate;
      }
    }
    const result = await stageUpdate(selected, installation, { ...options,
      verifyCandidate: async (candidate) => {
        const { writeFile } = await import('node:fs/promises');
        await writeFile(join(candidate, signatureName), JSON.stringify(source.envelope) + '\n', { flag: 'wx' });
        await verified(candidate, state);
      } });
    await rememberAccepted(installation, state, source);
    return result;
  });
}
// 在等候信任库锁之前记录当前版本，候选检查完成后仍需匹配。
// Capture the selected version before waiting for trust state and require it to match after validation.
export async function activateTrustedUpdate(installation, input, check = () => {}) {
  const current = await pointer(installation);
  return locked(installation, async () => {
    const state = await trust(installation); requireRevision(state, input.revision);
    const path = versionPath(installation, input.path);
    await validateInstallationPath(installation, path);
    const candidate = await verified(path, state);
    await requireReleaseHost(installation);
    await requireReleaseHost(path);
    const health = await describe(installation, input.path, state);
    if (!health.verified) throw new Error(health.error || '候选健康记录无效');
    await rememberAccepted(installation, state, candidate, check);
    await check(); return activateUpdate(input.path, installation, check, current);
  });
}
// 校验信任版本和指定的回退目标，再交由统一回滚流程复核文件。
// Check trust revision and intended target before the shared rollback flow verifies the files.
export async function rollbackTrustedUpdate(installation, input, check = () => {}) {
  const current = await pointer(installation);
  return locked(installation, async () => {
    const state = await trust(installation); requireRevision(state, input.revision);
    if (!current.previous || current.previous !== input.expectedPrevious) throw new Error('回退目标已变化，请刷新后重试');
    const previous = await describe(installation, current.previous, state);
    if (!previous.verified && !input.acknowledgeUnverified) throw new Error('回退版本未认证，需要明确确认');
    // Acknowledgement only covers publisher status. The common rollback path still checks the files.
    await check(); return rollbackUpdate(installation, check, current);
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [action, installation, serialized] = process.argv.slice(2);
  try {
    if (action !== 'stage' || !installation || !serialized) throw new Error('仅支持受控 stage 操作');
    console.log(JSON.stringify(await stageTrustedUpdate(resolve(installation), JSON.parse(serialized))));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
