/**
 * 模块职责：管理桌面服务及 RFB 通道，协调项目桌面、单应用和剪贴板资源的关闭。
 * Module purpose: Owns desktop services and RFB channels, coordinating project desktops, single applications and clipboard shutdown.
 */
import type { WorkspacesV1 } from './service-contracts/v1.ts';
import { createWebSocketStream, WebSocket } from 'ws';
import { Transform } from 'node:stream';
import type { ClientChannel } from 'ssh2';
import type { VmAccess as Machines } from './vm-access.ts';
import { AppError } from '../../../packages/contracts/src/errors.ts';
import { type DesktopView } from '../../../packages/contracts/src/contracts/vm.ts';
import {
  defaultDesktopPreferences,
  desktopPreferencesSchema,
  parseDesktopPreferencesFile,
  type DesktopPreferences,
} from '../../../packages/contracts/src/desktop-preferences.ts';
import { desktopCommands, imeInstall } from './desktop-guest.ts';
import { guestTask } from './guest-task.ts';
import { ReadOnlyRfb } from './readonly-rfb.ts';
import { closeSocket, SOCKET_CLIENT_BYTES, SOCKET_SERVER_BYTES } from '../../../packages/contracts/src/contracts/websocket.ts';
import { SingleAppWindows } from './single-app-windows.ts';
import { desktopServiceStop } from './desktop-binding.ts';
import { redactValues } from './secrets.ts';
import { uidCleanupScript } from './single-app-sandbox.ts';
import { pinClipboardBoot, X11Clipboard } from './x11-clipboard.ts';
import { WaylandClipboard } from './wayland-clipboard.ts';
import { ProjectDesktops, type DesktopStartPins } from './desktop-project.ts';

type DesktopBoot = { live: DesktopStartPins['live']; startedAt: string };
type DesktopRequest = DesktopBoot & { abort: AbortController; stopping?: boolean; recovering?: boolean };
type Operation = DesktopRequest & {
  view: DesktopView;
  sessionRejected?: boolean;
  privateValues?: string[];
  done?: Promise<void>;
};

type DesktopClient = Awaited<ReturnType<Machines['connect']>>;

function openDesktopChannel(ssh: DesktopClient, command: string, signal: AbortSignal) {
  return new Promise<ClientChannel>((resolve, reject) => {
    signal.throwIfAborted();
    let settled = false;
    const finish = (error?: unknown, stream?: ClientChannel) => {
      if (settled) {
        stream?.destroy();
        return;
      }
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      if (error || !stream) {
        stream?.destroy();
        reject(error || new Error('桌面通道不可用'));
      } else resolve(stream);
    };
    const cancel = () => finish(signal.reason);
    const timer = setTimeout(() => finish(new Error('桌面连接超时')), 10000);
    signal.addEventListener('abort', cancel, { once: true });
    try { ssh.exec(command, finish); }
    catch (error) { finish(error); }
  });
}

export class Desktops {
  readonly apps: SingleAppWindows;
  readonly clipboard: X11Clipboard;
  readonly waylandClipboard: WaylandClipboard;
  private operations = new Map<string, Operation>();
  private pending = new Set<Promise<void>>();
  private closed = false;
  private projectDesktop?: ProjectDesktops;
  /**
   * 签名 / Signature: Desktops.unguard.
   * 功能：为管理桌面服务及 RFB 通道声明 unguard 的输入与结果契约，所属容器为 Desktops。
   * Purpose: Declares the input/result contract for unguard in Desktops. Module responsibility: Owns desktop services and RFB channels, coordinating project desktops, single applications and clipboard shutdown.
   * 输入 / Inputs: 无显式参数；可使用捕获状态 / no explicit parameters; may use captured state.
   * 输出 / Returns: void.
   * 契约：此声明定义调用形状，本身不执行 I/O；业务验证与副作用由实现方执行。
   * Contract: Defines the call shape and performs no I/O itself; the implementation performs domain validation and effects.
   */
  private unguard?: () => void;
  private watchers = new Map<string, DesktopBoot & { listeners: Set<() => void> }>();
  private requests = new Map<string, DesktopRequest>();
  private installed = new Set<string>();
  private initialized = false;
  /**
   * 入口 / Entry: Desktops.constructor.
   * 功能：建立 Desktops 的管理桌面服务及 RFB 通道上下文，绑定本实例使用的依赖、初始状态及下述字段。
   * Purpose: Constructs the Desktops context for this module's responsibility: Owns desktop services and RFB channels, coordinating project desktops, single applications and clipboard shutdown. Instance dependencies and initial fields are bound below.
   * 输入 / Inputs: machines: Machines; workspaces: WorkspacesV1 optional; options: ConstructorParameters<typeof ProjectDesktops>[2] & { deferInitialization?: boolean } optional
   * 输出 / Returns: 初始化后的实例 / initialized instance.
   * 副作用 / Effects: 更新 / updates `this.apps`, `this.bindings`, `this.projectDesktop`, `this.clipboard`.
   * 失败 / Failure: 无直接 throw；依赖调用仍可能抛出或拒绝，处理方式见本实现 / no direct throw; dependency calls may throw or reject as handled by this implementation.
   */
  constructor(private machines: Machines, private workspaces?: WorkspacesV1,
    options?: ConstructorParameters<typeof ProjectDesktops>[2] & { deferInitialization?: boolean }) {
    this.apps = new SingleAppWindows(machines, workspaces, { deferInitialization: true });
    this.projectDesktop = workspaces ? new ProjectDesktops(machines, workspaces, { ...options,
      /**
       * 入口 / Entry: Desktops.constructor.beforeRetire.
       * 功能：在管理桌面服务及 RFB 通道中，执行此领域的具体处理步骤并返回其结果；完成下述调用及状态处理（`Desktops`）。
       * Purpose: Executes the domain-specific processing steps and returns their outcome in `Desktops`; the calls and state transitions below complete the operation. Module context: Owns desktop services and RFB channels, coordinating project desktops, single applications and clipboard shutdown.
       * 处理：通过 `this.clipboard.retireDesktop`, `this.waylandClipboard.retireDesktop`, `options.beforeRetire` 协调依赖；下列分支决定是否继续、返回或拒绝。
       * Processing: Coordinates its dependencies through `this.clipboard.retireDesktop`, `this.waylandClipboard.retireDesktop`, `options.beforeRetire`; the branches below determine continuation, return or refusal.
       * 输入 / Inputs: id; proof
       * 输出 / Returns: 无显式返回值；异步实现成功时完成 Promise / no explicit value; async implementations resolve on success.
       * 副作用 / Effects: 此函数体没有直接状态赋值；所委派调用的 I/O 见其提供者契约 / no direct state assignment in this body; delegated I/O follows the provider contract.
       * 失败 / Failure: 无直接 throw；依赖调用仍可能抛出或拒绝，处理方式见本实现 / no direct throw; dependency calls may throw or reject as handled by this implementation.
       */
      beforeRetire: async (id, proof) => {
        const boot = pinClipboardBoot(machines, id);
        await this.clipboard.retireDesktop(id, proof, boot);
        await this.waylandClipboard.retireDesktop(id, proof, boot);
        boot.check();
        await options?.beforeRetire?.(id, proof);
      } }) : undefined;
    /**
     * 入口 / Entry: Desktops.constructor.applicationProject.
     * 功能：在管理桌面服务及 RFB 通道中，执行此领域的具体处理步骤并返回其结果；本入口产生 `this.projectDesktop.application(id)` 供上层消费（`Desktops`）。
     * Purpose: Executes the domain-specific processing steps and returns their outcome in `Desktops`; this entry produces `this.projectDesktop.application(id)` for its caller. Module context: Owns desktop services and RFB channels, coordinating project desktops, single applications and clipboard shutdown.
     * 处理：通过 `this.projectDesktop.application` 协调依赖；下列分支决定是否继续、返回或拒绝。
     * Processing: Coordinates its dependencies through `this.projectDesktop.application`; the branches below determine continuation, return or refusal.
     * 输入 / Inputs: id: string
     * 输出 / Returns: `this.projectDesktop.application(id)`.
     * 副作用 / Effects: 此函数体没有直接状态赋值；所委派调用的 I/O 见其提供者契约 / no direct state assignment in this body; delegated I/O follows the provider contract.
     * 拒绝 / Refusals: 条件 / conditions `!this.projectDesktop`; 异常 / errors `new AppError('请先启用项目工作区', 409)`.
     */
    const applicationProject = async (id: string) => {
      if (!this.projectDesktop) throw new AppError('请先启用项目工作区', 409);
      return this.projectDesktop.application(id);
    };
    this.clipboard = new X11Clipboard(machines, applicationProject);
    this.waylandClipboard = new WaylandClipboard(machines, applicationProject);
    if (!options?.deferInitialization) this.init();
  }
  /**
   * 入口 / Entry: Desktops.init.
   * 功能：在管理桌面服务及 RFB 通道中，初始化并核对当前领域状态；本入口产生 `void` 供上层消费（`Desktops`）。
   * Purpose: Initializes and verifies current domain state in `Desktops`; this entry produces `void` for its caller. Module context: Owns desktop services and RFB channels, coordinating project desktops, single applications and clipboard shutdown.
   * 处理：通过 `this.workspaces.beforeConfigChange`, `this.machines.on`, `this.apps.init`, `this.machines.off` 协调依赖；下列分支决定是否继续、返回或拒绝。
   * Processing: Coordinates its dependencies through `this.workspaces.beforeConfigChange`, `this.machines.on`, `this.apps.init`, `this.machines.off`; the branches below determine continuation, return or refusal.
   * 分支 / Branches: `this.initialized`; `this.workspaces`.
   * 输入 / Inputs: 无显式参数；可使用捕获状态 / no explicit parameters; may use captured state.
   * 输出 / Returns: `void`.
   * 副作用 / Effects: 更新 / updates `this.unguard`, `this.initialized`.
   * 拒绝 / Refusals: 条件 / conditions `this.closed`; 异常 / errors `new AppError('桌面服务已关闭', 503)`; `error`.
   * 失败处理：catch 分支执行 `this.machines.off('change', this.onChange);`; `this.machines.off('incident-lockdown', this.invalidate);`，是否吞掉错误或重新拒绝由这些语句决定。
   * Failure handling: Catch paths execute `this.machines.off('change', this.onChange);`; `this.machines.off('incident-lockdown', this.invalidate);`; these statements determine whether a failure is absorbed or rejected again.
   */
  init() {
    if (this.closed) throw new AppError('桌面服务已关闭', 503);
    if (this.initialized) return;
    try {
      this.unguard = this.workspaces?.beforeConfigChange((id, previous, next) => this.projectDesktop!.beforeChange(id, previous, next));
      this.machines.on('change', this.onChange);
      this.machines.on('incident-lockdown', this.invalidate);
      this.apps.init();
      this.initialized = true;
    } catch (error) {
      this.machines.off('change', this.onChange);
      this.machines.off('incident-lockdown', this.invalidate);
      this.unguard?.();
      this.unguard = undefined;
      throw error;
    }
    if (this.workspaces) queueMicrotask(() => { if (!this.closed) this.onChange(); });
  }
  /** 撤销应急锁定前发起的操作和桌面连接。 */
  private invalidate = (id: string) => {
    this.requests.get(id)?.abort.abort();
    this.disconnect(id);
  };

  private disconnect(id: string) {
    const watchers = this.watchers.get(id);
    this.watchers.delete(id);
    for (const listener of watchers?.listeners || []) listener();
  }

  private sameBoot(id: string, boot: DesktopBoot) {
    const live = this.machines.live.get(id);
    return live === boot.live && live.startedAt === boot.startedAt && live.status === 'running';
  }

  // A manual request supersedes any queued boot probe, including one still waiting for the VM lock.
  private claim(id: string, live: DesktopBoot['live'], stopping = false): DesktopRequest {
    const previous = this.requests.get(id);
    if (previous?.stopping && this.sameBoot(id, previous))
      throw new AppError('正在停止桌面，请等待原操作完成', 409);
    const request = { live, startedAt: live.startedAt, abort: new AbortController(), stopping };
    this.requests.set(id, request);
    previous?.abort.abort();
    return request;
  }

  private current(id: string, request: DesktopRequest) {
    return !request.abort.signal.aborted && !this.closed && !this.machines.closing &&
      this.requests.get(id) === request && this.sameBoot(id, request);
  }

  private onChange = () => {
    for (const [id, request] of this.requests) {
      if (!this.sameBoot(id, request)) request.abort.abort();
      if (!this.machines.live.has(id)) this.requests.delete(id);
    }
    for (const [id, operation] of this.operations) {
      if (!this.sameBoot(id, operation)) {
        operation.abort.abort();
        this.operations.delete(id);
      }
    }
    for (const [id, watchers] of this.watchers)
      if (!this.sameBoot(id, watchers)) this.disconnect(id);
    if (this.closed || this.machines.closing) return;
    for (const [id, live] of this.machines.live) {
      const previous = this.requests.get(id);
      if (live.status !== 'running' || (previous && this.sameBoot(id, previous)) || this.machines.incidentLocked?.(id)) continue;
      const request = this.claim(id, live);
      request.recovering = !!this.projectDesktop;
      const recovered = this.restore(id, request).catch((error: Error) => {
        if (this.current(id, request) && !this.operations.has(id))
          this.operations.set(id, { ...request,
            view: { status: 'error', log: '', error: `桌面自动恢复失败：${error.message}`,
              ...(error instanceof AppError && error.status === 503 ? { cleanupPending: true } : {}),
              preferences: defaultDesktopPreferences } });
      });
      this.pending.add(recovered);
      void recovered.finally(() => {
        request.recovering = false;
        this.pending.delete(recovered);
      });
    }
  };

  private async restore(id: string, request: DesktopRequest) {
    if (!this.current(id, request) || this.operations.has(id)) return;
    if (!this.workspaces) {
      if (this.installed.has(id)) this.start(id, 'start');
      return;
    }
    const restored = await this.projectDesktop!.restore(id, request.abort.signal);
    if (!restored || !this.current(id, request)) return;
    await this.workspaces.projects.with(id, restored.projectId, async () => {
      if (this.current(id, request) && !this.operations.has(id))
        this.launch(id, 'start', restored.preferences, restored.binding);
    });
  }
  /** 先撤销恢复与连接，再等待应用、剪贴板和在途操作结束。清理失败时保留重试所需记录。 */
  async close() {
    this.closed = true;
    this.machines.off('change', this.onChange);
    this.machines.off('incident-lockdown', this.invalidate);
    for (const request of this.requests.values()) request.abort.abort();
    for (const id of this.watchers.keys()) this.disconnect(id);
    for (const operation of this.operations.values()) operation.abort.abort();
    const results = await Promise.allSettled([this.apps.close(), this.clipboard.close(), this.waylandClipboard.close(), ...this.pending]);
    const failures = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
    if (failures.length) throw new AggregateError(failures.map(result => result.reason),
      '桌面与应用原运行清理未确认；保留原记录并重试关闭');
    this.operations.clear();
    this.requests.clear();
    this.unguard?.();
  }

  /** 项目桌面自行核对并更新绑定，未启用工作区的旧桌面只停止客户机服务。 */
  private async stopService(id: string) {
    this.disconnect(id);
    if (this.projectDesktop) return this.projectDesktop.stop(id);
    const result = await this.machines.exec(id, `set -eu\n${desktopServiceStop(this.machines.get(id).distro)}\n` +
      `if id sakura-desktop >/dev/null 2>&1; then\n` +
      `export SAKURA_DESKTOP_UID="$(id -u sakura-desktop)"\n` +
      `${uidCleanupScript(1000, 'SAKURA_DESKTOP_UID')}\nfi`, 30000);
    if (result.code !== 0) throw new AppError('无法停止 KDE 桌面及自动启动服务', 409);
  }

  /** 拒绝并发停止，锁内再次核对请求，避免过期操作停止接替它的实例。 */
  async stop(id: string) {
    const live = this.machines.live.get(id);
    if (this.closed || this.machines.closing || live?.status !== 'running')
      throw new AppError('请先恢复或启动实例，再停止桌面', 409);
    const operation = this.operations.get(id);
    const request = this.claim(id, live, true);
    const check = () => {
      if (!this.current(id, request)) throw new AppError('原桌面操作或实例已变更，停止请求已取消', 409, 'DESKTOP_SCOPE_CHANGED');
    };
    try {
      operation?.abort.abort();
      await operation?.done;
      check();
      return await this.machines.locked(id, async () => {
        check();
        await this.stopService(id);
        check();
        if (this.operations.get(id) === operation) this.operations.delete(id);
        this.installed.delete(id);
        return { stopped: true };
      });
    } finally {
      request.stopping = false;
    }
  }

  /** 优先展示本次启动的进行中操作或错误，否则读取已确认的桌面绑定或旧版客户机状态。 */
  async view(id: string, bound = false): Promise<DesktopView> {
    const vm = this.machines.get(id);
    if (this.machines.state(id) !== 'running')
      return { status: 'unavailable', log: '', preferences: defaultDesktopPreferences };
    let operation = this.operations.get(id);
    if (operation?.sessionRejected && this.projectDesktop && this.sameBoot(id, operation)) {
      // A rejected preference must not hide a still-running desktop or its stop button.
      const active = await this.projectDesktop.view(id, bound);
      if (this.operations.get(id) === operation && this.sameBoot(id, operation) &&
          active.status === 'ready' && active.projectId === operation.view.projectId)
        return { ...active, error: operation.view.error };
      operation = this.operations.get(id);
    }
    if (operation) return { ...operation.view, ...(this.workspaces && !bound ? {
      bindingMismatch: operation.view.projectId !== this.workspaces.projects.current(id) } : {}) };
    if (this.projectDesktop) {
      const request = this.requests.get(id);
      return this.projectDesktop.view(id, bound, !!request?.recovering && this.current(id, request));
    }
    const commands = desktopCommands(vm.distro, defaultDesktopPreferences);
    const result = await this.machines.exec(id, commands.probe, 10000);
    const status = result.stdout.trim();
    if (result.code !== 0 || !['not-installed', 'starting', 'ready', 'stopped'].includes(status))
      throw new AppError('无法检查桌面状态，请重试', 502);
    let preferences = defaultDesktopPreferences;
    try {
      const config = await this.machines.exec(id, commands.preferencesProbe, 10000);
      if (config.code === 0) preferences = parseDesktopPreferencesFile(config.stdout);
    } catch {
      // A status check remains useful when an older desktop has no preferences file.
    }
    return { status: status as DesktopView['status'], log: '', preferences };
  }

  /**
   * 入口 / Entry: Desktops.start.
   * 功能：在管理桌面服务及 RFB 通道中，执行此领域的具体处理步骤并返回其结果；本入口产生 `{ ...previous.view }` / `{ ...operation.view }` 供上层消费（`Desktops`）。
   * Purpose: Executes the domain-specific processing steps and returns their outcome in `Desktops`; this entry produces `{ ...previous.view }` / `{ ...operation.view }` for its caller. Module context: Owns desktop services and RFB channels, coordinating project desktops, single applications and clipboard shutdown.
   * 处理：通过 `this.machines.get`, `this.machines.live.get`, `this.operations.get`, `inline.includes` 协调依赖；下列分支决定是否继续、返回或拒绝。
   * Processing: Coordinates its dependencies through `this.machines.get`, `this.machines.live.get`, `this.operations.get`, `inline.includes`; the branches below determine continuation, return or refusal.
   * 输入 / Inputs: id: string; action: 'install' | 'start' | 'configure'; input: Partial<DesktopPreferences> optional
   * 输出 / Returns: DesktopView；结果来自 / values from `{ ...previous.view }`; `{ ...operation.view }`.
   * 副作用 / Effects: `this.operations.set`; `execute`; `this.pending.add`; 更新 / updates `operation.done`.
   * 拒绝 / Refusals: 条件 / conditions `this.closed || this.machines.closing || live?.status !== 'running'`; `previous && ['installing', 'starting'].includes(previous.view.status)`; `this.workspaces && previous.view.projectId !== this.workspaces.projects.current(id)`; 异常 / errors `new AppError('请等待发行版启动完成，再启用桌面', 409)`; `new AppError('另一项目的桌面操作正在进行', 409)`.
   */
  start(
    id: string,
    action: 'install' | 'start' | 'configure',
    input?: Partial<DesktopPreferences>,
  ): DesktopView {
    return this.launch(id, action, input);
  }

  private launch(id: string, action: 'install' | 'start' | 'configure', input?: Partial<DesktopPreferences>,
    restoreBinding?: DesktopStartPins['restoreBinding']): DesktopView {
    const vm = this.machines.get(id);
    const live = this.machines.live.get(id);
    if (this.closed || this.machines.closing || live?.status !== 'running')
      throw new AppError('请等待发行版启动完成，再启用桌面', 409);
    const previous = this.operations.get(id);
    if (previous && ['installing', 'starting'].includes(previous.view.status)) {
      if (previous.abort.signal.aborted) throw new AppError('正在取消桌面操作，请等待清理完成', 409);
      if (this.workspaces && previous.view.projectId !== this.workspaces.projects.current(id))
        throw new AppError('另一项目的桌面操作正在进行', 409);
      return { ...previous.view };
    }
    if (vm.memoryMiB < 1024)
      throw new AppError('图形桌面至少需要 1024 MiB 内存；请停机后在「配置」中调整，建议 2048 MiB', 409);
    const capturedInput = input === undefined ? undefined : structuredClone(input);
    const preferences = desktopPreferencesSchema.parse(capturedInput || {});
    const commands = desktopCommands(vm.distro, preferences);
    const status = action === 'install' ? 'installing' : 'starting';
    const operation: Operation = {
      ...this.claim(id, live),
      view: {
        status,
        preferences,
        ...(this.workspaces ? { projectId: this.workspaces.projects.current(id) } : {}),
        log:
          action === 'install'
            ? '正在准备 KDE Plasma 桌面安装…\n'
            : action === 'configure'
              ? '正在应用 KDE Plasma 外观配置…\n'
              : '正在启动 KDE Plasma 桌面…\n',
      },
    };
    this.operations.set(id, operation);
    /**
     * 入口 / Entry: Desktops.start.execute.
     * 功能：从当前输入或状态计算 `this.machines.exec( id, action === 'install' ? commands.install : action === 'configure' ? commands.configure : input === und…`，供调用方后续验证或使用。
     * Purpose: Computes `this.machines.exec( id, action === 'install' ? commands.install : action === 'configure' ? commands.configure : input === und…` from current inputs/state for the caller to validate or consume.
     * 输入 / Inputs: 无显式参数；可使用捕获状态 / no explicit parameters; may use captured state.
     * 输出 / Returns: `this.machines.exec( id, action === 'install' ? commands.install : action === 'configure' ? commands.configure : input === und…`.
     * 副作用 / Effects: `this.machines.exec`.
     * 失败 / Failure: 无直接 throw；依赖调用仍可能抛出或拒绝，处理方式见本实现 / no direct throw; dependency calls may throw or reject as handled by this implementation.
     */
    const execute = () => this.machines.exec(
        id,
        action === 'install'
          ? commands.install
          : action === 'configure'
            ? commands.configure
            : input === undefined
              ? commands.start
              : commands.startWithPreferences,
        action === 'install' ? 920000 : action === 'configure' ? 180000 : 150000,
        operation.abort.signal,
        (data) => {
          operation.view.log = (operation.view.log + data).slice(-16384);
        },
      );
    const pending = (this.workspaces ? this.scopedStart(id, action, capturedInput, operation, restoreBinding) : execute())
      .then((result) => {
        if (result.code !== 0)
          throw new Error(result.stderr.trim() || `桌面操作失败（退出码 ${result.code}）`);
        this.finish(id, operation);
      })
      .catch((error: Error) => this.finish(id, operation, error));
    this.pending.add(pending);
    operation.done = pending;
    void pending.finally(() => this.pending.delete(pending));
    return { ...operation.view };
  }

  private finish(id: string, operation: Operation, error?: Error) {
    if (this.operations.get(id) !== operation) return;
    const cleanupPending = error instanceof AppError && error.status === 503;
    const superseded = error instanceof AppError && error.code === 'DESKTOP_START_SUPERSEDED';
    if (error && !superseded && (!operation.abort.signal.aborted || cleanupPending)) {
      operation.view.status = 'error';
      operation.view.error = redactValues(error.message, operation.privateValues || []);
      operation.sessionRejected = error instanceof AppError && error.code === 'DESKTOP_SESSION_UNAVAILABLE';
      operation.view.cleanupPending = cleanupPending;
      return;
    }
    this.operations.delete(id);
    if (!error && !operation.abort.signal.aborted && this.sameBoot(id, operation)) this.installed.add(id);
  }

  /** 自动恢复额外携带上次确认已停止的完整绑定。 */
  private scopedStart(id: string, action: 'install' | 'start' | 'configure', input: Partial<DesktopPreferences> | undefined,
    operation: Operation, restoreBinding?: DesktopStartPins['restoreBinding']) {
    return this.projectDesktop!.start(id, action, input, { projectId: operation.view.projectId!, live: operation.live, restoreBinding },
      operation.abort.signal, (data) => { operation.view.log = (operation.view.log + data).slice(-16384); },
      (binding, values) => {
        operation.privateValues = values;
        Object.assign(operation.view, { projectId: binding.projectId, directory: binding.directory,
          networkIsolation: binding.networkIsolation, preferences: binding.preferences });
      });
  }

  /**
   * 入口 / Entry: Desktops.installIme.
   * 功能：在管理桌面服务及 RFB 通道中，执行此领域的具体处理步骤并返回其结果；本入口产生 `running` 供上层消费（`Desktops`）。
   * Purpose: Executes the domain-specific processing steps and returns their outcome in `Desktops`; this entry produces `running` for its caller. Module context: Owns desktop services and RFB channels, coordinating project desktops, single applications and clipboard shutdown.
   * 处理：通过 `this.machines.live.get`, `this.workspaces.projects.current`, `this.machines.get`, `signal.throwIfAborted` 协调依赖；下列分支决定是否继续、返回或拒绝。
   * Processing: Coordinates its dependencies through `this.machines.live.get`, `this.workspaces.projects.current`, `this.machines.get`, `signal.throwIfAborted`; the branches below determine continuation, return or refusal.
   * 输入 / Inputs: id: string; signal: AbortSignal; log: (line: string) => void
   * 输出 / Returns: `running`.
   * 副作用 / Effects: `this.operations.set`; `signal.addEventListener`; `this.projectDesktop.start`; `this.pending.add`; 更新 / updates `operation.done`.
   * 拒绝 / Refusals: 条件 / conditions `this.closed || this.machines.closing || live?.status !== 'running'`; `previous && ['installing', 'starting'].includes(previous.view.status)`; 异常 / errors `new AppError('请先恢复或启动实例，再安装输入法', 409)`; `new AppError('桌面操作正在进行，请等待原操作完成', 409)`.
   */
  async installIme(id: string, signal: AbortSignal, log: (line: string) => void) {
    const live = this.machines.live.get(id), projectId = this.workspaces?.projects.current(id);
    const vm = this.machines.get(id);
    signal.throwIfAborted();
    if (this.closed || this.machines.closing || live?.status !== 'running')
      throw new AppError('请先恢复或启动实例，再安装输入法', 409);
    const previous = this.operations.get(id);
    if (previous && ['installing', 'starting'].includes(previous.view.status))
      throw new AppError('桌面操作正在进行，请等待原操作完成', 409);
    const operation: Operation = { ...this.claim(id, live),
      view: { status: 'installing', log: '', preferences: defaultDesktopPreferences, ...(projectId ? { projectId } : {}) } };
    this.operations.set(id, operation);
    /**
     * 入口 / Entry: Desktops.installIme.abort.
     * 功能：把本层请求转交 `operation.abort.abort`，沿用该实现的结果与失败路径。
     * Purpose: Delegates this request to `operation.abort.abort` and propagates the provider result or rejection.
     * 输入 / Inputs: 无显式参数；可使用捕获状态 / no explicit parameters; may use captured state.
     * 输出 / Returns: `operation.abort.abort(signal.reason)`.
     * 副作用 / Effects: `operation.abort.abort`.
     * 失败 / Failure: 无直接 throw；依赖调用仍可能抛出或拒绝，处理方式见本实现 / no direct throw; dependency calls may throw or reject as handled by this implementation.
     */
    const abort = () => operation.abort.abort(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    /**
     * 入口 / Entry: Desktops.installIme.output.
     * 功能：在管理桌面服务及 RFB 通道中，执行此领域的具体处理步骤并返回其结果；处理结果记录到 `operation.view.log`（`Desktops`）。
     * Purpose: Executes the domain-specific processing steps and returns their outcome in `Desktops`; the outcome is recorded in `operation.view.log`. Module context: Owns desktop services and RFB channels, coordinating project desktops, single applications and clipboard shutdown.
     * 处理：通过 `redactValues`, `inline.slice`, `log` 协调依赖；下列分支决定是否继续、返回或拒绝。
     * Processing: Coordinates its dependencies through `redactValues`, `inline.slice`, `log`; the branches below determine continuation, return or refusal.
     * 输入 / Inputs: line: string
     * 输出 / Returns: 无显式返回值；异步实现成功时完成 Promise / no explicit value; async implementations resolve on success.
     * 副作用 / Effects: 更新 / updates `operation.view.log`.
     * 失败 / Failure: 无直接 throw；依赖调用仍可能抛出或拒绝，处理方式见本实现 / no direct throw; dependency calls may throw or reject as handled by this implementation.
     */
    const output = (line: string) => {
      const value = redactValues(line, operation.privateValues || []);
      operation.view.log = (operation.view.log + value).slice(-16384); log(value);
    };
    /**
     * 入口 / Entry: Desktops.installIme.callback@308.
     * 功能：处理注册方交给此闭包的异步分支，执行下述状态更新、结果构造或失败处理（inline.then）。
     * Purpose: Handles the asynchronous branch supplied by its registrant, performing the state updates, result construction or failure handling below (inline.then).
     * 输入 / Inputs: result
     * 输出 / Returns: `result`.
     * 副作用 / Effects: `this.operations.delete`; `this.installed.add`.
     * 拒绝 / Refusals: 条件 / conditions `result.code !== 0`; 异常 / errors `new AppError(result.stderr.trim() || '输入法安装失败（退出码 ' + result.code + '）', 409)`.
     */
    const running = (this.projectDesktop
      ? this.projectDesktop.start(id, 'ime', undefined, { projectId: projectId!, live }, operation.abort.signal, output,
        (binding, values) => {
          operation.privateValues = values;
          Object.assign(operation.view, { projectId: binding.projectId, directory: binding.directory,
            networkIsolation: binding.networkIsolation, preferences: binding.preferences });
        })
      : guestTask(this.machines, id, imeInstall(vm.distro), operation.abort.signal, output))
      .then(result => {
        if (result.code !== 0) throw new AppError(result.stderr.trim() || '输入法安装失败（退出码 ' + result.code + '）', 409);
        this.finish(id, operation);
        return result;
      }).catch((error: Error) => {
        this.finish(id, operation, error);
        throw error;
      }).finally(() => signal.removeEventListener('abort', abort));
    const completion = running.then(() => {}, () => {});
    operation.done = completion; this.pending.add(completion);
    void completion.finally(() => this.pending.delete(completion));
    return running;
  }

  /** 浏览器断开时取消身份探测，旧版仅允许固定的 VNC 回环端口。 */
  private async desktopCommand(id: string, requestedProject?: string | null, readOnly = false, signal?: AbortSignal) {
    if (!this.projectDesktop) return 'exec nc 127.0.0.1 5901';
    return this.projectDesktop.command(id, requestedProject, readOnly, signal);
  }

  /** Bind one browser to one boot. The caller supplies the protocol close reason on setup failure. */
  async attach(id: string, socket: WebSocket, readOnly = false, port = 5901,
    appSession?: string, projectId?: string | null) {
    if (!Number.isInteger(port) || port < 5901 || port > 5917 || (!appSession && port !== 5901))
      throw new AppError('无效的桌面端口', 400);
    if (socket.readyState !== WebSocket.OPEN) return;
    const live = this.machines.live.get(id);
    if (!live) throw new AppError('发行版尚未就绪', 409);
    const boot = { live, startedAt: live.startedAt };
    const abort = new AbortController();
    let stopWatching: (() => void) | undefined;
    let ssh: DesktopClient | undefined;
    let channel: ClientChannel | undefined;
    let browser: ReturnType<typeof createWebSocketStream> | undefined;
    let frames: Transform | undefined;
    let filter: ReadOnlyRfb | undefined;

    const check = () => {
      abort.signal.throwIfAborted();
      if (this.closed || this.machines.closing || socket.readyState !== WebSocket.OPEN ||
          !this.sameBoot(id, boot) || this.machines.incidentLocked?.(id))
        throw new AppError('桌面连接已失效', 409);
    };
    const dispose = () => {
      // A pending connection or exec may still hand us a resource after the first cancellation.
      if (!abort.signal.aborted) {
        abort.abort();
        stopWatching?.();
        socket.off('message', binaryFrame);
        socket.off('close', dispose);
        browser?.unpipe();
        frames?.destroy();
        filter?.destroy();
        if (browser && !browser.destroyed) {
          const stream = browser;
          if (socket.readyState === WebSocket.CLOSING) {
            // The ws adapter can still receive this event after unpipe. Drain it so the close reply is readable.
            stream.resume();
            socket.once('close', () => stream.destroy());
          } else stream.destroy();
        }
      }
      const stream = channel, client = ssh;
      channel = undefined;
      ssh = undefined;
      stream?.destroy();
      if (client) {
        client.off('close', remoteClosed);
        client.off('error', remoteClosed);
        client.destroy();
      }
    };
    const remoteClosed = () => {
      if (abort.signal.aborted) return;
      if (socket.readyState === WebSocket.OPEN) {
        if (browser) socket.close();
        else closeSocket(socket, 'desktopUnavailable');
      }
      dispose();
    };
    const revoke = () => {
      socket.terminate();
      dispose();
    };
    const binaryFrame = (raw: import('ws').RawData, binary: boolean) => {
      const bytes = Array.isArray(raw) ? raw.reduce((sum, part) => sum + part.byteLength, 0) : raw.byteLength;
      if (!binary || bytes > SOCKET_CLIENT_BYTES) {
        closeSocket(socket, binary ? 'messageTooLarge' : 'binaryRfbRequired');
        dispose();
      }
    };

    try {
      check();
      socket.prependListener('message', binaryFrame);
      socket.once('close', dispose);
      if (appSession) stopWatching = this.apps.onSessionInvalidated(id, appSession, revoke);
      else {
        const previous = this.watchers.get(id);
        if (previous && !this.sameBoot(id, previous)) this.disconnect(id);
        const watchers = this.watchers.get(id) || { ...boot, listeners: new Set<() => void>() };
        watchers.listeners.add(revoke);
        this.watchers.set(id, watchers);
        stopWatching = () => {
          watchers.listeners.delete(revoke);
          if (!watchers.listeners.size && this.watchers.get(id) === watchers) this.watchers.delete(id);
        };
      }
      const command = appSession ? await this.apps.connectionCommand(id, appSession, port)
        : await this.desktopCommand(id, projectId, readOnly, abort.signal);
      check();
      ssh = await this.machines.connect(id, 10000, abort.signal);
      check();
      ssh.once('close', remoteClosed);
      ssh.on('error', remoteClosed);
      channel = await openDesktopChannel(ssh, command, abort.signal);
      check();

      browser = createWebSocketStream(socket);
      frames = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          for (let offset = 0; offset < chunk.length; offset += SOCKET_SERVER_BYTES)
            this.push(chunk.subarray(offset, offset + SOCKET_SERVER_BYTES));
          done();
        },
      });
      for (const stream of [browser, frames, channel]) stream.on('error', remoteClosed);
      browser.once('close', remoteClosed);
      channel.once('close', remoteClosed);
      channel.pipe(frames).pipe(browser);
      if (readOnly) {
        filter = new ReadOnlyRfb();
        filter.on('error', remoteClosed);
        browser.pipe(filter).pipe(channel);
      } else browser.pipe(channel);
    } catch (error) {
      dispose();
      throw error;
    }
  }
}
