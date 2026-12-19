#!/usr/bin/env node
/** 自更新预检、暂存、激活与回滚，校验发行摘要并用隔离数据目录进行候选健康检查，再替换活动版本指针。
 * Preflight, stage, activate and roll back verified releases; run isolated candidate health before replacing the active pointer. */
import { networkFor, networkRuntime } from './network-client.mjs';
const updateNetwork = networkFor('tool:self-update');
const { fetch, createServer } = updateNetwork;
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cp, lstat, mkdir, mkdtemp, open, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { copyReleaseEntry, inside, releaseEntriesFor, requireReleaseHost, supportsControllerIpc, verifyCandidateGpgAssets, verifyReleaseManifest } from './release-manifest.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));

/** 中文：逐层拒绝安装根及受管路径中的链接，缺失路径只允许后续受控创建。English: Reject links at every installation/managed-path component; missing tails may only be created by the caller. */
export async function validateInstallationPath(installation, target = installation, allowMissing = false) {
  const base = resolve(installation), path = resolve(target);
  if (path !== base && !inside(base, path)) throw new Error('更新路径越界');
  const rootInfo = await lstat(base);
  const canonical = await realpath(base);
  const normalize = (value) => process.platform === 'win32' ? value.toLowerCase() : value;
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink() || normalize(canonical) !== normalize(base)) throw new Error('安装根不能包含链接');
  const segments = relative(base, path).split(/[\\/]/).filter(Boolean);
  let cursor = base;
  for (let index = 0; index < segments.length; index++) {
    cursor = join(cursor, segments[index]);
    let info;
    try { info = await lstat(cursor); }
    catch (error) { if (allowMissing && error.code === 'ENOENT') return; throw error; }
    if (info.isSymbolicLink() || (!info.isDirectory() && !info.isFile()) || (index < segments.length - 1 && !info.isDirectory()))
      throw new Error('更新路径不能包含链接或特殊文件');
    if (normalize(await realpath(cursor)) !== normalize(cursor)) throw new Error('更新路径不能包含链接');
  }
}

/** 在受管网络代理环境中启动外部工具并等待成功，finally 关闭本轮代理租约，启动或非零退出抛错。
 * Run external tools with the managed proxy environment, await success and close this proxy lease in finally; spawn/nonzero failures throw. */
async function run(command, args, cwd) {
  const proxy = await updateNetwork.proxyEnvironment();
  try {
    const child = spawn(command, args, { cwd, stdio: 'inherit', windowsHide: true,
      env: { ...process.env, ...proxy.env } });
    return await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`${command} 退出码 ${code}`)));
    });
  } finally { await proxy.close(); }
}

/** 短暂绑定 IPv4 回环端口取得可用性结论并关闭 listener，不能以既有服务响应证明端口属于候选。
 * Probe port availability by briefly binding IPv4 loopback and closing the listener, without accepting existing service replies as candidate ownership. */
export async function portAvailable() {
  const server = createServer();
  await new Promise((done, fail) => server.listen(0, '127.0.0.1', done).once('error', fail));
  const port = server.address().port;
  await new Promise((done) => server.close(done));
  return port;
}

/** 保留原退出值，并为 Windows 高位状态码补充十六进制和运行时信息。
 * Keep the original exit value and identify high-bit Windows statuses in hex with runtime details. */
export function formatControllerExit(code, signal) {
  if (process.platform === 'win32' && Number.isInteger(code) && (code >>> 0) >= 0x80000000)
    return `${code} / 0x${(code >>> 0).toString(16).toUpperCase()}，Node.js ${process.version} ${process.arch}`;
  return String(code ?? signal ?? 'unknown');
}

/** 在总截止内检查子进程存活及连续健康窗口；启动错误、退出或超时失败，避免瞬时健康即激活。
 * Require child liveness and a continuous health window within the deadline; spawn errors, exit or timeout fail instead of accepting momentary health. */
export async function waitForHealth(child, port, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  let readySince = 0;
  while (Date.now() < deadline) {
    if (child.launchError) throw child.launchError;
    if (child.exitCode !== null || child.signalCode !== null)
      throw new Error(`候选服务提前退出（${formatControllerExit(child.exitCode, child.signalCode)}）`);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/access/status`,
        { signal: AbortSignal.timeout(1000) });
      if (response.ok) {
        const state = await response.json();
        if (typeof state.enabled === 'boolean' && typeof state.session?.locked === 'boolean') {
          if (!readySince) readySince = Date.now();
          if (Date.now() - readySince >= 2000) return state;
        } else readySince = 0;
      } else readySince = 0;
    } catch { readySince = 0; }
    await delay(200);
  }
  throw new Error('候选服务未通过 60 秒启动健康检查');
}

/** 等待自有进程的退出，截止计时器随结果释放，不留下影响 CLI 退出的延迟。
 * Wait for the owned process to exit and release the deadline timer when either result settles. */
async function exitedWithin(completion, timeoutMs) {
  let timer;
  try {
    return await Promise.race([completion, new Promise((done) => { timer = setTimeout(() => done(null), timeoutMs); })]);
  } finally { clearTimeout(timer); }
}

/** 隔离健康检查之后分别确认候选退出与清理完成；现代控制器使用私有 IPC，任一未确认都保留本轮数据。
 * Confirm candidate exit and cleanup separately after isolated health; modern controllers use private IPC and retain data when either remains unconfirmed. */
export async function canary(candidate, installation = root, options = {}) {
  await validateInstallationPath(installation, join(installation, '.sakura-update'));
  const expectsControl = await supportsControllerIpc(candidate);
  const temp = await mkdtemp(join(installation, '.sakura-update', 'canary-'));
  if (!inside(join(installation, '.sakura-update'), temp)) throw new Error('临时目录越界');
  const failures = [];
  const completion = Promise.withResolvers();
  let child, processExited = false, cleanupConfirmed = false, ready = false;
  const finished = (code, signal) => { processExited = true; completion.resolve({ code, signal }); };
  try {
    const port = await portAvailable();
    child = spawn(process.execPath, [join(candidate, '.sakura-server', 'index.js')], {
      cwd: candidate, windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      detached: process.platform === 'win32' && expectsControl,
      env: { ...process.env, SAKURA_DATA_DIR: join(temp, 'data'), SAKURA_PORT: String(port), SAKURA_LAUNCHER_IPC: '1' },
    });
    child.on('error', (error) => { child.launchError = error; });
    child.once('exit', finished);
    child.once('close', finished);
    child.on('message', (message) => {
      if (message?.type === 'sakura:control-ready' && message.version === 1) ready = true;
    });
    await waitForHealth(child, port, options.healthTimeoutMs);
    if (expectsControl && !ready) throw new Error('候选服务未确认声明的关闭协议');
  } catch (error) { failures.push(error); }
  if (child) {
    try {
      if (!processExited) {
        if (ready && child.connected) {
          child.send({ type: 'sakura:shutdown', version: 1 }, (error) => {
            if (error && child.connected) {
              try { child.disconnect(); }
              catch (disconnectError) { failures.push(new Error('候选关闭通道失败：' + disconnectError.message, { cause: disconnectError })); }
            }
          });
        } else if (expectsControl || ready) {
          // IPC EOF also closes a controller whose startup has not installed its message handler yet.
          if (child.connected) child.disconnect();
        } else child.kill('SIGTERM');
      }
    } catch (error) { failures.push(new Error('候选停止请求失败：' + error.message, { cause: error })); }
    let result = await exitedWithin(completion.promise, options.shutdownTimeoutMs ?? 120_000);
    if (!result) {
      try { child.kill('SIGKILL'); }
      catch (error) { failures.push(new Error('候选强制停止失败：' + error.message, { cause: error })); }
      result = await exitedWithin(completion.promise, options.forceTimeoutMs ?? 5000);
      if (!result) {
        failures.push(Object.assign(new Error(`候选退出未确认，保留候选 ${candidate} 和隔离数据 ${temp}`), { code: 'CANARY_EXIT_UNCONFIRMED' }));
        if (child.connected) {
          try { child.disconnect(); } catch (error) { failures.push(error); }
        }
        child.unref();
      } else failures.push(Object.assign(new Error(`候选关闭超时并被强制结束，清理未确认（${formatControllerExit(result.code, result.signal)}）。保留候选 ${candidate} 和隔离数据 ${temp}`), { code: 'CANARY_CLEANUP_UNCONFIRMED' }));
    } else if (child.pid && (expectsControl || ready
      ? result.code !== 0 || result.signal !== null
      : result.code !== 0 && result.signal !== 'SIGTERM')) {
      failures.push(Object.assign(new Error(`候选关闭失败（${formatControllerExit(result.code, result.signal)}），清理未确认。保留候选 ${candidate} 和隔离数据 ${temp}`), { code: 'CANARY_CLEANUP_UNCONFIRMED' }));
    } else cleanupConfirmed = true;
  }
  // Process exit alone does not prove that the controller released its resources.
  if (!child || (processExited && cleanupConfirmed)) {
    try {
      await validateInstallationPath(installation, temp);
      await rm(temp, { recursive: true, force: true });
    } catch (error) { failures.push(error); }
  }
  if (failures.length) {
    const failure = failures.length === 1 ? failures[0]
      : new AggregateError(failures, failures.map((error) => error.message).join('；'));
    if (failures.some((error) => error.code === 'CANARY_EXIT_UNCONFIRMED')) failure.code = 'CANARY_EXIT_UNCONFIRMED';
    else if (failures.some((error) => error.code === 'CANARY_CLEANUP_UNCONFIRMED')) failure.code = 'CANARY_CLEANUP_UNCONFIRMED';
    throw failure;
  }
}

/** 仅允许当前根或 versions 下固定 32 位十六进制目录，拒绝点段、绝对路径与逃逸。
 * Allow only the installation root or fixed 32-hex directories under versions, rejecting dot segments/absolute paths/escape. */
export function versionPath(installation, value) {
  if (value === '.') return installation;
  if (typeof value !== 'string' || !/^versions\/[a-f0-9]{32}$/.test(value))
    throw new Error('升级指针路径无效');
  const path = join(installation, ...value.split('/'));
  if (!inside(join(installation, 'versions'), path)) throw new Error('升级路径越界');
  return path;
}

/** 读取活动/previous 指针并验证每个版本路径，缺失时使用当前根，畸形记录拒绝。
 * Read/validate active and previous version pointers, defaulting to the installation root only on absence and rejecting malformed records. */
export async function pointer(installation = root) {
  const file = join(installation, '.sakura-update', 'current.json');
  await validateInstallationPath(installation, file, true);
  let value;
  try { value = JSON.parse(await readFile(file, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return { active: '.', previous: null };
    throw error;
  }
  if (value.schemaVersion !== 1 || typeof value.active !== 'string' ||
      !(value.previous === null || typeof value.previous === 'string'))
    throw new Error('升级指针记录无效');
  versionPath(installation, value.active);
  if (value.previous !== null) versionPath(installation, value.previous);
  return value;
}

/** 对本次独占创建的文件持有清理责任，保留原错误和清理错误。
 * Clean up only this exclusively created file and retain both work and cleanup failures. */
async function withOwnedUpdateFile(installation, file, handle, work) {
  let identity, workError, workFailed = false;
  try {
    identity = await handle.stat();
    return await work(handle);
  } catch (error) {
    workFailed = true; workError = error; throw error;
  } finally {
    try {
      await handle.close();
      await validateInstallationPath(installation, file, true);
      const current = await lstat(file).catch(error => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (current) {
        if (!identity || current.dev !== identity.dev || current.ino !== identity.ino)
          throw new Error('更新临时文件归属已变化，保留原路径供核对');
        await rm(file);
      }
    } catch (cleanupError) {
      if (workFailed) throw new AggregateError([workError, cleanupError],
        (workError?.message ?? String(workError)) + '；更新临时文件清理失败：' + cleanupError.message);
      throw cleanupError;
    }
  }
}

// 核对请求开始时的版本选择，防止慢请求覆盖先完成的切换。
// Match the initial selection so a delayed request cannot overwrite a newer switch.
async function requireCurrent(installation, expected) {
  if (expected !== undefined && JSON.stringify(await pointer(installation)) !== JSON.stringify(expected))
    throw Object.assign(new Error('启动版本已变化，保留当前选择；请刷新后重试'), { code: 'UPDATE_POINTER_STALE' });
}

/** 串行发布版本指针；带原指针的请求拒绝覆盖较新的选择。
 * Serialize pointer publication and reject stale operations before replacing a newer selection. */
export async function setPointer(installation, active, previous, check = () => {}, expected = undefined) {
  versionPath(installation, active);
  if (previous !== null) versionPath(installation, previous);
  const folder = join(installation, '.sakura-update');
  await validateInstallationPath(installation, folder, true);
  await mkdir(folder, { recursive: true });
  const lock = join(folder, 'current.lock');
  await validateInstallationPath(installation, lock, true);
  let lockHandle;
  try { lockHandle = await open(lock, 'wx', 0o600); }
  catch (error) {
    if (error.code === 'EEXIST')
      throw Object.assign(new Error('其他版本切换正在运行；若进程已退出，请核对后移除 current.lock'),
        { code: 'UPDATE_POINTER_BUSY' });
    throw error;
  }
  // Only successful wx creation transfers cleanup ownership to this operation.
  return withOwnedUpdateFile(installation, lock, lockHandle, async () => {
    await lockHandle.writeFile(JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString() }) + '\n');
    await check();
    await requireCurrent(installation, expected);
    await validateInstallationPath(installation, join(folder, 'current.json'), true);
    const temp = join(folder, 'current-' + randomUUID() + '.tmp');
    if (!inside(folder, temp)) throw new Error('升级指针越界');
    const handle = await open(temp, 'wx', 0o600);
    return withOwnedUpdateFile(installation, temp, handle, async () => {
      const selected = { schemaVersion: 1, active, previous, switchedAt: new Date().toISOString() };
      await handle.writeFile(JSON.stringify(selected) + '\n');
      await handle.sync();
      await handle.close();
      await check(); await validateInstallationPath(installation, join(folder, 'current.json'), true);
      // Path validation yields; recheck cancellation immediately before publication.
      await check();
      await rename(temp, join(folder, 'current.json'));
      return selected;
    });
  });
}

/** 要求版本准备脚本字节一致，复用已核实工具目录并以 npm ci 禁用生命周期脚本安装生产依赖。
 * Require identical runtime preparation scripts, reuse validated tool directories and install production dependencies with npm ci lifecycle scripts disabled. */
async function prepareRuntime(candidate, installation) {
  const expected = await readFile(join(installation, 'scripts', 'versions.mjs'), 'utf8');
  const actual = await readFile(join(candidate, 'scripts', 'versions.mjs'), 'utf8');
  if (expected !== actual)
    throw new Error('此更新改变了 QEMU/PosixLoom 版本；请先使用完整安装流程更新运行时');
  for (const name of ['.vendor', '.tools']) {
    const source = join(installation, name);
    const info = await lstat(source);
    if (!info.isDirectory()) throw new Error(`本机运行时目录无效：${name}`);
    await symlink(source, join(candidate, name), process.platform === 'win32' ? 'junction' : 'dir');
  }
}

/** 完整核实发行清单后复制到新候选目录，再核实副本、准备运行时与隔离健康检查；失败清理本次暂存。
 * Verify the full release manifest, copy to a fresh candidate, reverify/prepare runtime/run isolated health and clean this stage on failure. */
export async function stageUpdate(source, installation = root, options = {}) {
  // 候选先复制到新版本目录并再次验摘要；使用独立数据目录预检，成功后才允许修改活动指针。
  const selected = await realpath(source);
  const manifest = await verifyReleaseManifest(selected);
  await requireReleaseHost(installation);
  await requireReleaseHost(selected);
  await validateInstallationPath(installation, join(installation, 'versions'), true);
  await validateInstallationPath(installation, join(installation, '.sakura-update'), true);
  await mkdir(join(installation, 'versions'), { recursive: true });
  await mkdir(join(installation, '.sakura-update'), { recursive: true });
  const id = randomUUID().replaceAll('-', '');
  const candidate = versionPath(installation, `versions/${id}`);
  await mkdir(candidate);
  await validateInstallationPath(installation, candidate);
  try {
    for (const entry of releaseEntriesFor(manifest.schemaVersion))
      await copyReleaseEntry(selected, candidate, entry);
    await cp(join(selected, 'sakura-release.json'), join(candidate, 'sakura-release.json'));
    const copied = await verifyReleaseManifest(candidate);
    if (copied.fingerprint !== manifest.fingerprint) throw new Error('复制期间发行包发生变化，请重新检查');
    await requireReleaseHost(candidate);
    // 中文：可信入口在任何依赖安装或候选执行之前复核副本签名。English: Trusted callers revalidate the copied signature before dependency installation or candidate execution.
    if (options.verifyCandidate) await options.verifyCandidate(candidate);
    await prepareRuntime(candidate, installation);
    if (!options.skipInstall) {
      if (process.platform === 'win32')
        await run(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c',
          'npm ci --omit=dev --ignore-scripts'], candidate);
      else await run('npm', ['ci', '--omit=dev', '--ignore-scripts'], candidate);
    }
    if (!options.skipCanary) await canary(candidate, installation, options);
    await writeFile(join(candidate, '.sakura-verified.json'),
      JSON.stringify({ fingerprint: manifest.fingerprint, checkedAt: new Date().toISOString() }) + '\n');
    return { version: manifest.version, fingerprint: manifest.fingerprint,
      path: relative(installation, candidate).replaceAll('\\', '/') };
  } catch (error) {
    if (['CANARY_EXIT_UNCONFIRMED', 'CANARY_CLEANUP_UNCONFIRMED'].includes(error.code)) throw error;
    // Only this freshly created, checked path is removed. Existing versions and user data are untouched.
    if (!inside(join(installation, 'versions'), candidate)) throw error;
    await validateInstallationPath(installation, candidate);
    await rm(candidate, { recursive: true, force: true });
    throw error;
  }
}

/** 执行前重验暂存目录、发行指纹、目标主机和健康回执。 / Revalidate a staged release's location, fingerprint, host and health receipt before execution. */
async function stagedRelease(installation, version, hostOptions) {
  const candidate = versionPath(installation, version);
  await validateInstallationPath(installation, candidate);
  if (version === '.') throw new Error('请选择已预检的新版本');
  const manifest = await verifyReleaseManifest(candidate);
  await requireReleaseHost(installation, hostOptions);
  await requireReleaseHost(candidate, hostOptions);
  const info = await lstat(candidate);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('候选版本目录不是普通目录');
  await validateInstallationPath(installation, join(candidate, '.sakura-verified.json'));
  const verified = JSON.parse(await readFile(join(candidate, '.sakura-verified.json'), 'utf8'));
  if (verified.fingerprint !== manifest.fingerprint) throw new Error('候选版本的验证记录不匹配');
  return { candidate, manifest };
}

// 返回经过主机、清单和预检记录核对的暂存目录。
// Return the staged path after host, manifest and preflight checks.
export async function verifyStagedRelease(installation, version, hostOptions) {
  return (await stagedRelease(installation, version, hostOptions)).candidate;
}

/** 在检查候选版本前记录当前选择，受信更新器可以传入已记录的值。
 * Capture the selection before candidate checks, including those made by the trusted updater. */
export async function activateUpdate(version, installation = root, check = () => {}, expected) {
  const before = expected ?? await pointer(installation);
  const { candidate, manifest } = await stagedRelease(installation, version);
  await verifyCandidateGpgAssets(candidate, manifest);
  await check();
  if (before.active === version) {
    await requireCurrent(installation, before);
    return before;
  }
  return setPointer(installation, version, before.active, check, before);
}

/** 在移除回滚记录前核对原目标。旧源码根目录允许没有暂存预检记录。
 * The previous target must be usable before the pointer loses its fallback.
 * Source checkouts and older unmarked roots have no staged health receipt. */
async function verifyRollbackTarget(installation, version, hostOptions) {
  const path = versionPath(installation, version);
  await validateInstallationPath(installation, path);
  if (version !== '.') {
    const { manifest } = await stagedRelease(installation, version, hostOptions);
    await verifyCandidateGpgAssets(path, manifest);
  } else {
    const target = await requireReleaseHost(installation, hostOptions);
    const packaged = await lstat(join(path, 'sakura-release.json')).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    if (target || packaged) {
      const manifest = await verifyReleaseManifest(path);
      await verifyCandidateGpgAssets(path, manifest);
    }
  }
  const entry = join(path, '.sakura-server', 'index.js');
  await validateInstallationPath(installation, entry);
  const info = await lstat(entry);
  if (!info.isFile() || !info.size) throw new Error('回滚目标缺少有效的控制器入口');
  await supportsControllerIpc(path);
}

// 验证回滚目标，持锁复核原选择后再消耗上一个版本记录。
// Validate the fallback and recheck the original selection under lock before consuming it.
export async function rollbackUpdate(installation = root, check = () => {}, expected, hostOptions) {
  const before = expected ?? await pointer(installation);
  if (!before.previous) throw new Error('没有可回滚的上一个版本');
  await verifyRollbackTarget(installation, before.previous, hostOptions);
  await check();
  return setPointer(installation, before.previous, null, check, before);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [action, argument] = process.argv.slice(2);
  try {
    if (action === 'status') console.log(JSON.stringify(await pointer(), null, 2));
    else if (action === 'check') {
      const manifest = await verifyReleaseManifest(await realpath(argument));
      console.log(JSON.stringify({ version: manifest.version, fingerprint: manifest.fingerprint,
        files: manifest.files.length }, null, 2));
    }
    else if (action === 'stage') console.log(JSON.stringify(await stageUpdate(argument), null, 2));
    else if (action === 'activate') console.log(JSON.stringify(await activateUpdate(argument), null, 2));
    else if (action === 'rollback') console.log(JSON.stringify(await rollbackUpdate(), null, 2));
    else throw new Error('用法：node scripts/self-update.mjs <status|check 包目录|stage 包目录|activate versions/编号|rollback>');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
  finally { await networkRuntime.close(); }
}
