/**
 * 模块职责：检查并执行受限客户机命令，核对原启动身份并收集系统调用限制结果。
 * Module purpose: Checks/runs restricted guest commands against original boot identity and records syscall policy results.
 */
import type { WorkspacesV1 } from './service-contracts/v1.ts';
import { z } from 'zod';
import { AppError } from '../../../packages/contracts/src/errors.ts';
import { quote } from './shell.ts';
import type { VmAccess as Machines } from './vm-access.ts';
import { Workspaces } from './workspaces.ts';
import { SyscallProjectTasks, type SyscallProjectTaskOptions } from './syscall-project-task.ts';
import { createHash } from 'node:crypto';

export const syscallProfileInput = z.object({
  mode: z.enum(['status', 'install', 'run']).default('status'),
  profile: z.enum(['restricted', 'networkless']).default('restricted'),
  command: z.string().min(1).max(512).optional(),
  args: z.array(z.string().max(4096)).max(32).default([]),
  confirmed: z.boolean().default(false),
  timeoutSeconds: z.number().int().min(1).max(300).default(60),
}).strict();

const helper = String.raw`#!/usr/bin/env python3
import ctypes
import errno
import json
import os
import signal
import socket
import sys
import time

import seccomp

ADMIN = (
    'mount', 'umount2', 'pivot_root', 'ptrace', 'bpf', 'keyctl',
    'add_key', 'request_key', 'init_module', 'finit_module',
    'delete_module', 'kexec_load', 'kexec_file_load', 'reboot',
    'swapon', 'swapoff', 'setns', 'unshare', 'userfaultfd',
    'perf_event_open', 'open_by_handle_at', 'name_to_handle_at',
    'iopl', 'ioperm', 'acct', 'syslog', 'clone3',
    'io_uring_setup', 'io_uring_enter', 'io_uring_register',
)
NETWORK = (
    'socket', 'socketpair', 'connect', 'bind', 'listen',
    'accept', 'accept4', 'sendto', 'recvfrom', 'sendmsg', 'recvmsg',
)
CLONE_NAMESPACE_FLAGS = (
    0x00020000, 0x02000000, 0x04000000, 0x08000000,
    0x10000000, 0x20000000, 0x40000000,
)

def status():
    fields = {}
    with open('/proc/self/status', encoding='ascii') as source:
        for line in source:
            if line.startswith(('Seccomp:', 'Seccomp_filters:', 'NoNewPrivs:')):
                name, value = line.split(':', 1)
                fields[name] = int(value.strip())
    return fields

def apply(profile):
    if profile not in ('restricted', 'networkless'):
        raise ValueError('unknown syscall profile')
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.prctl(38, 1, 0, 0, 0) != 0:
        raise OSError(ctypes.get_errno(), 'PR_SET_NO_NEW_PRIVS failed')
    filt = seccomp.SyscallFilter(defaction=seccomp.ALLOW)
    deny = seccomp.ERRNO(errno.EPERM)
    names = ADMIN + (NETWORK if profile == 'networkless' else ())
    for name in names:
        if seccomp.resolve_syscall(seccomp.Arch.NATIVE, name) < 0:
            raise RuntimeError('unsupported syscall in policy: ' + name)
        filt.add_rule(deny, name)
    for flag in CLONE_NAMESPACE_FLAGS:
        filt.add_rule(deny, 'clone',
                      seccomp.Arg(0, seccomp.MASKED_EQ, flag, flag))
    filt.set_attr(seccomp.Attr.CTL_NNP, 1)
    filt.load()

def self_test(profile):
    before = status()
    apply(profile)
    after = status()
    if after.get('Seccomp') != 2 or after.get('NoNewPrivs') != 1:
        raise RuntimeError('seccomp or no_new_privs is not active')
    if ('Seccomp_filters' in before and 'Seccomp_filters' in after
            and after['Seccomp_filters'] <= before['Seccomp_filters']):
        raise RuntimeError('no new seccomp filter was loaded')
    try:
        connection = socket.socket()
    except OSError as error:
        if profile != 'networkless' or error.errno != errno.EPERM:
            raise
    else:
        connection.close()
        if profile == 'networkless':
            raise RuntimeError('network socket was not denied')
    print(json.dumps({'profile': profile, 'seccomp': after['Seccomp'],
                      'noNewPrivs': after['NoNewPrivs'],
                      'networkDenied': profile == 'networkless'}))

def run(profile, seconds, argv):
    if not argv:
        raise ValueError('command required')
    signals = (signal.SIGINT, signal.SIGTERM, signal.SIGHUP)
    blocked = signal.pthread_sigmask(signal.SIG_BLOCK, signals)
    try:
        pid = os.fork()
    except BaseException:
        signal.pthread_sigmask(signal.SIG_SETMASK, blocked)
        raise
    if pid == 0:
        try:
            for number in signals:
                signal.signal(number, signal.SIG_DFL)
            os.setsid()
            signal.pthread_sigmask(signal.SIG_SETMASK, blocked)
            apply(profile)
            os.execvp(argv[0], argv)
        except BaseException as error:
            print('seccomp launch failed: ' + str(error), file=sys.stderr)
            os._exit(126)
    reaped = False
    def kill_group():
        try:
            os.killpg(pid, signal.SIGKILL)
        except ProcessLookupError:
            # A signal can arrive before the child has called setsid().
            if not reaped:
                try:
                    os.kill(pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
    def stop(number, _frame):
        signal.pthread_sigmask(signal.SIG_BLOCK, signals)
        raise SystemExit(128 + number)
    for number in signals:
        signal.signal(number, stop)
    try:
        signal.pthread_sigmask(signal.SIG_SETMASK, blocked)
        deadline = time.monotonic() + seconds
        while True:
            done, result = os.waitpid(pid, os.WNOHANG)
            if done:
                reaped = True
                code = os.waitstatus_to_exitcode(result)
                return code if code >= 0 else 128 - code
            if time.monotonic() >= deadline:
                print('seccomp command timed out', file=sys.stderr)
                return 124
            time.sleep(0.05)
    finally:
        signal.pthread_sigmask(signal.SIG_BLOCK, signals)
        # Also stop background descendants when the selected command exits.
        kill_group()
        if not reaped:
            os.waitpid(pid, 0)

if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[1] == '--self-test':
        self_test(sys.argv[2])
    elif len(sys.argv) >= 5 and sys.argv[1] == '--run' and sys.argv[4] == '--':
        sys.exit(run(sys.argv[2], int(sys.argv[3]), sys.argv[5:]))
    else:
        raise SystemExit('usage: sakura-seccomp --self-test PROFILE | --run PROFILE SECONDS -- COMMAND [ARGS]')
`;

const helperPath = '/usr/local/lib/sakura/seccomp-run.py';
const helperSha256 = createHash('sha256').update(helper).digest('hex');
/**
 * 入口 / Entry: systemCommand.
 * 功能：从当前输入或状态计算 `'/usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin HOME=/ LANG=C LC_ALL=C /bin/sh -c ' + quote('cd /\nset -eu\n' + body)`，供调用方后续验证或使用。
 * Purpose: Computes `'/usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin HOME=/ LANG=C LC_ALL=C /bin/sh -c ' + quote('cd /\nset -eu\n' + body)` from current inputs/state for the caller to validate or consume.
 * 输入 / Inputs: body: string
 * 输出 / Returns: `'/usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin HOME=/ LANG=C LC_ALL=C /bin/sh -c ' + quote('cd /\nset -eu\n' + body)`.
 * 副作用 / Effects: 此函数体没有直接状态赋值；所委派调用的 I/O 见其提供者契约 / no direct state assignment in this body; delegated I/O follows the provider contract.
 * 失败 / Failure: 无直接 throw；依赖调用仍可能抛出或拒绝，处理方式见本实现 / no direct throw; dependency calls may throw or reject as handled by this implementation.
 */
const systemCommand = (body: string) =>
  '/usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin HOME=/ LANG=C LC_ALL=C /bin/sh -c ' + quote('cd /\nset -eu\n' + body);
const systemDirectory = `import os,stat
def open_system_directory():
 fd=os.open('/',os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
 try:
  for name in ('','usr','local','lib','sakura'):
   if name:
    next_fd=os.open(name,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW,dir_fd=fd)
    os.close(fd)
    fd=next_fd
   s=os.fstat(fd)
   if s.st_uid!=0 or s.st_gid!=0 or stat.S_IMODE(s.st_mode)&0o022:
    raise RuntimeError('seccomp system directory ownership or mode changed')
  return fd
 except BaseException:
  os.close(fd)
  raise
`;
// Inspect the installed file without executing it as administrator. The self
// tests below interpret only the trusted built-in source in isolated Python.
const verifyHelper = systemDirectory + `import hashlib
parent=open_system_directory()
try:
 fd=os.open('seccomp-run.py',os.O_RDONLY|os.O_NOFOLLOW,dir_fd=parent)
finally:
 os.close(parent)
try:
 s=os.fstat(fd)
 if not stat.S_ISREG(s.st_mode) or s.st_uid!=0 or s.st_gid!=0 or stat.S_IMODE(s.st_mode)!=0o755 or s.st_nlink!=1:
  raise RuntimeError('seccomp helper ownership or mode changed')
 b=os.read(fd,${Buffer.byteLength(helper) + 1})
 if len(b)!=${Buffer.byteLength(helper)} or hashlib.sha256(b).hexdigest()!=${JSON.stringify(helperSha256)}:
  raise RuntimeError('seccomp helper content changed')
finally:
 os.close(fd)
`;
const fixedPython = '/usr/bin/python3 -I -c ' + quote(helper);
const probe = systemCommand('/usr/bin/python3 -I -S -c ' + quote(verifyHelper) + '\n' +
  fixedPython + ' --self-test restricted\n' + fixedPython + ' --self-test networkless');
/**
 * 入口 / Entry: changed.
 * 功能：从当前输入或状态计算 `new AppError('受限命令原客户机运行身份已改变', 409, 'PROJECT_IDENTITY_HOST_CHANGED')`，供调用方后续验证或使用。
 * Purpose: Computes `new AppError('受限命令原客户机运行身份已改变', 409, 'PROJECT_IDENTITY_HOST_CHANGED')` from current inputs/state for the caller to validate or consume.
 * 输入 / Inputs: 无显式参数；可使用捕获状态 / no explicit parameters; may use captured state.
 * 输出 / Returns: `new AppError('受限命令原客户机运行身份已改变', 409, 'PROJECT_IDENTITY_HOST_CHANGED')`.
 * 副作用 / Effects: 此函数体没有直接状态赋值；所委派调用的 I/O 见其提供者契约 / no direct state assignment in this body; delegated I/O follows the provider contract.
 */
const changed = () => new AppError('受限命令原客户机运行身份已改变', 409, 'PROJECT_IDENTITY_HOST_CHANGED');

/**
 * 入口 / Entry: checkSyscallProfile.
 * 功能：在检查并执行受限客户机命令中，核对调用资格、输入或资源归属；本入口产生 `{ ready: false, executed: false, reason: '请先启动实例。' }` / `{ ready: result.code === 0, executed: false, profiles: ['restricted', 'networkless'], reason: result.code === 0 ? '客户机 seccom…` 供上层消费（`syscall-profile.ts`）。
 * Purpose: Checks admission, input or resource ownership in `syscall-profile.ts`; this entry produces `{ ready: false, executed: false, reason: '请先启动实例。' }` / `{ ready: result.code === 0, executed: false, profiles: ['restricted', 'networkless'], reason: result.code === 0 ? '客户机 seccom…` for its caller. Module context: Checks/runs restricted guest commands against original boot identity and records syscall policy results.
 * 处理：通过 `machines.state`, `machines.live.get`, `changed`, `signal.throwIfAborted` 协调依赖；下列分支决定是否继续、返回或拒绝。
 * Processing: Coordinates its dependencies through `machines.state`, `machines.live.get`, `changed`, `signal.throwIfAborted`; the branches below determine continuation, return or refusal.
 * 分支 / Branches: `machines.state(id) !== 'running'`.
 * 输入 / Inputs: machines: Machines; id: string; signal: AbortSignal optional
 * 输出 / Returns: `{ ready: false, executed: false, reason: '请先启动实例。' }`; `{ ready: result.code === 0, executed: false, profiles: ['restricted', 'networkless'], reason: result.code === 0 ? '客户机 seccom…`.
 * 副作用 / Effects: `machines.exec`.
 * 拒绝 / Refusals: 条件 / conditions `!live`; `machines.live.get(id) !== live || machines.state(id) !== 'running'`; 异常 / errors `changed()`.
 */
export async function checkSyscallProfile(machines: Machines, id: string,
  signal?: AbortSignal) {
  if (machines.state(id) !== 'running')
    return { ready: false, executed: false, reason: '请先启动实例。' };
  const live = machines.live.get(id);
  if (!live) throw changed();
  signal?.throwIfAborted();
  const result = await machines.exec(id, probe, 15000, signal);
  signal?.throwIfAborted();
  if (machines.live.get(id) !== live || machines.state(id) !== 'running') throw changed();
  return { ready: result.code === 0, executed: false,
    profiles: ['restricted', 'networkless'],
    reason: result.code === 0 ? '客户机 seccomp 过滤器与网络禁用策略均已实测生效。' :
      '客户机 seccomp 执行器未就绪；请运行 install 安装 Python 与 libseccomp。',
    ...(result.code === 0 ? {} : { diagnostic: result.stderr.slice(-1000) }) };
}

/**
 * 入口 / Entry: runSyscallProfile.
 * 功能：在检查并执行受限客户机命令中，执行此领域的具体处理步骤并返回其结果；本入口产生 `{ code: status.ready ? 0 : 1, ...status }` / `{ code: 0, ...checked, executed: true }` 供上层消费（`syscall-profile.ts`）。
 * Purpose: Executes the domain-specific processing steps and returns their outcome in `syscall-profile.ts`; this entry produces `{ code: status.ready ? 0 : 1, ...status }` / `{ code: 0, ...checked, executed: true }` for its caller. Module context: Checks/runs restricted guest commands against original boot identity and records syscall policy results.
 * 处理：通过 `syscallProfileInput.parse`, `checkSyscallProfile`, `machines.requireUnlocked`, `machines.state` 协调依赖；下列分支决定是否继续、返回或拒绝。
 * Processing: Coordinates its dependencies through `syscallProfileInput.parse`, `checkSyscallProfile`, `machines.requireUnlocked`, `machines.state`; the branches below determine continuation, return or refusal.
 * 分支 / Branches: `options.mode === 'status'`.
 * 输入 / Inputs: machines: Machines; id: string; input: unknown; signal: AbortSignal optional; workspaces: WorkspacesV1 optional; taskOptions: SyscallProjectTaskOptions default={}
 * 输出 / Returns: `{ code: status.ready ? 0 : 1, ...status }`; `{ code: 0, ...checked, executed: true }`; `workspaces ? await run() : await scope.projects.with(id, undefined, run)`.
 * 副作用 / Effects: `machines.exec`; `install.stderr.slice`; `machines.writeGuestFile`; `tasks.close`; `owned.close`.
 * 拒绝 / Refusals: 条件 / conditions `machines.state(id) !== 'running'`; `options.mode === 'install'`; `install.code !== 0`; 异常 / errors `new AppError('请先启动实例', 409)`; `new AppError('安装 seccomp 依赖失败：' + install.stderr.slice(-1000), 409)`.
 * 收尾：退出 try 区域时始终执行 `try { await tasks.close(); } finally { await owned?.close(); }`; `await owned?.close();`；这些步骤也适用于异常退出。
 * Finalization: Leaving the try region always executes `try { await tasks.close(); } finally { await owned?.close(); }`; `await owned?.close();`; these steps also apply to exceptional exits.
 */
export async function runSyscallProfile(machines: Machines, id: string,
  input: unknown, signal?: AbortSignal, workspaces?: WorkspacesV1, taskOptions: SyscallProjectTaskOptions = {}) {
  const options = syscallProfileInput.parse(input);
  if (options.mode === 'status') {
    const status = await checkSyscallProfile(machines, id, signal);
    return { code: status.ready ? 0 : 1, ...status };
  }
  machines.requireUnlocked(id);
  if (machines.state(id) !== 'running') throw new AppError('请先启动实例', 409);
  if (options.mode === 'install') {
    const live = machines.live.get(id);
    /**
     * 入口 / Entry: runSyscallProfile.assertOrigin.
     * 功能：在检查并执行受限客户机命令中，核对调用资格、输入或资源归属；完成下述调用及状态处理（`syscall-profile.ts`）。
     * Purpose: Checks admission, input or resource ownership in `syscall-profile.ts`; the calls and state transitions below complete the operation. Module context: Checks/runs restricted guest commands against original boot identity and records syscall policy results.
     * 处理：通过 `signal.throwIfAborted`, `machines.live.get`, `machines.state`, `changed` 协调依赖；下列分支决定是否继续、返回或拒绝。
     * Processing: Coordinates its dependencies through `signal.throwIfAborted`, `machines.live.get`, `machines.state`, `changed`; the branches below determine continuation, return or refusal.
     * 输入 / Inputs: 无显式参数；可使用捕获状态 / no explicit parameters; may use captured state.
     * 输出 / Returns: 无显式返回值；异步实现成功时完成 Promise / no explicit value; async implementations resolve on success.
     * 副作用 / Effects: 此函数体没有直接状态赋值；所委派调用的 I/O 见其提供者契约 / no direct state assignment in this body; delegated I/O follows the provider contract.
     * 拒绝 / Refusals: 条件 / conditions `!live || machines.live.get(id) !== live || machines.state(id) !== 'running'`; 异常 / errors `changed()`.
     */
    const assertOrigin = () => {
      signal?.throwIfAborted();
      if (!live || machines.live.get(id) !== live || machines.state(id) !== 'running') throw changed();
    };
    assertOrigin();
    const install = await machines.exec(id, systemCommand(
      'if command -v apk >/dev/null; then apk add --no-cache python3 py3-libseccomp; elif command -v apt-get >/dev/null; then apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y python3 python3-seccomp; else exit 1; fi\ninstall -d -m 755 /usr/local/lib/sakura'),
      300000, signal);
    assertOrigin();
    if (install.code !== 0) throw new AppError('安装 seccomp 依赖失败：' + install.stderr.slice(-1000), 409);
    const parent = await machines.exec(id, systemCommand('# SAKURA_SECCOMP_PARENT_CHECK\n/usr/bin/python3 -I -S -c ' +
      quote(systemDirectory + 'parent=open_system_directory()\nos.close(parent)\n')), 10000, signal);
    assertOrigin();
    if (parent.code !== 0) throw new AppError('seccomp 系统目录归属或权限无法核对', 409, 'SYSCALL_SYSTEM_DIRECTORY_INVALID');
    await machines.writeGuestFile(id, helperPath, helper);
    assertOrigin();
    const permissions = await machines.exec(id, systemCommand('chown 0:0 ' + quote(helperPath) + '\nchmod 755 ' + quote(helperPath)), 10000, signal);
    assertOrigin();
    if (permissions.code !== 0) throw new AppError('设置 seccomp 执行器权限失败', 409);
    const checked = await checkSyscallProfile(machines, id, signal);
    assertOrigin();
    if (!checked.ready) throw new AppError('seccomp 安装后验证失败：' +
      ('diagnostic' in checked ? checked.diagnostic || '' : checked.reason), 409);
    return { code: 0, ...checked, executed: true };
  }
  if (!options.confirmed || !options.command)
    throw new AppError('运行受限命令需要 command 与 confirmed=true', 400);
  const owned = workspaces ? undefined : new Workspaces(machines);
  const scope = workspaces || owned!;
  const tasks = new SyscallProjectTasks(machines, scope, taskOptions);
  /**
   * 入口 / Entry: runSyscallProfile.callback@270.
   * 功能：处理注册方交给此闭包的异步分支，执行下述状态更新、结果构造或失败处理（tasks.withProject）。
   * Purpose: Handles the asynchronous branch supplied by its registrant, performing the state updates, result construction or failure handling below (tasks.withProject).
   * 输入 / Inputs: 无显式参数；可使用捕获状态 / no explicit parameters; may use captured state.
   * 输出 / Returns: `{ code: result.code, stdout: tasks.redact(id, result.stdout), stderr: tasks.redact(id, result.stderr), ready: result.code ===…`.
   * 副作用 / Effects: `tasks.exec`.
   * 拒绝 / Refusals: 条件 / conditions `!checked.ready`; 异常 / errors `new AppError(checked.reason, 409)`.
   */
  /**
   * 入口 / Entry: runSyscallProfile.run.
   * 功能：把本层请求转交 `tasks.withProject`，沿用该实现的结果与失败路径。
   * Purpose: Delegates this request to `tasks.withProject` and propagates the provider result or rejection.
   * 输入 / Inputs: 无显式参数；可使用捕获状态 / no explicit parameters; may use captured state.
   * 输出 / Returns: `tasks.withProject(id, signal, undefined, async () => { const project = tasks.project(id); const checked = await checkSyscallP…`.
   * 副作用 / Effects: 此函数体没有直接状态赋值；所委派调用的 I/O 见其提供者契约 / no direct state assignment in this body; delegated I/O follows the provider contract.
   * 失败 / Failure: 无直接 throw；依赖调用仍可能抛出或拒绝，处理方式见本实现 / no direct throw; dependency calls may throw or reject as handled by this implementation.
   */
  const run = () => tasks.withProject(id, signal, undefined,
  /**
   * 中文功能：复核原项目与 syscall profile 准入，执行有界客户机命令，返回脱敏结果、超时标记及原项目目录/网络信息。
   * English: Rechecks original-project/profile admission, executes the bounded guest command and returns redacted output, timeout status and original directory/network metadata.
   * 所属 / Owner: runSyscallProfile.run.
   * 输入 / Inputs: 无显式参数 / no explicit parameters.
   */
  async () => {
    const project = tasks.project(id);
    const checked = await checkSyscallProfile(machines, id, signal);
    await tasks.assertCurrent(id);
    if (!checked.ready) throw new AppError(checked.reason, 409);
    const args = [options.profile, String(options.timeoutSeconds), '--',
      options.command!, ...options.args].map(quote).join(' ');
    const result = await tasks.exec(id, fixedPython + ' --run ' + args,
      (options.timeoutSeconds + 15) * 1000, signal, project);
    return { code: result.code, stdout: tasks.redact(id, result.stdout), stderr: tasks.redact(id, result.stderr),
      ready: result.code === 0, executed: true, profile: options.profile, timedOut: result.code === 124,
      projectId: project._workspace || 'default', directory: project.directory,
      networkIsolation: project.networkIsolation || 'host' };
  });
  try { return workspaces ? await run() : await scope.projects.with(id, undefined, run); }
  finally {
    try { await tasks.close(); } finally { await owned?.close(); }
  }
}
