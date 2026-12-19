#!/usr/bin/env node
/** 启动活动控制器，按能力协商停机，并在真实启动故障后回滚。 / Start the active controller, negotiate shutdown and roll back on startup failure. */
import { networkFor, networkRuntime } from './network-client.mjs';
import { spawn } from 'node:child_process';
import { access, lstat, realpath } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatControllerExit, pointer, rollbackUpdate, validateInstallationPath, versionPath, verifyStagedRelease, waitForHealth } from './self-update.mjs';
import { requireReleaseHost, supportsControllerIpc, verifyReleaseManifest } from './release-manifest.mjs';

const { createServer } = networkFor('tool:launch');
const launcherRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const port = Number(process.env.SAKURA_PORT || 7337);
const hostOptions = { wslBackend: process.argv.includes('--wsl-backend') };
const capabilityWaitMs = 10_000;
const shutdownWaitMs = 120_000;
const forceWaitMs = 5_000;
let stopSignal;
let active;
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('端口无效');

/** 已验证的候选启动器只管理其实际暂存的原安装。 / A staged launcher may manage only the installation that owns its receipt and shared runtime links. */
async function launcherInstallation(requested) {
  const inferred = dirname(dirname(launcherRoot));
  const version = 'versions/' + basename(launcherRoot);
  const stagePath = basename(dirname(launcherRoot)) === 'versions' && /^versions\/[a-f0-9]{32}$/.test(version);
  if (requested === undefined && !stagePath) return { installation: launcherRoot };
  if (requested === undefined) {
    // A standalone checkout can also be placed in a directory named versions/<id>.
    try { await lstat(join(launcherRoot, '.sakura-verified.json')); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      try { await lstat(join(inferred, '.sakura-update', 'current.json')); }
      catch (pointerError) { if (pointerError.code === 'ENOENT') return { installation: launcherRoot }; throw pointerError; }
    }
  }
  if (requested !== undefined && (typeof requested !== 'string' || !requested.trim()))
    throw new Error('--installation-root 需要原安装目录');
  const installation = resolve(requested ?? inferred);
  if (!stagePath || relative(installation, launcherRoot).replaceAll('\\', '/') !== version)
    throw new Error('启动器必须位于指定安装目录的 versions/<32 位编号> 中');
  await verifyStagedRelease(installation, version, hostOptions);
  if (!await supportsControllerIpc(launcherRoot)) throw new Error('候选启动器缺少经核验的控制器关闭协议');
  for (const name of ['.tools', '.vendor']) {
    const owned = join(installation, name), linked = join(launcherRoot, name);
    await validateInstallationPath(installation, owned);
    if (!(await lstat(owned)).isDirectory() || !(await lstat(linked)).isSymbolicLink() ||
        relative(await realpath(owned), await realpath(linked)) !== '')
      throw new Error('候选运行时不属于指定的原安装目录：' + name);
  }
  // Staging alone does not switch the pointer. Require an actual activation before adopting the launcher.
  try { await validateInstallationPath(installation, join(installation, '.sakura-update', 'current.json')); }
  catch (error) {
    if (error.code === 'ENOENT') throw new Error('请先从原安装目录运行 npm run update:activate -- ' + version);
    throw error;
  }
  return { installation, verifiedVersion: version };
}

// 只接受一次明确的原安装根目录参数，未指定时由启动器推断。
// Accept at most one explicit installation root and otherwise let the launcher infer it.
function installationArgument() {
  const args = process.argv.slice(2);
  let requested;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg !== '--installation-root' && !arg.startsWith('--installation-root=')) continue;
    const value = arg === '--installation-root' ? args[++index] : arg.slice('--installation-root='.length);
    if (requested !== undefined || !value?.trim() || value.startsWith('--'))
      throw new Error('用法：node versions/<编号>/scripts/launch.mjs --installation-root <原安装目录>');
    requested = value;
  }
  return requested;
}

/** 拒绝将其他进程的健康应答当成本轮启动成功。 / Refuse health replies from an existing listener. */
async function requireFreePort() {
  const probe = createServer();
  await new Promise((done, fail) => probe.listen(port, '127.0.0.1', done).once('error', fail));
  await new Promise((done) => probe.close(done));
}

/** 仅管理 spawn 返回的句柄。从启动到 close 记录唯一结果，超时也不查找或重用 PID。 / Own only the spawned handle; settle once on close or an unconfirmed final deadline. */
function supervise(child, expectsControl) {
  let ready = false, legacy = false, requested;
  let delivered = false, forced = false, settled = false;
  let capabilityTimer, stopTimer;
  const completion = Promise.withResolvers();

  function finish(code, signal, confirmed) {
    if (settled) return;
    settled = true;
    clearTimeout(capabilityTimer);
    clearTimeout(stopTimer);
    completion.resolve({ code, signal, confirmed, forced });
  }

  function killOwned(signal) {
    if (child.exitCode !== null || child.signalCode !== null) return;
    try {
      if (!child.kill(signal)) console.error('控制器未确认收到 ' + signal);
    } catch (error) { console.error('终止控制器失败：' + error.message); }
  }

  function force() {
    forced = true;
    console.error('控制器关闭超时，清理未确认，强制结束本次子进程');
    killOwned('SIGKILL');
    stopTimer = setTimeout(() => {
      child.launchError = Object.assign(new Error('强制结束后仍未确认控制器退出，保留启动指针'), { code: 'CONTROLLER_EXIT_UNCONFIRMED' });
      if (child.connected) {
        try { child.disconnect(); } catch (error) { console.error('关闭控制通道失败：' + error.message); }
      }
      child.unref();
      finish(null, null, false);
    }, forceWaitMs);
  }

  function deliver() {
    if (!requested || delivered || settled || child.exitCode !== null || child.signalCode !== null) return;
    if (ready || expectsControl) {
      // A managed controller also closes on IPC disconnect. Allow its cleanup to finish on transport loss.
      if (!ready && child.connected) return;
      delivered = true;
      if (child.connected) {
        try {
          child.send({ type: 'sakura:shutdown', version: 1 }, error => {
            if (error && !settled) console.error('控制器关闭消息未确认：' + error.message);
          });
        } catch (error) { console.error('控制器关闭消息未确认：' + error.message); }
      }
      return;
    }
    if (!legacy && child.connected) return;
    delivered = true;
    if (process.platform === 'win32') {
      forced = true;
      console.error('旧控制器未声明 IPC 关闭能力，Windows 信号退出无法确认清理');
    }
    killOwned(requested);
  }

  function stop(signal) {
    if (requested || settled) return;
    requested = signal;
    stopTimer = setTimeout(force, shutdownWaitMs);
    if (!expectsControl) capabilityTimer = setTimeout(() => { legacy = true; deliver(); }, capabilityWaitMs);
    deliver();
  }

  child.on('error', error => { child.launchError = error; });
  // Stdio is inherited. Exit proves the process ended even when a separately disconnected IPC channel delays close.
  child.once('exit', (code, signal) => finish(code, signal, true));
  child.once('close', (code, signal) => finish(code, signal, true));
  child.on('message', message => {
    if (message?.type === 'sakura:control-ready' && message.version === 1) {
      ready = true;
      deliver();
    }
  });
  child.once('disconnect', () => {
    if (ready || expectsControl) stop('SIGTERM');
    deliver();
  });
  return {
    done: completion.promise, stop,
    healthy() {
      if (expectsControl && !ready) throw new Error('控制器已提供 HTTP 服务，但未确认声明的关闭协议');
      legacy = true;
      deliver();
    },
  };
}

/** 保留第一次停止请求；预检中收到信号也不会再启动服务或触发回滚。 / Retain the first stop intent, including during preflight and health checks. */
function requestStop(signal) {
  stopSignal ??= signal;
  active?.stop(stopSignal);
}

/** 观察健康和实际退出，先收妥失败候选，再允许 previous 接管。 / Observe health and actual close; reap a failed candidate before starting its predecessor. */
async function launch(installation, version, verifiedVersion) {
  const path = versionPath(installation, version);
  if (version !== '.' && version !== verifiedVersion) {
    await verifyReleaseManifest(path);
    await requireReleaseHost(path, hostOptions);
  }
  const entry = join(path, '.sakura-server', 'index.js');
  await access(entry);
  const expectsControl = await supportsControllerIpc(path);
  if (stopSignal) return;
  const child = spawn(process.execPath, [entry], {
    cwd: path, stdio: ['inherit', 'inherit', 'inherit', 'ipc'], windowsHide: true,
    // An unmarked Windows child needs the original parent Job. Marked children own cleanup on IPC EOF.
    detached: process.platform === 'win32' && expectsControl,
    env: { ...process.env, SAKURA_DATA_DIR: process.env.SAKURA_DATA_DIR || join(installation, '.data'),
      SAKURA_PORT: String(port), SAKURA_INSTALLATION_ROOT: installation, SAKURA_LAUNCHER_IPC: '1' },
  });
  const controller = supervise(child, expectsControl);
  active = controller;
  let startupError;
  try {
    try {
      await waitForHealth(child, port);
      controller.healthy();
    } catch (error) {
      startupError = error;
      controller.stop(stopSignal || 'SIGTERM');
    }
    const result = await controller.done;
    if (!result.confirmed) throw child.launchError;
    if (result.forced) console.error('控制器退出，清理未确认（' + formatControllerExit(result.code, result.signal) + '）');
    const exitCode = result.forced && result.code === 0 ? 1 : result.code ?? 1;
    if (startupError && !stopSignal) throw Object.assign(startupError, { exitCode: exitCode || 1 });
    if (!result.forced && !stopSignal && exitCode !== 0)
      console.error('控制器通过启动检查后异常退出（' + formatControllerExit(result.code, result.signal) + '）');
    return exitCode;
  } finally { active = undefined; }
}

/** 处理真实启动失败后的回滚，用户停机直接采用本轮控制器的退出状态。 / Roll back genuine startup failures; intentional stops preserve the controller's exit status. */
async function main(requestedRoot) {
  const interrupt = () => requestStop('SIGINT');
  const terminate = () => requestStop('SIGTERM');
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', terminate);
  if (process.channel) process.on('disconnect', terminate);
  try {
    if (process.connected === false) terminate();
    if (stopSignal) return;
    const { installation, verifiedVersion } = await launcherInstallation(
      requestedRoot === undefined ? installationArgument() : requestedRoot);
    if (!verifiedVersion) await requireReleaseHost(installation, hostOptions);
    if (stopSignal) return;
    await requireFreePort();
    const current = await pointer(installation);
    if (stopSignal) return;
    try { process.exitCode = await launch(installation, current.active, verifiedVersion) ?? process.exitCode; }
    catch (error) {
      // 取消回滚不能抹掉已观察到的失败。 / Cancelling recovery must preserve the observed failure.
      process.exitCode = error.exitCode ?? 1;
      if (error.code === 'CONTROLLER_EXIT_UNCONFIRMED') throw error;
      if (stopSignal) return;
      if (!current.previous) throw error;
      const cancelled = new Error('启动器已收到关闭请求');
      try {
        await rollbackUpdate(installation, () => { if (stopSignal) throw cancelled; }, current, hostOptions);
      } catch (rollbackError) {
        if (rollbackError === cancelled) return;
        if (rollbackError.code === 'UPDATE_POINTER_STALE' || rollbackError.code === 'UPDATE_POINTER_BUSY') {
          console.error('新版本启动失败，保留当前版本选择：' + rollbackError.message);
          return;
        }
        throw Object.assign(rollbackError, { exitCode: process.exitCode });
      }
      if (stopSignal) return;
      console.error('新版本启动失败，自动回滚：' + error.message);
      process.exitCode = await launch(installation, current.previous) ?? process.exitCode;
    }
  } finally {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', terminate);
    process.off('disconnect', terminate);
  }
}

/** 供命令行或已核验本模块的旧启动器在同一进程中调用。 / Enter from the CLI or from a launcher that verified this module before importing it. */
export async function runInstalledLauncher(originalRoot) {
  try { await main(originalRoot); }
  finally { await networkRuntime.close(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  void runInstalledLauncher().catch(error => { console.error(error); process.exitCode = error.exitCode ?? 1; });
