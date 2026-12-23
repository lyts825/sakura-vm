/**
 * 模块职责：管理单应用窗口、剪贴板策略和持久运行记录，原会话停止按完整票据核验。
 * Module purpose: Owns single-app windows, clipboard policies and durable runs; stopping verifies complete original tickets.
 */
import type { WorkspacesV1 } from './service-contracts/v1.ts';
import { randomUUID } from 'node:crypto';
import { ProjectSessionLifetime } from './project-session-lifetime.ts';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { VmAccess as Machines } from './vm-access.ts';
import { captureOperationCheck, withOperationCheck } from './operation-context.ts';
import { vmLifetime } from './vm-lifetime.ts';
import { vmHostIdentity } from './vm-reference.ts';
import { AppError } from '../../../packages/contracts/src/errors.ts';
import { vmDir } from './paths.ts';
import { readStore, writeStore } from './local-store.ts';
import { projectVersion, type Project } from './project-config.ts';

import { projectTerminalsFor, type TerminalService as ProjectTerminals } from './terminal-backend.ts';
import { ProjectRunScopes } from './project-run-scope.ts';
import {
  ProjectIdentities,
  projectIdentitySchema,
  projectIdentityRunSchema,
  projectIdentitySources,
} from './project-identity.ts';
import {
  appIdentity,
  appOriginSchema,
  appReceiptSchema,
  appStatusSchema,
  appStopSchema,
  appRetirementSchema,
  appAbsenceSchema,
  appRecoverySchema,
  SingleAppControl,
  type AppOrigin,
  type AppReceipt,
} from './single-app-sandbox.ts';

export const singleAppProgram = z.string().regex(/^[A-Za-z][A-Za-z0-9+._-]{0,63}$/);
export const singleAppClipboard = z.object({ copy: z.boolean(), paste: z.boolean() }).strict();
const clipboardStoreSchema = z.object({ version: z.literal(1), rules: z.record(singleAppProgram, singleAppClipboard) }).strict()
  .refine(value => Object.keys(value.rules).length <= 64, '单应用剪贴板规则不能超过 64 条');
type ClipboardRules = z.infer<typeof clipboardStoreSchema>['rules'];
export const singleAppInput = z.object({ program: singleAppProgram,
  args: z.array(z.string().max(256).refine(value => !/[\x00-\x1f]/.test(value))).max(12).default([]),
  resolution: z.enum(['800x600', '1024x768', '1280x800']).default('1024x768'),
  clipboard: singleAppClipboard.default({ copy: true, paste: true }),
}).strict();
export const singleAppViewSchema = z.object({ id: z.uuid(), vmId: z.uuid(), program: z.string(), display: z.number().int(),
  port: z.number().int(), resolution: z.string(), clipboard: singleAppClipboard, startedAt: z.string(), projectId: z.string().optional(),
  networkIsolation: z.enum(['host', 'private']).optional(), password: z.string(), dataDirectory: z.string(), revoked: z.boolean(),
  projectOwner: z.object({ uid: z.number().int().min(20000).max(59999), user: z.string() }).strict().optional(),
  applicationOwner: z.object({ uid: z.number().int().min(1000), user: z.string() }).strict().optional(),
  cleanupPending: z.boolean(), lastError: z.string().optional(),
  status: z.enum(['running', 'stopped', 'relaunch-required', 'preparing', 'cleanup-pending', 'review-required']),
}).strict();
export type SingleAppWindowView = z.infer<typeof singleAppViewSchema>;
const digest = z.string().regex(/^[a-f0-9]{64}$/);

export const singleAppRunRecordSchema = z.object({ version: z.literal(1), id: z.uuid(), vmId: z.uuid(),
  program: singleAppProgram, args: singleAppInput.shape.args, resolution: singleAppInput.shape.resolution,
  clipboard: singleAppClipboard, startedAt: z.string(), projectId: z.string().regex(/^(default|[a-f0-9]{16})$/),
  directory: z.string().startsWith('/'), networkIsolation: z.enum(['host', 'private']), configVersion: digest,
  bootId: z.uuid(), build: digest, nativeBuild: digest,
  phase: z.enum(['intent', 'prepared', 'starting', 'running', 'stopping', 'stopped', 'cleanup-failed']),
  identity: projectIdentitySchema, run: projectIdentityRunSchema.nullable(), receipt: appReceiptSchema.nullable(),
  revoked: z.boolean().default(false), retirement: appRetirementSchema.nullable(), closure: projectIdentityRunSchema.nullable(),
  lastError: z.string().max(128).optional(),
  absence: appAbsenceSchema.optional(),
}).strict().superRefine((value, ctx) => {
  if (value.identity.projectId !== value.projectId || value.identity.directory !== value.directory ||
      value.identity.networkIsolation !== value.networkIsolation || value.identity.phase !== 'active' ||
      (value.run && (value.run.runId !== value.id || value.run.bootId !== value.bootId || value.run.mode !== 'independent' ||
        value.run.build !== value.nativeBuild || (['registryId', 'identityId', 'projectId', 'revision'] as const)
          .some(key => value.identity[key] !== value.run![key]))) ||
      (value.receipt && (!value.run || value.receipt.id !== value.id || value.receipt.build !== value.build ||
        JSON.stringify(value.receipt.origin) !== JSON.stringify(origin(value)))) ||
      (['prepared', 'starting', 'running'].includes(value.phase) && (!value.run || !value.receipt)) ||
      (value.phase === 'running' && value.receipt?.state !== 'running') ||
      (value.closure && (!value.run || !sameRun(value.closure, value.run) ||
        (value.retirement ? value.retirement.bootId === value.bootId : value.closure.phase !== 'closed'))) ||
      (value.phase === 'stopped' && (value.run ? !value.closure : !value.absence)) ||
      (value.retirement && (!['stopped', 'stopping', 'cleanup-failed'].includes(value.phase) || value.retirement.bootId === value.bootId)) ||
      (value.absence && (!['stopped', 'stopping', 'cleanup-failed'].includes(value.phase) || value.run || value.receipt || value.absence.id !== value.id ||
        value.absence.bootId !== value.bootId || value.absence.nativeBuild !== value.nativeBuild)))
    ctx.addIssue({ code: 'custom', message: '单应用持久运行记录不完整' });
});
type Session = z.infer<typeof singleAppRunRecordSchema>;

// 保留窗口启动时的身份和配置，供原会话释放租约时核对。
// Capture launch identity and settings for original-session lease retirement.
function sessionReceipt(session: Session) {
  return { runId: session.id, bootId: session.bootId, projectId: session.projectId, vmId: session.vmId,
    program: session.program, args: session.args, resolution: session.resolution, clipboard: session.clipboard,
    startedAt: session.startedAt, directory: session.directory, networkIsolation: session.networkIsolation,
    configVersion: session.configVersion, build: session.build, nativeBuild: session.nativeBuild,
    identity: session.identity, run: session.run };
}
const journalSchema = z.object({ version: z.literal(1), sessions: z.array(singleAppRunRecordSchema).max(1024) }).strict()
  .refine(value => new Set(value.sessions.map(session => session.id)).size === value.sessions.length);
type Live = NonNullable<ReturnType<Machines['live']['get']>>;
type Preparation = Awaited<ReturnType<ProjectTerminals['prepare']>>;
type Options = { deferInitialization?: boolean; rootDirectory?: string; terminals?: Pick<ProjectTerminals, 'prepare' | 'close'>;
  scopes?: Pick<ProjectRunScopes, 'identity'>; identities?: Pick<ProjectIdentities, 'install'>;
  control?: Pick<SingleAppControl, 'install' | 'call' | 'streamCommand' | 'recover' | 'legacy' | 'prepareRun'>;
  nativeBuild?: () => Promise<string>; exitPollMs?: number };

const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

// 允许阶段推进，要求所有运行标识保持一致。
// Allow phase changes while matching all run identifiers.
function sameRun(left: z.infer<typeof projectIdentityRunSchema>, right: z.infer<typeof projectIdentityRunSchema>) {
  return Object.keys(left).every(key => key === 'phase' || left[key as keyof typeof left] === right[key as keyof typeof right]);
}

// 合并登记时拒绝替换启动参数、项目归属和已确认的回执。
// Reject changes to launch arguments, project ownership or established receipt fields during merge.
function matchOriginal(old: Session, session: Session) {
  const immutable = ['id', 'vmId', 'program', 'args', 'resolution', 'clipboard', 'startedAt', 'projectId', 'directory',
    'networkIsolation', 'configVersion', 'bootId', 'build', 'nativeBuild', 'identity'] as const;
  if (immutable.some(key => !same(old[key], session[key])) ||
      (old.run && !same(old.run, session.run)) ||
      (old.receipt && (!session.receipt ||
        (['uid', 'gid', 'user', 'home', 'runtime', 'password', 'display', 'port', 'image', 'tools'] as const)
          .some(key => !same(old.receipt![key], session.receipt![key])) ||
        (['homeDevice', 'homeInode', 'runtimeDevice', 'runtimeInode', 'directoryView', 'supervisor', 'endpoint', 'processes'] as const)
          .some(key => old.receipt![key] !== null && !same(old.receipt![key], session.receipt![key])))))
    throw new AppError('单应用原持久票据已变化，保留原记录', 409, 'SINGLE_APP_HOST_CHANGED');
}

// 以完整运行票据和原启动参数构造客户机请求。
// Build guest requests from the complete run ticket and original launch settings.
function origin(session: Pick<Session, 'identity' | 'run' | 'program' | 'args' | 'resolution' | 'clipboard' | 'configVersion'>): AppOrigin {
  if (!session.run) throw new AppError('单应用原完整运行票据尚未确认', 503, 'SINGLE_APP_RUN_PENDING');
  return appOriginSchema.parse({ identity: session.identity, run: session.run, program: session.program, args: session.args,
    resolution: session.resolution, clipboard: session.clipboard, configVersion: session.configVersion });
}

// Reloaded desktop services can share the same VM lock while an earlier owner is checking a window.
const activeExitChecks = new WeakMap<object, Map<string, Promise<void>>>();

/** Persisted exact original runs remain cleanup-retryable across service reloads. */
export class SingleAppWindows {
  private sessions = new Map<string, Session>();
  private loaded = new Map<string, Promise<void>>();
  private leases = new Map<string, () => void | Promise<void>>();
  private livePins = new Map<string, Live>();
  private sessionListeners = new Map<string, Set<() => void>>();
  private pending = new Set<Promise<unknown>>();
  private watchers = new Map<string, NodeJS.Timeout>();
  private readonly exitChecks: Map<string, Promise<void>>;
  private closed = false;
  private closeAbort = new AbortController();
  private removeConfigGuard?: () => void;
  private terminals?: Pick<ProjectTerminals, 'prepare' | 'close'>;
  private scopes: Pick<ProjectRunScopes, 'identity'>;
  private identities: Pick<ProjectIdentities, 'install'>;
  private control: Pick<SingleAppControl, 'install' | 'call' | 'streamCommand' | 'recover' | 'legacy' | 'prepareRun'>;
  private initialized = false;

  // 关联实例、项目和窗口控制器，按需延后注册监听器。
  // Bind the VM, workspace and window services and optionally defer listener registration.
  constructor(private machines: Machines, private workspaces?: WorkspacesV1, private options: Options = {}) {
    const host = vmHostIdentity(machines);
    this.exitChecks = activeExitChecks.get(host) || new Map<string, Promise<void>>();
    activeExitChecks.set(host, this.exitChecks);
    this.terminals = options.terminals;
    this.scopes = options.scopes || new ProjectRunScopes(machines);
    this.identities = options.identities || new ProjectIdentities(machines);
    this.control = options.control || new SingleAppControl(machines);
    if (!options.deferInitialization) this.init();
  }

  // 安装项目配置保护，防止未结束的窗口丢失原目录或网络归属。
  // Guard project settings so active windows retain their original directory and network.
  init() {
    if (this.closed) throw new AppError('单应用服务已关闭', 503);
    if (this.initialized) return;
    try {
      this.removeConfigGuard = this.workspaces?.beforeConfigChange(async (id, previous, next) => {
        if (previous.directory === next.directory && (previous.networkIsolation || 'host') === (next.networkIsolation || 'host')) return;
        await this.load(id);
        await this.sync(id);
        if ([...this.sessions.values()].some(session => session.vmId === id &&
            session.projectId === (previous._workspace || 'default') && session.phase !== 'stopped'))
          throw new AppError('请先停止此项目的单应用窗口并确认原运行清理，再修改目录或网络隔离模式', 409, 'SINGLE_APP_RUNS_MUST_STOP');
      });
      this.machines.on('change', this.onChange);
      this.machines.on('incident-lockdown', this.onLock);
      this.terminals ||= this.workspaces ? projectTerminalsFor(this.machines, this.workspaces) : undefined;
      this.initialized = true;
    } catch (error) {
      this.machines.off('change', this.onChange);
      this.machines.off('incident-lockdown', this.onLock);
      this.removeConfigGuard?.();
      this.removeConfigGuard = undefined;
      throw error;
    }
  }

  // 定位当前实例的单应用会话登记。
  // Locate the VM’s single-application session register.
  private file(id: string) { return join(this.options.rootDirectory || vmDir(id), 'single-app-runs.json'); }

  // 读取并核对会话所属实例，拒绝混入其他实例的记录。
  // Read the register and reject sessions belonging to another VM.
  private async readJournal(id: string) {
    let journal: z.infer<typeof journalSchema>;
    try { journal = journalSchema.parse(await readStore(this.file(id), () => ({ version: 1, sessions: [] }))); }
    catch { throw new AppError('单应用主机登记无法核对，保留原记录', 409, 'SINGLE_APP_HOST_CHANGED'); }
    if (journal.sessions.some(session => session.vmId !== id)) throw new AppError('单应用登记属于其他实例', 409, 'SINGLE_APP_HOST_CHANGED');
    return journal;
  }
  /** 先核对整份登记。所有新增会话都通过同一份规则后，才写入内存。
   * Validate every incoming session and one policy snapshot before publishing any new session. */
  private async sync(id: string) {
    const journal = await this.readJournal(id);
    this.machines.get(id);
    let rules: ClipboardRules | undefined;
    for (const saved of journal.sessions) {
      const current = this.sessions.get(saved.id);
      if (current) matchOriginal(current, saved);
      else if (saved.phase !== 'stopped') this.enforcePolicy(saved, rules ??= this.policyRules(id));
    }
    for (const saved of journal.sessions) {
      const current = this.sessions.get(saved.id);
      if (current) {
        saved.revoked ||= current.revoked;
        current.revoked ||= saved.revoked;
        if (saved.phase !== 'stopped') continue;
        this.disconnect(saved.id);
      }
      this.sessions.set(saved.id, saved);
    }
    return journal;
  }

  /** 并发首次读取共享一次结果。失败只清除本次读取，修复登记或规则后可重试。
   * Share the initial read and evict only its own rejected promise. */
  // 合并首次加载请求，失败后允许重新读取。
  // Share the initial load and allow a later retry on failure.
  private async load(id: string) {
    const pending = this.loaded.get(id);
    if (pending) return pending;
    const loading = this.sync(id).then(() => {});
    this.loaded.set(id, loading);
    try { await loading; }
    catch (error) {
      if (this.loaded.get(id) === loading) this.loaded.delete(id);
      throw error;
    }
  }

  // 合并现有登记，保留已停止状态和已撤销权限。
  // Merge with stored sessions while preserving stops and revocations.
  private async save(id: string) {
    const previous = await this.readJournal(id);
    const merged = new Map(previous.sessions.map(session => [session.id, session]));
    for (const session of this.sessions.values()) if (session.vmId === id) {
      const old = merged.get(session.id);
      if (old) {
        matchOriginal(old, session);
        // A concurrently reloaded owner can retire this same run. Never erase
        // another UUID, resurrect a stopped row, or relax its saved revocation.
        if (old.phase === 'stopped') { old.revoked ||= session.revoked; merged.set(session.id, old); continue; }
        session.revoked ||= old.revoked;
      }
      merged.set(session.id, session);
    }
    return writeStore(this.file(id), journalSchema.parse({ version: 1, sessions: [...merged.values()] }));
  }

  // 按会话所属实例逐一清理连接和缓存，仍有租约时保留核销依据。
  // Clean up connections and caches per VM and retain evidence for outstanding leases.
  private onChange = () => {
    for (const id of this.loaded.keys())
      if (!this.machines.records.has(id)) this.loaded.delete(id);
    for (const session of this.sessions.values()) {
      const { vmId, id } = session;
      if (!this.machines.records.has(vmId)) {
        this.disconnect(id);
        clearTimeout(this.watchers.get(id));
        this.watchers.delete(id);
        // A live owner still needs its original receipt to finish releasing the lease.
        if (!this.leases.has(id)) {
          this.livePins.delete(id);
          this.sessions.delete(id);
        }
        continue;
      }
      const live = this.machines.live.get(vmId);
      if (!live || live !== this.livePins.get(id) || live.status !== 'running') this.disconnect(id);
    }
  };

  // 断开被封锁实例的所有窗口连接。
  // Disconnect every window on the locked VM.
  private onLock = (id: string) => { for (const session of this.sessions.values()) if (session.vmId === id) this.disconnect(session.id); };

  // 通知当前会话的连接失效并释放监听器。
  // Invalidate the session’s connections and release listeners.
  private disconnect(id: string) {
    const listeners = this.sessionListeners.get(id); this.sessionListeners.delete(id);
    for (const listener of listeners || []) {
      try { listener(); }
      catch { console.warn('单应用窗口断开通知失败', id); }
    }
  }

  // 在原会话身份下发起租约核销。
  // Retire the lease under the original session identity.
  private async retireLease(session: Session) {
    return ProjectSessionLifetime.retireOriginal(this.machines, session.vmId, sessionReceipt(session),
      () => this.retireLeaseNative(session));
  }

  // 取消观察和连接，租约释放成功后才清除运行绑定。
  // Cancel watches and connections and drop the live binding after successful release.
  private async retireLeaseNative(session: Session) {
    this.disconnect(session.id); clearTimeout(this.watchers.get(session.id)); this.watchers.delete(session.id);
    await this.leases.get(session.id)?.(); this.leases.delete(session.id); this.livePins.delete(session.id);
  }

  // 写入前检查取消、关闭、实例封锁和预期运行身份。
  // Check cancellation, shutdown, lockdown and the expected live VM before writing.
  private checkWrite(id: string, signal?: AbortSignal, expected?: Live) {
    signal?.throwIfAborted();
    if (this.machines.closing) throw new AppError('服务正在关闭', 503);
    this.machines.requireUnlocked(id);
    if (expected) this.live(id, expected);
  }

  /** 只等待已经持锁的退出观察，不重放显式写入。后台检查失败时保留原票据并返回错误。 */
  private async foreground<T>(id: string, signal: AbortSignal | undefined, action: () => Promise<T>) {
    signal?.throwIfAborted();
    const key = `single-app:${id}`;
    const observer = this.exitChecks.get(id);
    if (!observer) return this.machines.locked(key, action);

    const live = this.machines.live.get(id), startedAt = live?.startedAt;
    const verify = captureOperationCheck();
    const timeout = AbortSignal.timeout(15000);
    const waiting = AbortSignal.any([timeout, ...(signal ? [signal] : []), ...(this.closed ? [] : [this.closeAbort.signal]),
      ...(live ? [vmLifetime(id, live).signal] : [])]);
    waiting.throwIfAborted();
    await new Promise<void>((resolve, reject) => {
      const abort = () => reject(timeout.aborted
        ? new AppError('应用窗口退出检查尚未完成，请稍后重试', 409, 'SINGLE_APP_CHECK_PENDING')
        : waiting.reason);
      waiting.addEventListener('abort', abort, { once: true });
      void observer.then(resolve, error => reject(error instanceof AppError ? error :
        new AppError('应用窗口退出状态未确认，请刷新后重试', 503, 'SINGLE_APP_EXIT_UNCONFIRMED')))
        .finally(() => waiting.removeEventListener('abort', abort));
    });
    waiting.throwIfAborted();
    return this.machines.locked(key, async () => {
      await verify();
      this.checkWrite(id, waiting);
      if (!live || this.live(id, live).startedAt !== startedAt)
        throw new AppError('单应用客户机已变化，请刷新后重试', 409, 'SINGLE_APP_LIVE_CHANGED');
      return action();
    });
  }

  /** A failed background status check must be visible to any request waiting for this lock. */
  private watch(id: string) {
    if (this.closed || this.watchers.has(id) || !this.leases.has(id) || this.sessions.get(id)?.phase !== 'running') return;
    const timer = setTimeout(() => {
      this.watchers.delete(id); const known = this.sessions.get(id);
      if (!known || this.closed || !this.leases.has(id) || known.phase !== 'running') return;
      if (this.exitChecks.has(known.vmId)) { this.watch(id); return; }
      let entered = false;
      const observer = (async () => this.machines.locked(`single-app:${known.vmId}`, async () => {
        entered = true;
        await this.sync(known.vmId);
        const session = this.sessions.get(id)!;
        if (!this.leases.has(id)) return;
        if (session.phase === 'stopped') { await this.retireLease(session); return; }
        if (session.phase !== 'running' || this.closed || this.machines.state(session.vmId) !== 'running') return;
        this.live(session.vmId, this.livePins.get(id));
        const status = await this.status(session);
        if (status.state === 'exited' || status.state === 'stopped') await this.terminate(session);
      }))();
      if (entered) this.exitChecks.set(known.vmId, observer);
      const operation = observer.catch(error => {
        if (entered) {
          this.disconnect(id);
          const current = this.sessions.get(id);
          if (current) current.lastError = error instanceof AppError ? error.code || 'SINGLE_APP_EXIT_UNCONFIRMED' : 'SINGLE_APP_EXIT_UNCONFIRMED';
        }
      }).finally(() => {
        if (this.exitChecks.get(known.vmId) === observer) this.exitChecks.delete(known.vmId);
        this.pending.delete(operation); this.watch(id);
      });
      this.pending.add(operation);
    }, this.options.exitPollMs ?? 2000);
    timer.unref(); this.watchers.set(id, timer);
  }

  // 仅为仍允许连接的原窗口登记失效通知，返回取消订阅函数。
  // Register an invalidation listener for an eligible window and return its disposer.
  onSessionInvalidated(id: string, sessionId: string, listener: () => void) {
    const session = this.sessions.get(z.uuid().parse(sessionId));
    if (session) this.enforcePolicy(session);
    if (!session || session.vmId !== id || session.phase !== 'running' || session.revoked || this.machines.state(id) !== 'running')
      throw new AppError('应用窗口会话已失效，请停止并重开', 409);
    const listeners = this.sessionListeners.get(sessionId) || new Set<() => void>();
    listeners.add(listener);
    this.sessionListeners.set(sessionId, listeners);
    return () => { listeners.delete(listener); if (!listeners.size && this.sessionListeners.get(sessionId) === listeners)
      this.sessionListeners.delete(sessionId); };
  }

  // 定位该实例的按程序剪贴板规则。
  // Locate per-program clipboard rules for this VM.
  private clipboardFile(id: string) { return join(vmDir(id), 'single-app-clipboard.json'); }

  // 同步读取该实例的全部规则，仅在文件缺失时使用空集。
  // Read all rules synchronously and use an empty set only for a missing file.
  private policyRules(id: string): ClipboardRules {
    try { return clipboardStoreSchema.parse(JSON.parse(readFileSync(this.clipboardFile(id), 'utf8'))).rules; }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
      throw new AppError('单应用剪贴板规则无法核对', 409, 'SINGLE_APP_CLIPBOARD_POLICY_CHANGED');
    }
  }

  /** 接入、列出或复查连接时重新读取规则。读取失败必须断开已有连接。
   * Recheck the latest rules on access and disconnect when a live policy cannot be verified. */
  private enforcePolicy(session: Session, rules?: ClipboardRules) {
    try { rules ??= this.policyRules(session.vmId); }
    catch (error) { this.disconnect(session.id); throw error; }
    const rule = rules[session.program];
    if (rule && ((session.clipboard.copy && !rule.copy) || (session.clipboard.paste && !rule.paste))) {
      session.revoked = true; this.disconnect(session.id);
    }
  }

  // 校验实例和持久化格式，返回按程序索引的规则。
  // Validate the VM and persisted format and return rules keyed by program.
  async clipboardPolicies(id: string) {
    this.machines.get(id);
    return clipboardStoreSchema.parse(await readStore(this.clipboardFile(id), () => ({ version: 1, rules: {} }))).rules;
  }

  // 先校验并提交规则，再收紧既有窗口，后续登记失败也不恢复连接。
  // Validate and commit a rule before revoking existing connections, even if session persistence then fails.
  async saveClipboardPolicy(id: string, program: string, raw: unknown, signal?: AbortSignal) {
    singleAppProgram.parse(program);
    const clipboard = singleAppClipboard.parse(raw);
    this.machines.get(id);
    this.machines.requireUnlocked(id);
    return this.foreground(id, signal, async () => {
      await this.load(id);
      await this.sync(id);
      const rules = await this.clipboardPolicies(id);
      const next = clipboardStoreSchema.parse({ version: 1, rules: { ...rules, [program]: clipboard } });
      const check = async () => {
        this.machines.get(id);
        this.checkWrite(id, signal);
      };
      await withOperationCheck(check, () => writeStore(this.clipboardFile(id), next));
      // Only the published rule can revoke a connection. A failed journal update
      // must not undo a restriction already in force on disk.
      for (const session of this.sessions.values())
        if (session.vmId === id && session.program === program && session.phase !== 'stopped')
          this.enforcePolicy(session, next.rules);
      await this.save(id);
      return { program, clipboard };
    });
  }

  // 串行删除指定程序的规则，返回原规则是否存在。
  // Serialize rule removal and report whether the program had a rule.
  async removeClipboardPolicy(id: string, program: string, signal?: AbortSignal) {
    singleAppProgram.parse(program); this.machines.get(id); this.machines.requireUnlocked(id);
    return this.foreground(id, signal, async () => {
      const rules = await this.clipboardPolicies(id), removed = Object.hasOwn(rules, program);
      this.checkWrite(id, signal);
      await writeStore(this.clipboardFile(id), { version: 1, rules: Object.fromEntries(Object.entries(rules).filter(([key]) => key !== program)) });
      return { removed, program };
    });
  }

  // 要求实例运行中，提供原运行对象时一并核对。
  // Require a running VM and match the supplied live object when present.
  private live(id: string, expected?: Live) {
    const live = this.machines.live.get(id);
    if (this.machines.state(id) !== 'running' || !live || (expected && live !== expected))
      throw new AppError('原单应用客户机运行身份已变化，请保留原票据并恢复核对', 409, 'SINGLE_APP_LIVE_CHANGED');
    return live;
  }

  // 在同一次实例运行中获取客户机启动标识。
  // Read the guest boot ID within the same live VM.
  private async boot(id: string, live: Live, signal?: AbortSignal) {
    this.live(id, live); const result = await this.machines.exec(id, 'cat /proc/sys/kernel/random/boot_id', 5000, signal); this.live(id, live);
    if (result.code !== 0) throw new AppError('单应用原客户机 boot 无法核对', 409, 'SINGLE_APP_BOOT_CHANGED');
    return z.uuid().parse(result.stdout.trim());
  }

  // 在原项目中重读配置，拒绝运行或配置版本发生变化的请求。
  // Reload the captured project and reject a changed live VM or configuration revision.
  private async validateCapture(id: string, live: Live, projectId: string, version: string, signal?: AbortSignal) {
    this.checkWrite(id, signal, live);
    const current = await this.workspaces!.projects.inScope(id, projectId, () => this.workspaces!.config(id));
    this.checkWrite(id, signal, live);
    if (projectVersion(current) !== version || (current._workspace || 'default') !== projectId)
      throw new AppError('原单应用项目配置已变化，请按原配置重试', 409, 'SINGLE_APP_CONFIG_CHANGED');
  }

  // 核对回执与原会话、控制器版本和完整启动来源。
  // Match the receipt to the original session, controller build and launch origin.
  private matchReceipt(session: Session, raw: unknown): AppReceipt {
    const receipt = appReceiptSchema.parse(raw);
    if (receipt.id !== session.id || receipt.build !== session.build || !same(receipt.origin, origin(session)))
      throw new AppError('单应用客户机回执不属于原运行', 409, 'SINGLE_APP_RECEIPT_CHANGED');
    if (session.receipt) matchOriginal(session, { ...session, receipt });
    return receipt;
  }

  // 查询客户机并核实运行身份、回执和图形监听端点。
  // Query the guest and check live identity, receipt and display listener.
  private async status(session: Session) {
    const live = this.live(session.vmId);
    const result = appStatusSchema.parse(await this.control.call(session.vmId, session.build, 'status', origin(session)));
    this.live(session.vmId, live); this.matchReceipt(session, result.receipt);
    if (result.state === 'running' && (session.receipt?.endpoint === null || !same(result.endpoint, session.receipt?.endpoint)))
      throw new AppError('单应用真实图形监听已变化', 409, 'SINGLE_APP_LISTENER_CHANGED');
    return result;
  }

  // 将登记投影为公开窗口状态，区分需重开与待清理。
  // Project a public view distinguishing relaunch from pending cleanup.
  private view(session: Session, status: SingleAppWindowView['status'] = session.phase === 'running' ?
    (session.revoked ? 'relaunch-required' : 'running') : session.phase === 'stopped' ? 'stopped' : 'cleanup-pending'): SingleAppWindowView {
    return singleAppViewSchema.parse({ id: session.id, vmId: session.vmId, program: session.program, display: session.receipt?.display || 0,
      port: session.receipt?.port || 0, resolution: session.resolution, clipboard: session.clipboard, startedAt: session.startedAt,
      projectId: session.projectId, networkIsolation: session.networkIsolation, password: session.receipt?.password || '',
      dataDirectory: appIdentity(session.id).home, revoked: session.revoked, projectOwner: { uid: session.identity.uid, user: session.identity.account },
      applicationOwner: session.receipt ? { uid: session.receipt.uid, user: session.receipt.user } : undefined,
      cleanupPending: status === 'cleanup-pending' || (session.phase !== 'running' && session.phase !== 'stopped'), lastError: session.lastError,
      status });
  }

  // 逐个核对该实例的窗口，保留无法确认的清理状态。
  // Check windows for this VM individually and preserve unresolved cleanup states.
  async list(id: string) {
    this.machines.get(id); await this.load(id); await this.sync(id);
    const rows = await Promise.all([...this.sessions.values()].filter(session => session.vmId === id).map(async session => {
      if (session.phase === 'stopped') return this.view(session, 'stopped');
      try { this.enforcePolicy(session); }
      catch { return { ...this.view(session, 'cleanup-pending'), cleanupPending: true, lastError: 'SINGLE_APP_CLIPBOARD_POLICY_CHANGED' }; }
      if (this.machines.state(id) === 'paused') return this.view(session, 'cleanup-pending');
      if (session.phase !== 'running' || this.machines.state(id) !== 'running') return this.view(session,
        ['intent', 'prepared', 'starting'].includes(session.phase) ? 'preparing' : 'cleanup-pending');
      try { const state = await this.status(session); return this.view(session, state.state === 'running'
        ? (session.revoked ? 'relaunch-required' : 'running') : 'cleanup-pending'); }
      catch (error) { return { ...this.view(session, 'cleanup-pending'), cleanupPending: true,
        lastError: error instanceof AppError ? error.code || 'SINGLE_APP_CONTROL_FAILED' : 'SINGLE_APP_CONTROL_FAILED' }; }
    }));
    if (this.machines.state(id) === 'running') {
      const live = this.live(id), legacy = await this.control.legacy(id);
      this.live(id, live);
      for (const entry of legacy) if (!this.sessions.has(entry.id)) rows.push({
        id: entry.id, vmId: id, program: 'legacy', display: 0, port: 0, resolution: '1024x768',
        clipboard: { copy: false, paste: false }, startedAt: '', projectId: undefined, networkIsolation: undefined,
        password: '', dataDirectory: entry.home, revoked: true, projectOwner: undefined,
        applicationOwner: { uid: entry.uid, user: entry.user }, cleanupPending: false,
        lastError: '旧窗口缺少原项目、boot、cgroup 和 namespace 票据；请管理员人工核对', status: 'review-required',
      });
    }
    return rows;
  }

  // 仅在规则和运行状态复核通过后返回原监听端口。
  // Return the original port only after policy and liveness checks.
  async port(id: string, sessionId: string) {
    await this.load(id); await this.sync(id); const session = this.sessions.get(z.uuid().parse(sessionId));
    if (!session || session.vmId !== id || session.phase !== 'running') throw new AppError('应用窗口会话不存在或待清理', 404);
    this.enforcePolicy(session);
    if (session.revoked) throw new AppError('剪贴板规则已收紧，请停止并重开此窗口', 409);
    this.machines.requireUnlocked(id); const status = await this.status(session);
    this.enforcePolicy(session);
    if (status.state !== 'running' || session.revoked || this.sessions.get(sessionId) !== session || session.phase !== 'running')
      throw new AppError('应用窗口会话已退出或变化', 409);
    this.livePins.set(session.id, this.live(id)); return session.receipt!.port;
  }

  // 复核请求端口并按原启动来源生成流命令。
  // Recheck the requested port and build the stream command for the original launch.
  async connectionCommand(id: string, sessionId: string, port: number) {
    if (await this.port(id, sessionId) !== port) throw new AppError('应用窗口端口不匹配', 409);
    this.machines.requireUnlocked(id); const session = this.sessions.get(sessionId)!;
    return this.control.streamCommand(session.build, origin(session));
  }
  /**
   * 入口 / Entry: SingleAppWindows.start.
   * 功能：准备并启动绑定项目 UID、目录视图和剪贴板规则的单应用会话。
   * Purpose: Prepares/starts single-app sessions bound to project UID, directory view and clipboard policy.
   * 设计：完整原生票据及监听回执核验后交付连接，原准备失败要停止整个所属域；无法确认时保留旧记录供重试。
   * Design: Complete native/listener proof precedes connection handoff; failure stops the owning scope and unconfirmed cleanup retains records.
   * 输入 / Inputs: id: string; raw: unknown; signal: AbortSignal optional
   * 输出 / Returns: `await pending`.
   * 副作用 / Effects: `AbortSignal.any`; `this.pending.add`; `this.pending.delete`.
   * 失败 / Failure: 无直接 throw；依赖调用仍可能抛出或拒绝，处理方式见本实现 / no direct throw; dependency calls may throw or reject as handled by this implementation.
   * 收尾：退出 try 区域时始终执行 `this.pending.delete(pending);`；这些步骤也适用于异常退出。
   * Finalization: Leaving the try region always executes `this.pending.delete(pending);`; these steps also apply to exceptional exits.
   */
  async start(id: string, raw: unknown, signal?: AbortSignal) {
    const input = singleAppInput.parse(raw), scope = this.workspaces?.projects.current(id), live = this.live(id);
    const abort = AbortSignal.any([this.closeAbort.signal, vmLifetime(id, live).signal, ...(signal ? [signal] : [])]);
    const pending = this.foreground(id, abort, async () => {
      if (!this.workspaces || !this.terminals || !scope) throw new AppError('单应用窗口需要项目工作区服务', 409);
      if (this.closed || this.machines.closing) throw new AppError('应用窗口服务正在关闭', 503);
      this.checkWrite(id, abort, live);
      await this.load(id); await this.sync(id);
      this.checkWrite(id, abort, live);
      const all = [...this.sessions.values()].filter(session => session.vmId === id);
      if (all.filter(session => session.phase !== 'stopped').length >= 4)
        throw new AppError('每个实例最多保留四个未清理的单应用窗口，请先确认原窗口停止', 409);
      if (all.length >= 1024) throw new AppError('单应用历史票据达到上限，请保留记录并显式整理', 409, 'SINGLE_APP_HOST_LIMIT');
      let preparation: Preparation | undefined, retained = false, published = false, session: Session | undefined;
      try {
        preparation = await this.terminals.prepare(id, scope, null, false, abort, undefined, { mode: 'task' });
        if (!preparation.captured) throw new AppError('单应用项目准备未返回捕获配置', 409);
        const captured = preparation.captured;
        if (captured.live !== live || preparation.projectId !== scope) throw new AppError('单应用原项目或 live 已变化', 409, 'SINGLE_APP_LIVE_CHANGED');
        const project: Project = structuredClone(captured.project);
        Object.defineProperty(project, '_workspace', { value: scope, enumerable: false });
        await this.validateCapture(id, live, scope, captured.configVersion, abort);
        const rules = await this.clipboardPolicies(id), rule = rules[input.program];
        this.checkWrite(id, abort, live);
        const clipboard = { copy: input.clipboard.copy && (rule?.copy ?? true), paste: input.clipboard.paste && (rule?.paste ?? true) };
        const identity = await this.scopes.identity(id, project, abort);
        await this.validateCapture(id, live, scope, captured.configVersion, abort);
        const build = await this.control.install(id, abort);
        await this.validateCapture(id, live, scope, captured.configVersion, abort);
        const nativeBuild = await this.identities.install(id, abort);
        await this.validateCapture(id, live, scope, captured.configVersion, abort);
        const expectedNativeBuild = await (this.options.nativeBuild?.() || projectIdentitySources().then(source => source.manifest.build));
        if (nativeBuild !== expectedNativeBuild) throw new AppError('原项目 native 构建在捕获中已变化', 409, 'SINGLE_APP_NATIVE_CHANGED');
        this.checkWrite(id, abort, live);
        const bootId = await this.boot(id, live, abort);
        await this.validateCapture(id, live, scope, captured.configVersion, abort);
        session = singleAppRunRecordSchema.parse({ version: 1, id: randomUUID(), vmId: id, ...input, clipboard,
          startedAt: new Date().toISOString(), projectId: scope, directory: project.directory, networkIsolation: project.networkIsolation || 'host',
          configVersion: captured.configVersion, bootId, build, nativeBuild, phase: 'intent', identity,
          run: null, receipt: null, revoked: false, retirement: null, closure: null });
        this.sessions.set(session.id, session); this.leases.set(session.id, preparation.release); this.livePins.set(session.id, live); retained = true;
        // Guard admission through the atomic intent write. Later receipts must
        // still be saved if cancellation arrives while the guest is responding.
        await withOperationCheck(async () => this.checkWrite(id, abort, live), () => this.save(id));
        published = true;
        const originalSession = session;
        const lifetime = await ProjectSessionLifetime.acquire({ machines: this.machines, vmId: id,
          live, kind: 'single-app', receipt: sessionReceipt(session), signal: abort,
          cleanup: async () => {
            await this.sync(id);
            const saved = this.sessions.get(originalSession.id);
            if (!saved) throw new AppError('单应用原归属登记缺失', 503, 'SINGLE_APP_CLEANUP_FAILED');
            matchOriginal(originalSession, saved);
            if (saved.phase === 'stopped') await this.retireLeaseNative(originalSession);
            else await this.terminateNative(originalSession);
          } });
        return await lifetime.perform(async abort => {
        const session = originalSession;
        this.checkWrite(id, abort, live);
        const run = projectIdentityRunSchema.parse(await this.control.prepareRun(id, session.build,
          { id: session.id, identity, bootId: session.bootId, nativeBuild: session.nativeBuild }, abort));
        singleAppRunRecordSchema.parse({ ...session, run }); origin({ ...session, run });
        session.run = run;
        await this.save(id);
        lifetime.pin(sessionReceipt(session));
        await this.validateCapture(id, live, scope, captured.configVersion, abort);
        session.receipt = this.matchReceipt(session, await this.control.call(id, build, 'prepare', origin(session), undefined, abort));
        session.phase = 'prepared'; await this.save(id); await this.validateCapture(id, live, scope, captured.configVersion, abort);
        session.phase = 'starting'; await this.save(id);
        this.checkWrite(id, abort, live);
        const running = this.matchReceipt(session, await this.control.call(id, build, 'start', origin(session), project.environment || {}, abort));
        if (running.state !== 'running') throw new AppError('单应用图形监听尚未确认', 409, 'SINGLE_APP_START_FAILED');
        session.receipt = running; session.phase = 'running'; await this.save(id);
        await this.validateCapture(id, live, scope, captured.configVersion, abort);
        if (this.closed || this.machines.closing) throw new AppError('应用窗口服务正在关闭', 503);
        this.watch(session.id);
        return this.view(session);
        }, abort);
      } catch (error) {
        if (session && retained && !published) {
          // No native prepare was issued. A failed host intent write never
          // authorizes creating guest resources merely to clean them up.
          this.sessions.delete(session.id); this.leases.delete(session.id); this.livePins.delete(session.id); retained = false;
        } else if (session && retained) {
          try { await this.terminate(session); retained = false; preparation = undefined; }
          catch { throw new AppError('单应用原运行清理未确认；票据和准备租约已保留，请重试停止原会话', 503, 'SINGLE_APP_CLEANUP_FAILED'); }
        }
        throw error;
      } finally { if (!retained && preparation) await preparation.release(); }
    });
    this.pending.add(pending); try { return await pending; } finally { this.pending.delete(pending); }
  }

  // 按原会话协调停止和回执清理。
  // Coordinate termination and receipt cleanup for the original session.
  private async terminate(session: Session) {
    return ProjectSessionLifetime.retireOriginal(this.machines, session.vmId, sessionReceipt(session),
      () => this.terminateNative(session));
  }

  // 先登记停止意图，再核对启动标识并清理，失败时保留重试凭据。
  // Save the stop intent before verifying boot and cleanup and retain evidence on failure.
  private async terminateNative(session: Session) {
    clearTimeout(this.watchers.get(session.id)); this.watchers.delete(session.id);
    this.disconnect(session.id); session.phase = 'stopping'; await this.save(session.vmId);
    try {
      const live = this.live(session.vmId);
      const cleanupBoot = await this.boot(session.vmId, live);
      if (this.livePins.has(session.id) && this.livePins.get(session.id) !== live && cleanupBoot === session.bootId)
        throw new AppError('原单应用 live 已变化且尚未证明客户机重启', 409, 'SINGLE_APP_LIVE_CHANGED');
      if (!session.run) {
        const recovered = appRecoverySchema.parse(await this.control.recover(session.vmId, session.build,
          { id: session.id, identity: session.identity, bootId: session.bootId, nativeBuild: session.nativeBuild }));
        this.live(session.vmId, live);
        if (recovered.absence) {
          if (recovered.absence.currentBootId !== cleanupBoot)
            throw new AppError('原单应用不存在证明的客户机 boot 已变化', 503, 'SINGLE_APP_CLEANUP_UNCONFIRMED');
          singleAppRunRecordSchema.parse({ ...session, absence: recovered.absence, phase: 'stopped' });
          session.absence = recovered.absence; session.phase = 'stopped';
          await this.save(session.vmId); await this.retireLeaseNative(session); return;
        }
        const run = projectIdentityRunSchema.parse({ ...recovered.run!, phase: 'active' });
        singleAppRunRecordSchema.parse({ ...session, run }); origin({ ...session, run });
        session.run = run; await this.save(session.vmId);
      }
      this.live(session.vmId, live);
      const stopped = appStopSchema.parse(await this.control.call(session.vmId, session.build, 'stop', origin(session)));
      this.live(session.vmId, live);
      const original = session.run;
      if (Object.keys(original).some(key => key !== 'phase' && original[key as keyof typeof original] !== stopped.run[key as keyof typeof stopped.run]) ||
          (stopped.retirement ? stopped.retirement.bootId !== cleanupBoot || stopped.retirement.bootId === session.bootId
            : cleanupBoot !== session.bootId || stopped.run.phase !== 'closed') ||
          (stopped.receipt && (this.matchReceipt(session, stopped.receipt).state !== 'stopped' ||
            !same(stopped.receipt.retirement, stopped.retirement))))
        throw new AppError('单应用原运行关闭回执不符', 503, 'SINGLE_APP_CLEANUP_UNCONFIRMED');
      session.receipt = stopped.receipt; session.retirement = stopped.retirement; session.closure = stopped.run;
      session.phase = 'stopped'; delete session.lastError;
      await this.save(session.vmId); await this.retireLeaseNative(session);
    } catch (error) {
      session.phase = 'cleanup-failed'; session.lastError = error instanceof AppError ? error.code || 'SINGLE_APP_CLEANUP_FAILED' : 'SINGLE_APP_CLEANUP_FAILED';
      await this.save(session.vmId); throw error;
    }
  }

  // 串行停止指定窗口，已停止的窗口仍需核销未释放的租约。
  // Serialize window stops and retire leftover leases even for stopped windows.
  async stop(id: string, sessionId: string, signal?: AbortSignal) {
    return this.foreground(id, signal, async () => {
      await this.load(id); await this.sync(id); const session = this.sessions.get(z.uuid().parse(sessionId));
      this.checkWrite(id, signal);
      if (!session || session.vmId !== id) throw new AppError('应用窗口会话不存在', 404);
      if (session.phase === 'stopped') {
        // The validated durable row carries the exact closed run or complete
        // absence/retirement proof. A reloaded owner already closed it. Only
        // retire this owner's RAM lease; never rewrite a stale journal or
        // invoke native stop/prepare again.
        await this.retireLease(session);
        return { stopped: true };
      }
      if (this.machines.state(id) === 'paused') throw new AppError('请先恢复实例，再停止应用窗口', 409);
      await this.terminate(session); return { stopped: true };
    });
  }

  // 停止接收操作，等候在途请求并汇总各实例的清理失败。
  // Stop admission, wait for active requests and collect per-VM cleanup failures.
  async close() {
    this.closed = true; this.closeAbort.abort();
    for (const timer of this.watchers.values()) clearTimeout(timer); this.watchers.clear();
    await Promise.allSettled([...this.pending]);
    // Serialize each VM; parallel stop calls would collide on Machines.locked.
    const ids = [...new Set([...this.sessions.values()].filter(session => session.phase !== 'stopped' || this.leases.has(session.id)).map(session => session.vmId))];
    const results = await Promise.allSettled(ids.map(async id => {
      const failures: unknown[] = [];
      for (const session of [...this.sessions.values()].filter(value => value.vmId === id && (value.phase !== 'stopped' || this.leases.has(value.id))))
        try { await this.stop(id, session.id); } catch (error) { failures.push(error); }
      if (failures.length) throw new AggregateError(failures, '原实例单应用清理未确认');
    }));
    const failed = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
    if (failed.length) throw new AggregateError(failed.map(result => result.reason), '单应用原运行清理未确认；记录和配置门闩继续保留');
    this.machines.off('change', this.onChange); this.machines.off('incident-lockdown', this.onLock); this.removeConfigGuard?.();
    if (!this.options.terminals) await this.terminals?.close(); this.sessionListeners.clear();
  }
}
