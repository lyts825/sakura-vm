/**
 * 模块职责：管理虚拟机目录、运行生命周期与领域端口，协调启动、停止、快照、迁移和资源清理。
 * Module purpose: Owns VM catalogues, lifecycles and domain ports, coordinating startup, shutdown, snapshots, migration and cleanup.
 */
import { VmDeletion } from './domains/vm-deletion.ts';
import { resizeRecoveryMessage, VmResize } from './domains/vm-resize.ts';
import { VmDiskEncryption } from './domains/vm-disk-encryption.ts';
import { snapshotRecoveryMessage, VmSnapshots } from './domains/vm-snapshots.ts';
import { VmStoragePlacement } from './domains/vm-storage-placement.ts';
import { SandboxLifetimes } from './domains/sandbox-lifetimes.ts';
import { VmHaAuthority } from './domains/vm-ha-authority.ts';
import { replicaWriteAuthorized, verifyReplicaDisk } from './ha-replica-disk.ts';
import { networkFor, networkRuntime, type NetworkRuntime } from './network/index.ts';
import { isUtf8 } from 'node:buffer';
import { createHash, createPrivateKey, randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';

import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { type SFTPWrapper } from 'ssh2';
import { z } from 'zod';
import {
  createSchema,
  haPromotionSchema,
  haRetirementSchema,
  haReplicaActivationSchema,
  haWitnessEnrollmentSchema,
  liveMigrationFenceSchema,
  liveMigrationFenceIdentitySchema,
  liveMigrationOriginSchema,
  organizationSchema,
  BOOT_TIMEOUT_MS,
  type HaPromotion,
  type LiveMigrationFence,
  type MigrationFingerprint,
  type VMConfig,
  type VMRecord,
  type VMStatus,
  type VMView,
} from '../../../packages/contracts/src/contracts/vm.ts';
import { AppError } from '../../../packages/contracts/src/errors.ts';
import { liveMigrationPrepareReceiptSchema, liveMigrationTargetStatusSchema, type LiveMigrationTargetStatus } from '../../../packages/contracts/src/contracts/live-migration.ts';
import { captureRecoveryOrigin } from './recovery-origin.ts';
import { captureOperationCheck, withoutOperationContext } from './operation-context.ts';
import { pluginAuthority } from './plugin-authority.ts';
import { migrationDigest, migrationFenceIdentity } from './live-migration-proof.ts';
import {
  audioArguments,
  deviceArguments,
  diskOptions,
  hardwareArguments,
  hardwareSchema,
  qemuCpuModel,
} from '../../../packages/contracts/src/hardware.ts';
import { checkedId, guestPath } from '../../../packages/contracts/src/paths.ts';
import { sandboxExpired, sandboxPolicySchema, type SandboxPolicy } from '../../../packages/contracts/src/sandbox.ts';
import { bootGuardStatus, recordBootAttempt, resetBootGuard } from './boot-guard.ts';
import {
  diskEncryptionSchema,
  encryptedDriveOption,
  openDiskSecret,
  qemuSecretObject,
  withDiskSecret,
} from './disk-encryption.ts';
import { Files, MAX_TEXT_BYTES } from './files.ts';
import { ensureUefiFirmware, requireUefiSupport } from './firmware.ts';
import { cpuSetSize } from './guest-hardware.ts';
import { distroInfo } from './images.ts';
import { liveMigrationProjectsSchema, type LiveMigrationProjects } from './live-migration-projects.ts';
import { readStore, regularDirectory, within, writeStore } from './local-store.ts';
import { atomicMetadataWrite } from './metadata-io.ts';
import { serializedMetadata } from './metadata-queue.ts';
import { DATA, IMAGE, VM_ROOT, vmDir } from './paths.ts';
import { resourceConfig } from '../../../packages/contracts/src/vm-config.ts';
import { GuestAgent, freePort, qmp, qmpSnapshotJob } from './qmp.ts';
import { resourcePolicy, validateAdmission } from './resource-policies.ts';
import type { Engine } from './runtime.ts';
import { Secrets } from './secrets.ts';
import { bootSetup, cloudNetwork, cloudUserData, createSshKey, metaData, seedIso, userData } from './seed.ts';
import { StoragePools } from './storage-pools.ts';
import { writeIdentityFile } from './vm-storage.ts';
import { storageRuntime, withStorageLease, type StorageLease } from './storage-runtime.ts';
import { MachineTransport } from './vm-transport.ts';

export { BOOT_TIMEOUT_MS, type MigrationFingerprint } from '../../../packages/contracts/src/contracts/vm.ts';

import type { Live } from './vm-state.ts';
import { VmLifetime, vmLifetime, vmBootProviders } from './vm-lifetime.ts';
import { ExecutionScope } from './execution-scope.ts';
import { ManagedHooks } from './managed-hooks.ts';
import { withResourceContext } from './host-runtime/index.ts';

const { connectLocal: createConnection } = networkFor('core:machines');
const BOOT_MARKER_PROBE_INTERVAL_MS = 5_000;
export type BootAttachment = { args: string[]; close: () => Promise<void>; machine?: string };

export class Machines extends EventEmitter {
  storagePools: StoragePools = new StoragePools(this);

  // 查询可选可信启动服务提供的状态指纹函数。
  // Look up the optional trusted boot state fingerprint provider.
  private get trustedBootStateFingerprint() { return vmBootProviders(this).find(([name]) => name === 'trusted-boot')?.[1].stateFingerprint; }

  // 查询随磁盘快照保存可信启动状态的入口。
  // Find the provider that captures trusted boot state with a disk snapshot.
  private get trustedBootSnapshot() { return vmBootProviders(this).find(([name]) => name === 'trusted-boot')?.[1].snapshot; }
  private fileInterceptors = new ManagedHooks<[string, string, SFTPWrapper, AbortSignal | undefined]>();

  // 登记替换客户机文件前的检查，返回注销函数。
  // Register a pre-replacement file check and return its disposer.
  beforeFileReplace(callback: (id: string, path: string, ftp: SFTPWrapper, signal?: AbortSignal) => Promise<void>) {
    return this.fileInterceptors.register(callback);
  }

  // 把原路径、SFTP 连接和取消信号交给文件检查器。
  // Pass the original path, SFTP session and abort signal to file guards.
  fileReplacing(id: string, path: string, ftp: SFTPWrapper, signal?: AbortSignal) {
    return this.fileInterceptors.dispatch(id, path, ftp, signal);
  }
  records = new Map<string, VMRecord>();
  live = new Map<string, Live>();
  logs = new Map<string, string>();
  private locks = new Set<string>();
  private operations = new Set<Promise<void>>();
  private closeTask?: Promise<void>;
  closing = false;
  maintenance = false;
  private incidentLocks = new Set<string>();
  private incidentWrites = Promise.resolve();
  private rescueControllers = new Set<AbortController>();
  private hostPortReservations = new Map<string, Set<number>>();
  private haStartGuards = new ManagedHooks<[string]>();
  private migrationRuns = new Map<string, { identity: string; processId: string; live?: Live; stoppedAt?: string }>();
  private migrationCompletions = new Map<string, string>();

  // 登记故障接管启动前的检查，返回注销函数。
  // Register an HA launch guard and return its disposer.
  beforeHaStart(guard: (id: string) => Promise<void>) { return this.haStartGuards.register(guard); }

  // 校验并替换该所有者的主机端口预留，旧释放函数不能撤销新预留。
  // Validate and replace an owner’s host port reservation without letting stale disposers release it.
  reserveHostPorts(owner: string, ports: Iterable<number>) {
    const next = new Set(ports);
    for (const port of next) {
      if (!Number.isInteger(port) || port < 1024 || port > 65535)
        throw new AppError('保留的主机端口无效');
      if ([...this.records.values()].some((vm) => vm.forwards.some((forward) => forward.host === port)))
        throw new AppError(`端口 ${port} 已被实例转发使用`, 409);
      for (const [key, values] of this.hostPortReservations)
        if (key !== owner && values.has(port)) throw new AppError(`端口 ${port} 已被其他服务保留`, 409);
    }
    if (next.size) this.hostPortReservations.set(owner, next);
    else this.hostPortReservations.delete(owner);
    // Replacing or removing this entry retires the old reservation. Its receipt
    // must never release a later reservation which happens to reuse the owner.
    return () => {
      if (this.hostPortReservations.get(owner) === next) this.hostPortReservations.delete(owner);
    };
  }

  // 拒绝占用已预留主机端口的转发规则。
  // Reject forwards that use reserved host ports.
  private requireUnreservedPorts(forwards: VMConfig['forwards']) {
    for (const forward of forwards)
      for (const values of this.hostPortReservations.values())
        if (values.has(forward.host))
          throw new AppError(`端口 ${forward.host} 已被宿主服务保留`, 409);
  }

  // 查询实例是否处于应急锁定。
  // Check whether the VM is under incident lockdown.
  incidentLocked(id: string) {
    return this.incidentLocks.has(id);
  }

  // 拒绝操作被锁定实例或其救援机。
  // Block operations on a locked VM and its rescue guest.
  requireUnlocked(id: string) {
    if (
      this.incidentLocked(id) ||
      (this.records.get(id)?.rescueOf && this.incidentLocked(this.records.get(id)!.rescueOf!))
    )
      throw new AppError('实例处于应急锁定；请先显式解除锁定', 423, 'INCIDENT_LOCKED');
  }

  // 串行持久化锁定状态，锁定生效后断开连接并停止实例。
  // Serialize lockdown changes and disconnect and stop the VM after locking.
  async setIncidentLockdown(id: string, locked: boolean) {
    this.get(id);
    const write = this.incidentWrites
      .catch(() => {})
      .then(async () => {
        const previous = this.incidentLocked(id);
        if (locked) this.incidentLocks.add(id);
        else this.incidentLocks.delete(id);
        try {
          await writeStore(join(DATA, 'incident-lockdown.json'), [...this.incidentLocks]);
        } catch (error) {
          if (previous) this.incidentLocks.add(id);
          else this.incidentLocks.delete(id);
          throw error;
        }
        if (locked) {
          this.emit('incident-lockdown', id);
          for (const client of this.live.get(id)?.clients || []) client.destroy();
          await this.stopInternal(id, false);
        }
        this.emit('change');
      });
    this.incidentWrites = write;
    await write;
    return { locked: this.incidentLocked(id), stopped: !this.live.has(id) };
  }

  // 确认没有运行和在途操作后阻止新操作，返回解除维护的函数。
  // Require an idle service and return a release function for the maintenance gate.
  enterMaintenance() {
    if (this.closing || this.maintenance || this.operations.size || this.live.size)
      throw new AppError('请停止全部实例并等待正在执行的操作完成', 409);
    this.maintenance = true;
    let released = false;
    return () => { if (!released) { released = true; this.maintenance = false; } };
  }

  // 绑定运行引擎及实例网络接入服务。
  // Bind the runtime engine and VM network attachment service.
  constructor(public engine: Engine, readonly network: Pick<NetworkRuntime, 'attachVm'> = networkRuntime) {
    super();
  }

  // Change notifications observe an already published state. A broken observer must
  // neither fail the writer nor prevent the other observers from receiving it.
  // 已提交变更的监听器独立执行，其他事件沿用标准通知语义。
  // Isolate observers of committed changes and use normal dispatch for other events.
  override emit(event: string | symbol, ...args: any[]): boolean {
    if (event !== 'change') return super.emit(event, ...args);
    const listeners = this.rawListeners(event);
    const report = (error: unknown) => console.warn('实例变更通知失败', (error as Error)?.message);
    for (const listener of listeners) {
      try {
        const result = Reflect.apply(listener, this, args);
        if (result instanceof Promise) void result.catch(report);
      } catch (error) { report(error); }
    }
    return listeners.length > 0;
  }

  // 载入实例和存储池，依据已落盘清单恢复未完成的删除、扩容与启动记录。
  // Load VMs and pools and reconcile outstanding deletions, growth and boot records against persisted state.
  async init() {
    await mkdir(VM_ROOT, { recursive: true });
    await this.storagePools.init();
    const locks = await readStore<string[]>(join(DATA, 'incident-lockdown.json'), () => []);
    if (!Array.isArray(locks) || locks.some((id) => typeof id !== 'string'))
      throw new Error('应急锁定状态损坏');
    this.incidentLocks = new Set(locks);
    const records = await readStore<VMRecord[] | undefined>(join(DATA, 'machines.json'), () => undefined);
    if (records !== undefined) {
      if (!Array.isArray(records)) throw new AppError('实例清单格式无效', 503);
      for (const r of records) {
        vmDir(r.id);
        createSchema.parse({
          name: r.name,
          memoryMiB: r.memoryMiB,
          cpus: r.cpus,
          diskGiB: r.diskGiB,
          storagePoolId: r.storagePoolId,
          accelerator: r.accelerator,
          forwards: r.forwards,
          distro: r.distro,
          architecture: r.architecture,
          firmware: r.firmware,
          template: r.template,
          hardware: r.hardware,
        });
        if (r.managedNetwork !== undefined) r.managedNetwork = z.enum(['isolated', 'nat']).parse(r.managedNetwork);
        if (r.sandbox !== undefined) {
          r.sandbox = sandboxPolicySchema.parse(r.sandbox);
          if (r.forwards.length) throw new Error('沙箱不允许额外端口转发');
        }
        if (r.diskEncryption !== undefined)
          r.diskEncryption = diskEncryptionSchema.parse(r.diskEncryption);
        if (r.haPromotion !== undefined)
          r.haPromotion = haPromotionSchema.parse(r.haPromotion);
        if (r.haRetirement !== undefined)
          r.haRetirement = haRetirementSchema.parse(r.haRetirement);
        if (r.haReplicaActivation !== undefined) {
          r.haReplicaActivation = haReplicaActivationSchema.parse(r.haReplicaActivation);
          replicaWriteAuthorized(r);
        }
        if (r.haWitnessEnrollment !== undefined)
          r.haWitnessEnrollment = haWitnessEnrollmentSchema.parse(r.haWitnessEnrollment);
        if (r.liveMigrationFence !== undefined) {
          r.liveMigrationFence = liveMigrationFenceSchema.parse(r.liveMigrationFence);
          if (r.liveMigrationFence.completion && r.liveMigrationFence.completion.sourceVmId !== r.id)
            throw new Error('在线迁移完成证明不属于此来源实例');
        }
        if (r.liveMigrationOrigin !== undefined) {
          r.liveMigrationOrigin = liveMigrationOriginSchema.parse(r.liveMigrationOrigin);
          if (r.liveMigrationOrigin.prepareReceipt && r.liveMigrationOrigin.prepareReceipt.targetVmId !== r.id)
            throw new Error('在线迁移准备回执不属于此目标实例');
        }
        if (r.rescueOf !== undefined) {
          checkedId(r.rescueOf);
          if (
            !r.sandbox ||
            r.sandbox.network !== 'isolated' ||
            r.sandbox.storage !== 'discard-on-stop' ||
            r.sandbox.onExpire !== 'delete'
          )
            throw new Error('救援实例策略损坏');
          // A host restart never resumes a disk attachment or an old rescue command.
          r.sandbox.expiresAt = new Date(0).toISOString();
        }
        this.storagePools.bind(r.id, r.storagePoolId);
        this.records.set(r.id, r);
        this.committedRecords.set(r.id, structuredClone(r));
        if (r.liveMigrationFence?.completion)
          this.migrationCompletions.set(r.id, migrationDigest(r.liveMigrationFence));
      }
      await this.deletions.recover();
    }
    for (const vm of this.records.values()) {
      await this.disks.recover(vm);
      // An inconclusive resize blocks this disk only. The next locked action retries it.
      try { await this.resizes.recover(vm); }
      catch { continue; }
      try {
        await this.snapshots.recover(vm);
        await this.snapshots.recoverLegacy(vm);
      } catch {
        // Keep the original journal. Starting this VM retries recovery under its lock.
        vm.lastError = snapshotRecoveryMessage;
        console.warn('快照恢复待处理', vm.id);
      }
    }
    if ([...this.records.values()].some((vm) => vm.sandbox)) {
      await this.expireSandboxes();
      this.watchSandboxes();
    }
  }
  private readonly snapshots: VmSnapshots = new VmSnapshots({
    get: (id) => this.get(id),
    locked: (id, action) => this.locked(id, action),
    requireStopped: (id) => this.requireStopped(id),
    withDiskSecret: (vm, action) => this.withDiskSecret(vm, action),
    engine: () => this.engine,
    trustedBoot: () => this.trustedBootSnapshot,
    // Publish only the instance owned by this domain operation.
    save: (vm) => this.save(vm.id, vm),
    view: (id) => this.view(id),
    changed: () => { this.emit('change'); },
  });
  private readonly storagePlacement: VmStoragePlacement = new VmStoragePlacement({
    get: (id) => this.get(id),
    locked: (id, action) => this.locked(id, action),
    requireStopped: (id) => this.requireStopped(id),
    requireMutableConfig: (vm) => this.requireMutableConfig(vm),
    pools: () => this.storagePools,
    // Publish only the instance owned by this domain operation.
    save: (vm, signal) => {
      const candidate = structuredClone(vm);
      return this.publishRecords(next => { next.set(candidate.id, candidate); },
        { signal, check: () => signal?.throwIfAborted() });
    },
    rollback: (work) => withoutOperationContext(work),
    view: (id) => this.view(id),
    changed: () => { this.emit('change'); },
  });
  private readonly disks: VmDiskEncryption = new VmDiskEncryption({
    engine: () => this.engine,
    get: id => this.get(id),
    running: id => this.live.has(id),
    requireStopped: id => this.requireStopped(id),
    locked: (id, work) => this.locked(id, work),
    // Recheck the admitted operation immediately before replacing the disk.
    check: () => captureOperationCheck()(),
    // Publish only the instance owned by this domain operation.
    save: (vm) => this.save(vm.id, vm),
    changed: () => { this.emit('change'); },
    openSecret: (id, name) => openDiskSecret(this, id, name),
    secretNames: id => new Secrets(this).list(id),
  });

  // 读取实例的虚拟磁盘元数据。
  // Read virtual disk metadata for this VM.
  private diskInfo(id: string) { return this.disks.info(id); }

  // 在限定回调内提供加密磁盘所需的密钥文件。
  // Provide a disk key file for the duration of the callback.
  async withDiskSecret<T>(vm: VMRecord, action: (file: string) => Promise<T>): Promise<T> {
    return withDiskSecret(this, vm, action);
  }

  // 查询磁盘加密状态。
  // Query disk encryption status.
  async diskEncryptionStatus(id: string) { return this.disks.status(id); }

  // 按实例和密钥配置提交离线加密操作。
  // Request offline disk encryption for the selected VM and secret.
  async encryptDisk(id: string, secretName: string, signal?: AbortSignal) {
    return this.disks.encrypt(id, secretName, signal);
  }
  private readonly sandboxes = new SandboxLifetimes({
    records: () => this.records.values(),
    get: id => this.get(id),
    live: id => this.live.get(id),
    closing: () => this.closing,
    maintenance: () => this.maintenance,
    busy: id => this.locks.has(id),
    remove: (id, allowIncident) => this.deletions.remove(id, allowIncident),
    log: (id, data) => this.log(id, data),
  });

  // 启动沙箱到期检查。
  // Start monitoring sandbox expiry.
  private watchSandboxes() { this.sandboxes.watch(); }

  // 按指定时刻清理到期沙箱。
  // Process sandbox expiry at the supplied time.
  expireSandboxes(now = Date.now()): Promise<void> { return this.sandboxes.expire(now); }

  // 按沙箱生命周期规则终止指定实例。
  // Terminate the VM under sandbox lifetime rules.
  async terminateSandbox(id: string) { return this.sandboxes.terminate(id); }

  // 拒绝使用已过期的沙箱。
  // Reject an expired sandbox.
  private requireSandboxLifetime(vm: VMRecord) { this.sandboxes.requireLifetime(vm); }

  // 在写配置前核对沙箱是否允许修改。
  // Check whether the sandbox allows configuration changes.
  private requireMutableConfig(vm: VMRecord) { this.sandboxes.requireMutable(vm); }
  private committedRecords = new Map<string, VMRecord>();
  private saveQueue = Promise.resolve();

  // 在保存队列内合并最近成功的清单，原子替换成功后才发布内存状态。
  // Merge against the last committed catalogue in the queue and publish memory only after atomic replacement.
  private publishRecords(update: (next: Map<string, VMRecord>) => void,
    options: { check?: () => void; signal?: AbortSignal; published?: () => void } = {}) {
    const operation = this.saveQueue.catch(() => {}).then(async () => {
      const next = new Map(this.committedRecords);
      options.check?.();
      update(next);
      const file = join(DATA, 'machines.json'), contents = JSON.stringify([...next.values()], null, 2);
      await serializedMetadata(file, true, mark => atomicMetadataWrite(file, contents, options.check, mark, options.signal));
      this.committedRecords = next;
      options.published?.();
    });
    this.saveQueue = operation;
    return operation;
  }

  // Capture this VM at admission. Merge it with the last successful publication
  // inside the queue so an unrelated writer cannot commit a pending mutation.
  // 入队时复制当前实例，合并等待期间已经确认的启动状态。
  // Capture this VM on admission and merge any boot state confirmed while queued.
  private async save(id?: string, candidate?: VMRecord) {
    const record = candidate ?? (id === undefined ? undefined : this.records.get(id));
    const updates = structuredClone(id === undefined ? [...this.records.values()] : record ? [record] : []);
    const admitted = this.committedRecords;
    await this.publishRecords(next => {
      if (id === undefined) next.clear();
      if (id !== undefined && !updates.length) next.delete(id);
      for (const value of updates) {
        const current = this.committedRecords.get(value.id);
        // A boot watcher can commit while this operation is waiting to save its own fields.
        if (current && current !== admitted.get(value.id)) {
          if (current.bootstrapped) value.bootstrapped = true;
          const ready = current.liveMigrationOrigin, captured = value.liveMigrationOrigin;
          if (ready?.status === 'ready' && captured?.status === 'received' &&
              ready.transferId === captured.transferId && ready.sourceHostId === captured.sourceHostId &&
              ready.sourceVmId === captured.sourceVmId && ready.sessionId === captured.sessionId)
            value.liveMigrationOrigin = ready;
        }
        next.set(value.id, value);
      }
    });
  }

  // 查看该操作键是否已被占用。
  // Check whether an operation key is held.
  isBusy(id: string) {
    return this.locks.has(id);
  }

  // 串行保护操作键，必要时先恢复扩容记录，退出时始终释放锁和等待项。
  // Guard the key, reconcile pending growth first and release both lock and completion waiter on exit.
  async locked<T>(id: string, action: () => Promise<T>, allowIncident = false, allowFailedExecutions = false): Promise<T> {
    if (this.closing) throw new AppError('服务正在关闭', 503);
    if (!allowIncident) for (const part of id.split(':')) this.requireUnlocked(part);
    if (this.maintenance) throw new AppError('数据目录迁移维护中，请等待完成并重启服务', 409);
    if (this.locks.has(id)) throw new AppError('该实例的另一项操作正在进行', 409);
    this.locks.add(id);
    let complete!: () => void;
    const operation = new Promise<void>((resolve) => {
      complete = resolve;
    });
    this.operations.add(operation);
    try {
      const live = this.live.get(id);
      if (this.resizes.needsRecovery(id)) {
        if (live) throw new AppError(resizeRecoveryMessage, 409, 'DISK_RESIZE_RECOVERY_PENDING');
        await this.resizes.recover(this.get(id));
        if (!allowIncident) this.requireUnlocked(id);
      }
      return await (live ? vmLifetime(id, live).exclusive(action, allowFailedExecutions) : action());
    } finally {
      this.locks.delete(id);
      this.operations.delete(operation);
      complete();
    }
  }
  /** Lock order: close VM execution admission -> await native cleanup -> VM lock -> domain/I/O locks.
   * Never hold the VM lock while waiting for an execution that needs control cleanup in this guest. */
  // 需要切换运行状态时先进入生命周期屏障，避免等待自身。
  // Enter the lifecycle barrier for a state transition while avoiding self-wait.
  private transition<T>(id: string, action: () => Promise<T>, allowIncident = false, force = false) {
    const live = this.live.get(id);
    if (!live) return this.locked(id, action, allowIncident, force);
    if (ExecutionScope.current()?.identity.vmId === id)
      throw new AppError('项目执行不能等待自身退出后切换实例状态', 409, 'VM_EXECUTION_REENTRANT');
    return vmLifetime(id, live).barrier(() => this.locked(id, action, allowIncident, force), true, force);
  }

  // 查找实例登记，缺失时返回未找到错误。
  // Look up a registered VM or raise a not-found error.
  get(id: string) {
    const vm = this.records.get(id);
    if (!vm) throw new AppError('发行版不存在', 404);
    return vm;
  }

  // 优先返回当前运行状态，并区分停机与待恢复错误。
  // Prefer live status and distinguish stopped VMs from unresolved errors.
  state(id: string): VMStatus {
    return this.live.get(id)?.status || (this.get(id).lastError || this.resizes.needsRecovery(id) ? 'error' : 'stopped');
  }

  // 状态、磁盘占用和快照的变化不影响配置草稿。
  // 用实例身份、资源和硬件生成配置修订号，忽略瞬时运行状态。
  // Derive the revision from VM identity, resources and hardware independently of transient status.
  configRevision(vm: VMRecord) {
    return createHash('sha256')
      .update(JSON.stringify([vm.id, vm.createdAt, resourceConfig(vm), vm.hardware]))
      .digest('hex');
  }

  // 把实例登记、当前运行状态和磁盘占用组合为公开视图。
  // Combine persisted settings, live state and disk usage in the public view.
  async view(id: string): Promise<VMView> {
    const vm = this.get(id);
    const disk = await stat(join(vmDir(id), 'disk.qcow2')).catch(() => null);
    return {
      ...vm,
      configRevision: this.configRevision(vm),
      lastError: this.live.get(id)?.error || (this.resizes.needsRecovery(id) ? resizeRecoveryMessage : vm.lastError),
      status: this.state(id),
      poweredOn: this.live.has(id),
      startedAt: this.live.get(id)?.startedAt,
      activeAccelerator: this.live.get(id)?.accelerator,
      memoryTargetMiB: this.live.get(id)?.memoryTargetMiB,
      diskBytes: disk?.size || 0,
    };
  }

  // 生成用于检查的启动参数摘要。
  // Build a preview of launch arguments.
  commandline(id: string) {
    const vm = this.get(id);
    return {
      name: `sakura-${vm.name}`,
      machine: vm.architecture === 'aarch64' ? 'virt' : 'q35',
      architecture: vm.architecture || 'x86_64',
      memoryMiB: vm.memoryMiB,
      cpus: vm.cpus,
      hardware: vm.hardware,
      resourceArguments: hardwareArguments(vm),
      deviceArguments: deviceArguments(vm),
      audioArguments: audioArguments(vm),
      display: vm.hardware?.devices?.graphics === 'virgl' ? 'egl-headless' : 'none',
      diskOptions: diskOptions(vm) + (vm.sandbox?.storage === 'discard-on-stop' ? ',snapshot=on' : ''),
      diskEncryption: vm.diskEncryption ? { format: 'luks', secretName: vm.diskEncryption.secretName } : undefined,
      diskPersistence: vm.sandbox?.storage || 'persistent',
      accelerator: vm.accelerator,
      disk: join(vmDir(id), 'disk.qcow2'),
      forwards: vm.forwards,
    };
  }

  // 返回已登记实例的当前视图。
  // Return current views of registered VMs.
  async list() {
    return Promise.all([...this.records.keys()].map((id) => this.view(id)));
  }

  // 记录实例运行输出并通知订阅者。
  // Record VM output and notify subscribers.
  log(id: string, data: Buffer | string) {
    const text = data.toString();
    const previous = this.logs.get(id) || '';
    this.logs.set(id, (previous + text).slice(-128 * 1024));
    this.emit(`log:${id}`, text);
    const live = this.live.get(id);
    if (live?.status === 'starting' && live.bootstrapKnown === false && !live.serialReady) {
      live.serialTail = ((live.serialTail || '') + text).slice(-128);
      if (live.serialTail.includes('SAKURA_READY')) live.serialReady = true;
    }
    const recent = previous.slice(-128) + text;
    if (live?.status === 'starting' && recent.includes('Kernel panic - not syncing:')) {
      live.error = 'Linux 内核启动失败（Kernel panic）；请查看启动日志，然后停止并重试。';
      live.status = 'error';
      live.bootAbort.abort();
      this.emit('change');
    }
  }

  // 在创建锁和存储池锁内创建实例。
  // Create a VM under both creation and pool locks.
  async create(input: unknown, sandbox?: SandboxPolicy) {
    return this.createInternal(input, sandbox);
  }

  // 为在线迁移建立与来源匹配的目标实例。
  // Create a live migration target matching the source.
  async createIncomingTarget(input: unknown, identity: { key: string; seed: Buffer },
    source: { sourceHostId: string; sourceVmId: string; transferId: string; completionProtocol?: 1 },
    projects?: LiveMigrationProjects, organization?: VMRecord['organization']) {
    if (typeof identity.key !== 'string' || identity.key.length < 100 ||
        identity.key.length > 16_000 || !Buffer.isBuffer(identity.seed) ||
        identity.seed.length < 40 * 1024 || identity.seed.length > 1024 * 1024 ||
        identity.seed.toString('ascii', 32769, 32774) !== 'CD001')
      throw new AppError('在线迁移客户机身份数据无效');
    try { createPrivateKey(identity.key); }
    catch { throw new AppError('在线迁移控制密钥无效'); }
    const sourceIds = z.object({ sourceHostId: z.uuid(), sourceVmId: z.uuid(),
      transferId: z.uuid(), completionProtocol: z.literal(1).optional() }).strict().parse(source);
    const config = createSchema.parse(input);
    if (config.firmware === 'uefi' || config.architecture === 'aarch64' ||
        config.hardware?.devices?.graphics === 'virgl')
      throw new AppError('此硬件配置尚不能安全在线迁移', 409);
    const prepareDigest = migrationDigest({ config, source: sourceIds,
      key: identity.key, seed: identity.seed.toString('base64'), projects: projects || null,
      organization: organization || null });
    const existing = [...this.records.values()].find((vm) =>
      vm.liveMigrationOrigin?.sourceHostId === sourceIds.sourceHostId &&
      vm.liveMigrationOrigin.transferId === sourceIds.transferId);
    if (existing) {
      if (existing.liveMigrationOrigin?.prepareDigest !== prepareDigest)
        throw new AppError('此在线迁移任务已创建目标实例，但原准备请求身份不匹配', 409);
      return existing;
    }
    const now = new Date().toISOString();
    return this.createInternal(config, undefined, undefined, { ...identity,
      origin: { ...sourceIds, status: 'prepared', createdAt: now, updatedAt: now, prepareDigest,
        projectsDigest: migrationDigest(projects ? liveMigrationProjectsSchema.parse(projects) : null) },
      ...(projects ? { projects: liveMigrationProjectsSchema.parse(projects) } : {}),
      ...(organization ? { organization: organizationSchema.parse(organization) } : {}),
    });
  }

  // 绑定已选存储池，在核对边界后建立实例目录。
  // Bind the selected pool and check its boundary before creating the VM directory.
  private async prepareVmDirectory(vm: VMRecord) {
    const root = await this.storagePools.ensure(vm.storagePoolId);
    this.storagePools.bind(vm.id, vm.storagePoolId);
    const dir = vmDir(vm.id);
    if (!within(root, dir)) throw new AppError('实例目录超出存储池', 409);
    try { await mkdir(dir); }
    catch (error) {
      this.storagePools.unbind(vm.id);
      throw error;
    }
    return dir;
  }

  // 检查存储池归属后清理未完成操作的实例目录。
  // Check pool ownership before cleaning a VM directory left by an incomplete operation.
  private async removeVmDirectory(vm: VMRecord) {
    const root = await this.storagePools.ensure(vm.storagePoolId);
    const dir = this.storagePools.directory(vm.id, vm.storagePoolId);
    if (!within(root, dir) || dir === root)
      throw new AppError('实例目录超出存储池', 409);
    await regularDirectory(dir);
    await rm(dir, { recursive: true, force: true });
  }
  /**
   * 入口 / Entry: Machines.createInternal.
   * 功能：在受控存储池中创建实例目录、身份、种子与磁盘，并持久登记新实例。
   * Purpose: Creates VM directories/identity/seed/disk within a controlled pool and durably registers the VM.
   * 设计：端口、架构、固件和沙箱期限先验证；固定镜像偏移补丁先核验原字节，失败移除未完成目标但不动来源镜像。
   * Design: Ports/architecture/firmware/expiry are checked first; fixed-offset patches verify bytes and rollback removes only incomplete targets.
   * 输入 / Inputs: input: unknown; sandbox: SandboxPolicy optional; rescueOf: string optional; incoming: { key: string; seed: Buffer; origin: NonNullable<VMRecord['liveMigrationOrigin']>; pr… optional
   * 输出 / Returns: `this.locked('storage-pools', () => this.locked('create', async () => { const config = createSchema.parse(input); this.require…`.
   * 副作用 / Effects: 此函数体没有直接状态赋值；所委派调用的 I/O 见其提供者契约 / no direct state assignment in this body; delegated I/O follows the provider contract.
   * 失败 / Failure: 无直接 throw；依赖调用仍可能抛出或拒绝，处理方式见本实现 / no direct throw; dependency calls may throw or reject as handled by this implementation.
   */
  private async createInternal(input: unknown, sandbox?: SandboxPolicy, rescueOf?: string,
    incoming?: { key: string; seed: Buffer; origin: NonNullable<VMRecord['liveMigrationOrigin']>;
      projects?: LiveMigrationProjects; organization?: VMRecord['organization'] }) {
    return this.locked('storage-pools', () => this.locked('create',
    async () => {
      const config = createSchema.parse(input);
      this.requireUnreservedPorts(config.forwards);
      if (config.architecture === 'aarch64' && !this.engine.aarch64Available)
        throw new AppError('缺少 ARM64 QEMU，请运行 npm run setup', 503);
      if (config.firmware === 'uefi') await requireUefiSupport(config.architecture);
      if (sandbox !== undefined) {
        sandbox = sandboxPolicySchema.parse(sandbox);
        if (sandboxExpired(sandbox)) throw new AppError('沙箱期限必须晚于当前时间');
        if (config.forwards.length || (config.template && config.template !== 'none'))
          throw new AppError('沙箱不允许额外端口转发或自动安装模板');
      }
      if ([...this.records.values()].some((v) => v.name === config.name))
        throw new AppError('该名称已存在', 409);
      if (incoming && [...this.records.values()].some((vm) =>
        vm.liveMigrationOrigin?.sourceHostId === incoming.origin.sourceHostId &&
        vm.liveMigrationOrigin.transferId === incoming.origin.transferId))
        throw new AppError('此在线迁移任务已创建目标实例', 409);
      const image = distroInfo(config.distro, config.architecture);
      if (!existsSync(image.file)) throw new AppError('镜像尚未准备好，请先下载对应发行版镜像', 503);
      if (config.memoryMiB < image.minimumMemory || config.diskGiB < image.minimumDisk)
        throw new AppError(
          `${image.name} 至少需要 ${image.minimumMemory} MiB 内存、${image.minimumDisk} GiB 磁盘`,
        );
      if (this.records.size >= 32) throw new AppError('最多保留 32 个发行版');
      const vm: VMRecord = {
        ...config,
        id: randomUUID(),
        createdAt: new Date().toISOString(),
        snapshots: [],
        bootstrapped: !!incoming,
        ...(incoming ? { liveMigrationOrigin: incoming.origin } : {}),
        ...(incoming?.organization ? { organization: incoming.organization } : {}),
        ...(sandbox ? { sandbox } : {}),
        ...(rescueOf ? { rescueOf } : {}),
      };
      const dir = await this.prepareVmDirectory(vm);
      try {
        const key = incoming ? null : createSshKey();
        await writeFile(join(dir, 'id_rsa'), incoming?.key || key!.privateText, { mode: 0o600 });
        await writeFile(
          join(dir, 'seed.iso'),
          incoming?.seed || seedIso({
            'meta-data': metaData(vm.id, vm.name, key!.publicText),
            'user-data':
              vm.distro && vm.distro !== 'alpine'
                ? cloudUserData(vm.name, key!.publicText,
                  vm.architecture === 'aarch64' ? '/dev/ttyAMA0' : '/dev/ttyS0')
                : userData(vm.name, key!.publicText),
            ...(vm.distro && vm.distro !== 'alpine' ? { 'network-config': cloudNetwork } : {}),
          }),
        );
        if (incoming?.projects) {
          await writeFile(join(dir, 'projects.json'),
            JSON.stringify({ active: incoming.projects.active,
              projects: incoming.projects.projects }, null, 2));
          for (const [projectId, project] of Object.entries(incoming.projects.configs))
            await writeFile(join(dir, projectId === 'default'
              ? 'project.json' : `project-${projectId}.json`),
            JSON.stringify(project, null, 2));
        }
        await this.engine.run('sakura-img', [
          'create',
          '-f',
          'qcow2',
          '-F',
          'qcow2',
          '-b',
          image.file,
          join(dir, 'disk.qcow2'),
          `${vm.diskGiB}G`,
        ]);
        // The stock Alpine image keeps a ten-second boot menu and makes
        // chronyd wait for its first fork. Patch those fixed, vendor-owned
        // defaults in the new overlay before the first boot. The guest still
        // runs Tiny Cloud normally, so this only removes idle host-side time;
        // custom images and engines without qemu-io retain the old path.
        if (
          this.engine.qemuIoAvailable &&
          (!vm.distro || vm.distro === 'alpine') &&
          image.file === IMAGE &&
          process.env.SAKURA_SKIP_ALPINE_BOOT_PATCH !== '1'
        ) {
          const patches = [
            [102481713, Buffer.from('timeout=10'), Buffer.from('timeout=01')],
            [102484169, Buffer.from('TIMEOUT 100'), Buffer.from('TIMEOUT 010')],
            [12077294, Buffer.from('FAST_STARTUP=no\n'), Buffer.from('FAST_STARTUP=yes\n')],
          ] as const;
          const verifyArgs = ['-f', 'qcow2'];
          for (const [offset, expected] of patches)
            expected.forEach((byte, index) => verifyArgs.push('-c', `read -P ${byte} ${offset + index} 1`));
          let stockImage = true;
          try {
            await this.engine.run('sakura-io', [...verifyArgs, image.file]);
          } catch {
            stockImage = false;
          }
          // A user may have replaced the pinned image or already applied a
          // local customization. Never write fixed offsets into that disk.
          if (stockImage) {
            const qemuIoArgs = ['-f', 'qcow2'];
            for (const [offset, _expected, contents] of patches)
              contents.forEach((byte, index) =>
                qemuIoArgs.push('-c', `write -P ${byte} ${offset + index} 1`),
              );
            qemuIoArgs.push(join(dir, 'disk.qcow2'));
            await this.engine.run('sakura-io', qemuIoArgs);
          }
        }
        this.requireUnreservedPorts(vm.forwards);
        this.records.set(vm.id, vm);
        await this.save(vm.id);
        if (vm.sandbox) this.watchSandboxes();
        return this.view(vm.id);
      } catch (e) {
        this.records.delete(vm.id);
        await this.removeVmDirectory(vm);
        this.storagePools.unbind(vm.id);
        throw e;
      }
    }));
  }

  // 按当前配置启动指定实例。
  // Launch the specified VM with its current settings.
  async start(id: string) {
    return this.startInternal(id);
  }

  // 按原副本身份及接管期限请求启动。
  // Request launch for the exact replica identity and takeover deadline.
  async startHaReplica(id: string, identity: { sourceHostId: string;
    transferId: string; sourceVmId: string; snapshotId: string; sha256: string }, signal?: AbortSignal, activateBefore?: string) {
    return this.startInternal(id, undefined, false, identity, signal, activateBefore);
  }
  private readonly haAuthority = new VmHaAuthority({
    get: id => this.get(id),
    requireStopped: id => this.requireStopped(id),
    locked: (id, work) => this.locked(id, work),
    // Publish only the instance owned by this domain operation.
    save: (vm) => this.save(vm.id, vm),
    changed: () => { this.emit('change'); },
  });

  // 登记实例使用的故障接管见证。
  // Enroll the VM with its HA witness.
  async enrollHaWitness(id: string, targetHostId: string, failureThreshold: number) {
    return this.haAuthority.enrollHaWitness(id, targetHostId, failureThreshold);
  }

  // 按原登记释放接管见证。
  // Release the matching witness enrollment.
  async releaseHaWitness(id: string, targetHostId: string) { return this.haAuthority.releaseHaWitness(id, targetHostId); }

  // 进入等待接收在线迁移的启动模式。
  // Launch in incoming live migration mode.
  async startIncoming(id: string) {
    return this.startInternal(id, undefined, true);
  }

  // 把接收目标绑定到本次迁移会话。
  // Bind the incoming target to the migration session.
  async bindIncomingSession(id: string, raw: unknown) {
    const receipt = liveMigrationPrepareReceiptSchema.parse(raw);
    const check = captureOperationCheck();
    return this.locked(id, async () => {
      await check();
      const vm = this.get(id), previous = vm.liveMigrationOrigin;
      if (!previous || previous.status !== 'prepared' || receipt.targetVmId !== id)
        throw new AppError('目标实例没有原迁移准备记录', 409);
      vm.liveMigrationOrigin = liveMigrationOriginSchema.parse({ ...previous,
        sessionId: receipt.sessionId, prepareReceipt: receipt, updatedAt: new Date().toISOString() });
      try { await this.save(id); }
      catch (error) { vm.liveMigrationOrigin = previous; throw error; }
      return receipt;
    });
  }
  /** The authenticated original coordinator has durably stopped its source before requesting this recovery. */
  async recoverIncoming(id: string, sessionId: string) {
    z.uuid().parse(sessionId);
    const check = captureOperationCheck();
    const original = this.get(id).liveMigrationOrigin;
    if (!original?.sessionId || original.sessionId !== sessionId ||
        original.prepareReceipt?.sessionId !== sessionId)
      throw new AppError('目标缺少原持久迁移会话', 409);
    if (this.live.has(id)) await this.stop(id, true);
    await this.locked(id, async () => {
      await check();
      const vm = this.get(id), previous = vm.liveMigrationOrigin;
      if (!previous?.sessionId || previous.sessionId !== sessionId ||
          previous.prepareReceipt?.sessionId !== sessionId)
        throw new AppError('目标缺少原持久迁移会话', 409);
      if (this.live.has(id)) throw new AppError('目标原迁移进程仍存在，不能冷启动恢复', 409);
      if (previous.status === 'prepared') {
        vm.liveMigrationOrigin = liveMigrationOriginSchema.parse({ ...previous,
          status: 'received', updatedAt: new Date().toISOString() });
        try { await this.save(id); }
        catch (error) { vm.liveMigrationOrigin = previous; throw error; }
      }
    });
    await check();
    return this.start(id);
  }

  // 核验目标迁移状态后完成接收登记。
  // Verify migration state before finalizing the incoming target.
  async completeIncoming(id: string, query: typeof qmp = qmp, sessionId?: string) {
    if (pluginAuthority() && query !== qmp)
      throw new AppError('迁移目标核验查询仅允许系统装配', 403, 'LIVE_MIGRATION_SYSTEM_ONLY');
    if (sessionId !== undefined) z.uuid().parse(sessionId);
    const check = captureOperationCheck();
    return this.locked(id, async () => {
      await check();
      const live = this.live.get(id);
      if (!live?.incoming || live.status !== 'paused')
        throw new AppError('目标实例不在迁移接收状态', 409);
      const vm = this.get(id), previous = vm.liveMigrationOrigin;
      if (!previous || previous.status !== 'prepared')
        throw new AppError('目标实例没有待完成的在线迁移记录', 409);
      const state = await query(live.qmpPort, 'query-status') as
        { status?: string; running?: boolean };
      if (state.running !== true || state.status !== 'running')
        throw new AppError('目标 QEMU 尚未完成迁移并运行', 409);
      await check();
      vm.liveMigrationOrigin = liveMigrationOriginSchema.parse({ ...previous,
        ...(sessionId ? { sessionId } : {}),
        status: 'received', updatedAt: new Date().toISOString() });
      try { await this.save(id); }
      catch (error) { vm.liveMigrationOrigin = previous; throw error; }
      live.incoming = false;
      live.status = 'starting';
      live.bootDone = this.watchBoot(id, live).catch((error) => {
        if (!live.bootAbort.signal.aborted) this.log(id, String(error));
      });
      this.emit('change');
      return this.view(id);
    });
  }

  // 为原迁移来源设置持久栅栏，阻止未确认时再次运行。
  // Fence the original live migration source against unconfirmed reuse.
  async fenceForLiveMigration(id: string, raw: unknown,
    query: typeof qmp = qmp) {
    if (pluginAuthority() && query !== qmp)
      throw new AppError('迁移栅栏核验查询仅允许系统装配', 403, 'LIVE_MIGRATION_SYSTEM_ONLY');
    const identity = liveMigrationFenceIdentitySchema.omit({ fencedAt: true, sourceProcessId: true, origin: true }).parse(raw);
    const origin = captureRecoveryOrigin();
    const check = captureOperationCheck();
    return this.locked(id, async () => {
      await check();
      const vm = this.get(id);
      if (vm.liveMigrationFence) {
        if (vm.liveMigrationFence.transferId !== identity.transferId ||
            vm.liveMigrationFence.targetHostId !== identity.targetHostId ||
            vm.liveMigrationFence.targetVmId !== identity.targetVmId ||
            ['peerId', 'sourceHostId', 'sessionId', 'projectsDigest'].some(key =>
              vm.liveMigrationFence![key as keyof LiveMigrationFence] !== identity[key as keyof typeof identity]))
          throw new AppError('来源实例已有其他在线迁移栅栏', 409);
        return vm.liveMigrationFence;
      }
      if (vm.haPromotion || vm.haRetirement)
        throw new AppError('故障接管实例不能同时进行在线迁移', 409);
      const live = this.live.get(id);
      if (!live || live.status !== 'running')
        throw new AppError('来源实例没有运行', 409);
      const [state, migration] = await Promise.all([
        query(live.qmpPort, 'query-status'), query(live.qmpPort, 'query-migrate'),
      ]) as [{ running?: boolean }, { status?: string }];
      if (state.running !== false || migration.status !== 'pre-switchover')
        throw new AppError('来源 QEMU 尚未在迁移切换点暂停', 409);
      await check();
      if (this.live.get(id) !== live) throw new AppError('来源原进程已变化', 409);
      const fence = liveMigrationFenceSchema.parse({ ...identity,
        ...(identity.sessionId ? { sourceProcessId: vmLifetime(id, live).vmProcessId } : {}),
        ...(origin ? { origin } : {}),
        fencedAt: new Date().toISOString() });
      vm.liveMigrationFence = fence;
      try { await this.save(id); }
      catch (error) { delete vm.liveMigrationFence; throw error; }
      if (fence.sourceProcessId) this.migrationRuns.set(id, {
        identity: migrationFenceIdentity(fence), processId: fence.sourceProcessId, live,
      });
      this.emit('change');
      return fence;
    });
  }
  /** Publish native exit evidence for this exact fenced process; a missing live entry is not evidence. */
  async stopLiveMigrationSource(id: string, expected: LiveMigrationFence) {
    const original = liveMigrationFenceSchema.parse(expected), identity = migrationFenceIdentity(original);
    const check = captureOperationCheck();
    await check();
    const vm = this.get(id), run = this.migrationRuns.get(id);
    if (!vm.liveMigrationFence || migrationDigest(vm.liveMigrationFence) !== migrationDigest(original))
      throw new AppError('原在线迁移栅栏已变化', 409, 'LIVE_MIGRATION_FENCE_CHANGED');
    if (original.sourceStopped) {
      if (this.live.has(id)) throw new AppError('来源原进程尚未确认停止', 409);
      await this.save(id);
      return original;
    }
    if (!run || run.identity !== identity || run.processId !== original.sourceProcessId ||
      (this.live.has(id) && this.live.get(id) !== run.live))
      throw new AppError('原来源进程退出回执不可用，保持栅栏等待核验', 409, 'LIVE_MIGRATION_SOURCE_UNCONFIRMED');
    if (!run.stoppedAt) {
      if (!run.live) throw new AppError('来源原进程退出回执不可用', 409);
      const originalLive = run.live;
      try {
        await this.stop(id, true);
        await originalLive.done;
      } catch (error) { this.migrationRuns.delete(id); throw error; }
      if (this.live.has(id)) throw new AppError('来源原进程仍未退出', 409);
      run.stoppedAt = new Date().toISOString();
      delete run.live;
    }
    return this.locked(id, async () => {
      await check();
      const current = this.get(id).liveMigrationFence;
      if (!current || migrationFenceIdentity(current) !== identity || this.live.has(id))
        throw new AppError('原在线迁移栅栏或来源进程已变化', 409, 'LIVE_MIGRATION_FENCE_CHANGED');
      if (current.sourceStopped) {
        await this.save(id);
        return structuredClone(current);
      }
      const next = liveMigrationFenceSchema.parse({ ...current,
        sourceStopped: { sourceProcessId: run.processId, stoppedAt: run.stoppedAt } });
      this.get(id).liveMigrationFence = next;
      try { await this.save(id); }
      catch (error) { this.get(id).liveMigrationFence = current; throw error; }
      this.emit('change');
      return structuredClone(next);
    });
  }
  /** The domain supplies an authenticated target query; this owner validates and atomically publishes its evidence. */
  canConfirmLiveMigrationCompletion(id: string, expected: LiveMigrationFence) {
    const current = this.records.get(id)?.liveMigrationFence, run = this.migrationRuns.get(id);
    if (!current || migrationDigest(current) !== migrationDigest(expected)) return false;
    return !!current.sourceStopped && !this.live.has(id) || !!run &&
      run.identity === migrationFenceIdentity(expected) && run.processId === expected.sourceProcessId &&
      (!!run.stoppedAt && !this.live.has(id) || !!run.live && this.live.get(id) === run.live);
  }

  // 检查来源完成回执是否已经持久化。
  // Check whether the source completion receipt is durable.
  isLiveMigrationCompletionDurable(id: string, expected: LiveMigrationFence) {
    const current = this.records.get(id)?.liveMigrationFence;
    return !!current?.completion && !this.live.has(id) &&
      migrationDigest(current) === migrationDigest(expected) &&
      this.migrationCompletions.get(id) === migrationDigest(expected);
  }

  // 核对迁移会话并保存完成状态，防止其他会话误确认。
  // Match the migration session before persisting completion.
  async confirmLiveMigrationCompletion(id: string, expected: LiveMigrationFence,
    inspect: () => Promise<LiveMigrationTargetStatus>) {
    const original = liveMigrationFenceSchema.parse(expected), revision = migrationDigest(original);
    const check = captureOperationCheck();
    return this.locked(id, async () => {
      await check();
      const vm = this.get(id), current = vm.liveMigrationFence;
      if (!current || migrationDigest(current) !== revision)
        throw new AppError('原在线迁移栅栏已变化', 409, 'LIVE_MIGRATION_FENCE_CHANGED');
      if (current.completion) return structuredClone(current);
      if (!current.sourceStopped || !current.sourceHostId || !current.sessionId || !current.projectsDigest || !current.peerId)
        throw new AppError('原迁移缺少来源退出或会话证明，保持栅栏等待核验', 409, 'LIVE_MIGRATION_SOURCE_UNCONFIRMED');
      if (this.live.has(id)) throw new AppError('来源原进程尚未确认停止', 409);
      const target = liveMigrationTargetStatusSchema.parse(await inspect());
      await check();
      if (vm.liveMigrationFence !== current || this.live.has(id))
        throw new AppError('原在线迁移栅栏或来源进程已变化', 409, 'LIVE_MIGRATION_FENCE_CHANGED');
      if (target.status !== 'running' || target.originStatus !== 'ready' || !target.targetVerifiedAt ||
        target.targetVmId !== current.targetVmId || target.sourceVmId !== id ||
        target.sourceHostId !== current.sourceHostId || target.transferId !== current.transferId ||
        target.sessionId !== current.sessionId || target.projectsDigest !== current.projectsDigest)
        throw new AppError('目标未以原迁移会话与项目身份确认运行', 409, 'LIVE_MIGRATION_TARGET_UNCONFIRMED');
      const next = liveMigrationFenceSchema.parse({ ...current, completion: {
        version: 1, sourceVmId: id, sourceHostId: current.sourceHostId, sourceProcessId: current.sourceProcessId,
        targetHostId: current.targetHostId, targetVmId: current.targetVmId, transferId: current.transferId,
        sessionId: current.sessionId, projectsDigest: current.projectsDigest,
        sourceStoppedAt: current.sourceStopped.stoppedAt, targetVerifiedAt: target.targetVerifiedAt,
        confirmedAt: new Date().toISOString(),
      } });
      vm.liveMigrationFence = next;
      try { await this.save(id); }
      catch (error) { vm.liveMigrationFence = current; throw error; }
      this.migrationCompletions.set(id, migrationDigest(next));
      this.migrationRuns.delete(id);
      this.emit('change');
      return structuredClone(next);
    });
  }

  // 对接管流程选定的实例施加栅栏。
  // Fence the VM selected by the HA flow.
  async fenceForHa(id: string, raw: HaPromotion, guard?: () => Promise<void> | void) {
    return this.haAuthority.fenceForHa(id, raw, guard);
  }

  // 按接管约束更新实例提升状态。
  // Update VM promotion state under takeover constraints.
  async updateHaPromotion(id: string, transferId: string, patch: Pick<HaPromotion, 'status'> & { error?: string }) {
    return this.haAuthority.updateHaPromotion(id, transferId, patch);
  }

  // 释放已确认的接管状态。
  // Release the confirmed promotion.
  async releaseHaPromotion(id: string, transferId: string, rejoinKey?: string) { return this.haAuthority.releaseHaPromotion(id, transferId, rejoinKey); }

  // 持久登记原副本退役。
  // Persist retirement of the original replica.
  async retireHaReplica(id: string, raw: unknown) { return this.haAuthority.retireHaReplica(id, raw); }
  /**
   * 入口 / Entry: Machines.startInternal.
   * 功能：持锁检查实例准入、可信启动与网络资源，创建受管 QEMU 并观察启动完成。
   * Purpose: Checks VM admission/trusted boot/network under locks, starts managed QEMU and observes boot readiness.
   * 设计：启动资源即时登记，原运行、HA 栅栏或未确认清理阻止重启；失败按原 Live 身份关闭所有附属资源。
   * Design: Resources are immediately owned; live runs/fences/pending cleanup block restart and failure closes attachments against the original Live identity.
   * 输入 / Inputs: id: string; rescueOf: string optional; incoming: default=false; haActivation: { sourceHostId: string; transferId: string; sourceVmId: string; snapshotId: string; s… optional
   * 输出 / Returns: `this.locked('launch', () => this.locked(id, async () => { const vm = this.get(id); if (vm.haPromotion) throw new AppError('来源…`.
   * 副作用 / Effects: 此函数体没有直接状态赋值；所委派调用的 I/O 见其提供者契约 / no direct state assignment in this body; delegated I/O follows the provider contract.
   * 失败 / Failure: 无直接 throw；依赖调用仍可能抛出或拒绝，处理方式见本实现 / no direct throw; dependency calls may throw or reject as handled by this implementation.
   */
  private async startInternal(id: string, rescueOf?: string, incoming = false,
    haActivation?: { sourceHostId: string; transferId: string;
      sourceVmId: string; snapshotId: string; sha256: string }, signal?: AbortSignal, activateBefore?: string) {
    return this.locked('launch', () =>
      this.locked(id,
      async () => {
        const vm = this.get(id);
        if (vm.haPromotion)
          throw new AppError('来源实例已为故障接管设置栅栏；请先确认目标已停止并解除栅栏',
            409, 'HA_SOURCE_FENCED');
        if (vm.haRetirement)
          throw new AppError('故障副本已退出接管并被持久封锁，不能重新启动',
            409, 'HA_REPLICA_RETIRED');
        if (vm.migrationOrigin?.snapshotId) {
          if (!haActivation ||
              vm.migrationOrigin.sourceHostId !== haActivation.sourceHostId ||
              vm.migrationOrigin.transferId !== haActivation.transferId ||
              vm.migrationOrigin.sourceVmId !== haActivation.sourceVmId ||
              vm.migrationOrigin.snapshotId !== haActivation.snapshotId ||
              vm.migrationOrigin.diskSha256 !== haActivation.sha256)
            throw new AppError('故障副本只能通过已认证的接管流程启动',
              409, 'HA_REPLICA_STANDBY');
        } else if (haActivation)
          throw new AppError('目标实例不是已校验的故障副本', 409);
        if (vm.liveMigrationFence)
          throw new AppError('来源实例已为在线迁移设置栅栏，不能在原主机重新启动',
            409, 'LIVE_MIGRATION_SOURCE_FENCED');
        if (incoming && vm.liveMigrationOrigin?.status !== 'prepared')
          throw new AppError('目标实例没有待接收的在线迁移记录', 409);
        if (!incoming && vm.liveMigrationOrigin?.status === 'prepared')
          throw new AppError('在线迁移目标尚未接收客户机状态，不能普通启动', 409);
        if (vm.rescueOf && (vm.rescueOf !== rescueOf || !this.locks.has(rescueOf)))
          throw new AppError('临时救援实例只能由救援任务启动，请重新提交救援任务', 409);
        this.requireSandboxLifetime(vm);
        if (incoming && this.live.has(id))
          throw new AppError('迁移目标实例必须处于停止状态', 409);
        if (this.live.has(id)) return this.view(id);
        // A new replica is age-limited. An already authorized target may contain newer writes.
        const firstGrant = haActivation && !replicaWriteAuthorized(vm) ? haActivation : undefined;
        const deadline = firstGrant && activateBefore !== undefined ? Date.parse(activateBefore) : Infinity;
        const checkDeadline = () => {
          if (!(Date.now() <= deadline))
            throw new AppError('故障副本已超过首次接管时效上限', 409, 'HA_REPLICA_EXPIRED');
        };
        checkDeadline();
        await this.snapshots.recover(vm);
        await this.snapshots.recoverLegacy(vm);
        if (haActivation) {
          await verifyReplicaDisk(vm, this, signal);
          checkDeadline();
        }
        if (vm.haWitnessEnrollment) {
          if (!this.haStartGuards.size)
            throw new AppError('见证启动校验不可用，拒绝启动已登记实例',
              503, 'HA_WITNESS_UNAVAILABLE');
          await this.haStartGuards.dispatch(id);
        }
        validateAdmission(
          await resourcePolicy(),
          vm,
          [...this.live.keys()].map((key) => this.get(key)),
        );
        if (this.live.size >= 4) throw new AppError('轻量模式最多同时运行 4 个发行版', 409);
        for (const otherId of this.live.keys())
          for (const p of this.get(otherId).forwards)
            if (vm.forwards.some((n) => n.host === p.host))
              throw new AppError(`端口 ${p.host} 已被另一实例使用`, 409);
        this.requireUnreservedPorts(vm.forwards);
        if (vm.architecture === 'aarch64' && !this.engine.aarch64Available)
          throw new AppError('缺少 ARM64 QEMU，请运行 npm run setup', 503);
        if (vm.diskEncryption && !(await this.diskInfo(id)).encrypted)
          throw new AppError('加密配置与实际磁盘不一致，拒绝启动', 409);
        if (vm.diskEncryption && !(await new Secrets(this).list(id)).some(
          (item) => item.name === vm.diskEncryption!.secretName))
          throw new AppError(`缺少私密配置：${vm.diskEncryption.secretName}`, 409);
        const providers = vmBootProviders(this);
        let firmware: { code: string; vars: string } | null = null;
        if (vm.firmware === 'uefi') {
          for (const [, provider] of providers) {
            const selected = await provider.firmware?.(vm);
            if (selected && firmware) throw new AppError('实例固件提供者冲突', 409);
            if (selected) firmware = selected;
          }
          firmware ||= await ensureUefiFirmware(id, vm.architecture);
        }
        const [sshPort, qmpPort, serialPort, agentPort] = await Promise.all([freePort(), freePort(), freePort(), freePort()]);
        checkDeadline();
        await recordBootAttempt(id);
        const accelerator = vm.architecture === 'aarch64' ? 'tcg'
          : vm.accelerator === 'auto' ? (this.engine.whpxAvailable ? 'whpx' : 'tcg') : vm.accelerator;
        const live: Live = {
          status: incoming ? 'paused' : 'starting',
          incoming,
          accelerator,
          startedAt: new Date().toISOString(),
          sshPort,
          qmpPort,
          agentPort,
          serialPort,
          abort: new AbortController(),
          bootAbort: new AbortController(),
          bootstrapKnown: incoming || vm.bootstrapped !== false,
          serialConnected: false,
          serialReady: false,
          serialTail: '',
          done: Promise.resolve(),
          clients: new Set(),
        };
        signal?.throwIfAborted();
        checkDeadline();
        const lifetime = new VmLifetime(id, live.abort);
        live.lifetime = lifetime;
        this.live.set(id, live);
        this.logs.set(id, '');
        if (!firstGrant) {
          const previousError = vm.lastError;
          const previousUsedAt = vm.lastUsedAt;
          const previousActivation = vm.haReplicaActivation;
          if (haActivation && !previousActivation)
            vm.haReplicaActivation = { ...haActivation, remoteVmId: id, writeAuthorizedAt: live.startedAt };
          vm.lastUsedAt = live.startedAt;
          delete vm.lastError;
          try {
            await this.save(id);
          } catch (error) {
            this.live.delete(id);
            await lifetime.close();
            vm.lastUsedAt = previousUsedAt;
            vm.haReplicaActivation = previousActivation;
            if (previousError !== undefined) vm.lastError = previousError;
            throw error;
          }
        }
        const dir = vmDir(id);
        // The deadline can pass while reserving ports or persisting startup state.
        if (vm.sandbox && sandboxExpired(vm.sandbox)) {
          this.live.delete(id);
          await lifetime.close();
          this.requireSandboxLifetime(vm);
        }
        let diskSecret: Awaited<ReturnType<typeof openDiskSecret>> | undefined;
        const attachments: BootAttachment[] = [];
        try {
          signal?.throwIfAborted();
          checkDeadline();
          live.network = await this.network.attachVm({
            vmId: id, generation: randomUUID(), isolated: vm.managedNetwork === 'isolated' || vm.sandbox?.network === 'isolated',
            ipv6: vm.hardware?.ipv6, sshPort, forwards: vm.forwards,
            managementPorts: { qmp: qmpPort, serial: serialPort, agent: agentPort },
            onFailure: (error) => {
              if (this.live.get(id)?.abort !== live.abort || live.abort.signal.aborted) return;
              live.error = `统一网络工作进程退出：${error.message}`;
              this.live.get(id)!.error = live.error;
              vm.lastError = live.error;
              this.log(id, `\r\n${live.error}\r\n`);
              live.bootAbort.abort(); live.abort.abort(); this.emit('change');
            },
          });
          await lifetime.setNetwork(live.network);
          if (vm.diskEncryption)
            diskSecret = await lifetime.own('disk-secret', await openDiskSecret(this, id, vm.diskEncryption.secretName), 10);
          for (const [name, provider] of providers) {
            const attachment = await provider.prepare(vm, (error) => {
              if (this.live.get(id)?.abort !== live.abort || live.abort.signal.aborted ||
                  this.live.get(id)?.status === 'stopping') return;
              live.error = `${name} 守护程序退出：${error.slice(-1024)}`;
              this.live.get(id)!.error = live.error;
              vm.lastError = live.error;
              this.log(id, `\r\n${live.error}\r\n`);
              this.emit('change');
              live.abort.abort();
            });
            if (attachment) {
              attachments.push(await lifetime.own(`attachment:${name}`, attachment, 30));
              if (provider.allowInitialReset) live.allowInitialReset = true;
            }
          }
          signal?.throwIfAborted();
          checkDeadline();
          if (attachments.filter(value => value.machine).length > 1)
            throw new AppError('实例机器类型提供者冲突', 409);
          // Neither lastUsedAt (legacy) nor the write grant may survive an aborted
          // preparation. Commit both together at the last gate before engine launch.
          if (firstGrant)
            await this.grantReplicaWrites(vm, live, {
              ...firstGrant, remoteVmId: id, writeAuthorizedAt: new Date().toISOString(),
            }, checkDeadline, signal);
        } catch (error) {
          this.live.delete(id);
          if (!firstGrant || live.error) vm.lastError = live.error || (error as Error).message;
          this.emit('change');
          await lifetime.close().catch(reason => {
            vm.lastError = `实例启动资源清理尚未确认：${String(reason)}`;
            throw new AppError(vm.lastError, 503, 'VM_CLEANUP_PENDING');
          });
          throw error;
        }
        const escape = (s: string) => s.replaceAll(',', ',,');
        // QEMU writes this unique run receipt. Supervisors bind the recorded PID to its creation time.
        live.processRecordFile = join(dir, `run-${lifetime.capture().vmProcessId}.pid`);
        const args = [
          '-pidfile',
          live.processRecordFile,
          '-name',
          `sakura-${vm.name}`,
          '-machine',
          attachments.find(value => value.machine)?.machine || (vm.architecture === 'aarch64' ? 'virt' : 'q35'),
          '-nodefaults',
          ...(vm.sandbox ? ['-no-user-config'] : []),
          '-boot',
          'order=c,menu=off',
          ...(!vm.distro || vm.distro === 'alpine' ? ['-smbios', 'type=1,serial=ds=nocloud'] : []),
          '-accel',
          // Use an instruction-based clock on Windows TCG: host scheduling can
          // otherwise make Alpine's early PIT/IO-APIC timer check panic. icount
          // requires single-threaded TCG; other hosts keep multi-threading.
          accelerator === 'whpx' ? 'whpx' : `tcg,thread=${process.platform === 'win32' ? 'single' : 'multi'}`,
          '-cpu', qemuCpuModel(vm.architecture),
          ...(process.platform === 'win32' && accelerator === 'tcg' && vm.architecture !== 'aarch64'
            ? ['-icount', 'shift=auto,sleep=on']
            : []),
          ...hardwareArguments(vm),
          ...attachments.flatMap(value => value.args),
          ...(vm.rescueOf
            ? [
                '-device',
                'pcie-root-port,id=sakura-rescue-port,slot=1,chassis=1',
                '-device',
                'pcie-root-port,id=sakura-rescue-compare-port,slot=2,chassis=2',
                '-device',
                'pcie-root-port,id=sakura-rescue-target-port,slot=3,chassis=3',
              ]
            : []),
          '-display',
          vm.hardware?.devices?.graphics === 'virgl' ? 'egl-headless' : 'none',
          '-monitor',
          'none',
          // Some signed UEFI fallback loaders register a boot entry and reset
          // once before the first Linux boot. Keep that reset inside QEMU.
          ...(live.allowInitialReset ? [] : ['-no-reboot']),
          ...(firmware
            ? [
                '-drive',
                `if=pflash,unit=0,format=raw,readonly=on,file=${escape(firmware.code)}`,
                '-drive',
                `if=pflash,unit=1,format=raw,file=${escape(firmware.vars)}`,
              ]
            : []),
          ...(diskSecret ? ['-object', qemuSecretObject(diskSecret.file)] : []),
          '-drive',
          `file=${escape(join(dir, 'disk.qcow2'))},if=virtio,id=sakura-disk,format=qcow2,${diskOptions(vm)}${diskSecret ? ',' + encryptedDriveOption() : ''}${vm.sandbox?.storage === 'discard-on-stop' ? ',snapshot=on' : ''}`,
          '-drive',
          `file=${escape(join(dir, 'seed.iso'))},${vm.distro && vm.distro !== 'alpine' ? 'if=virtio,format=raw' : 'media=cdrom'},readonly=on`,
          '-netdev',
          live.network.netdev,
          ...audioArguments(vm),
          ...deviceArguments(vm),
          ...(vm.architecture === 'aarch64' ? [] : ['-device', 'qemu-xhci,id=sakura-usb']),
          '-chardev',
          `socket,id=sakura-agent,host=127.0.0.1,port=${agentPort},server=on,wait=off`,
          '-device',
          'virtio-serial-pci',
          '-device',
          'virtserialport,chardev=sakura-agent,name=org.qemu.guest_agent.0',
          '-qmp',
          `tcp:127.0.0.1:${qmpPort},server=on,wait=off`,
          '-serial',
          `tcp:127.0.0.1:${serialPort},server=on,wait=off`,
          ...(incoming ? ['-incoming', 'defer'] : []),
        ];
        live.processArguments = Object.freeze([...args]);
        let nativeExited = false;
        live.done = withResourceContext({ ...lifetime.capture(), owner: `vm:${id}` }, () => this.engine
          .run(vm.architecture === 'aarch64' ? 'sakura-qemu-aarch64' : 'sakura-qemu', args, {
            owner: `vm:${id}`,
            processKind: 'vm',
            signal: live.abort.signal,
            timeoutMs: 2147483647,
            output: (b) => this.log(id, b),
          }))
          .then(
            () => { nativeExited = true; },
            async (error) => {
              live.error = String(error.message || error);
              if (this.live.get(id)?.abort === live.abort) this.live.get(id)!.error = live.error;
              vm.lastError = live.error;
              this.log(id, `\r\n${live.error}\r\n`);
              if (error instanceof AppError && error.status === 503) throw error;
              nativeExited = true;
            },
          )
          .finally(async () => {
            // Mark this process lifetime ended before awaiting any generation cleanup.
            live.abort.abort();
            live.bootAbort.abort();
            const active = this.live.get(id);
            let cleanupFailure: unknown;
            await lifetime.close().catch(error => {
              cleanupFailure = error;
              this.log(id, `\r\n清理实例资源失败：${String(error)}\r\n`);
            });
            live.bootAbort.abort();
            live.serial?.destroy();
            if (active?.abort === live.abort) active.serial?.destroy();
            for (const client of live.clients) client.end();
            await live.bootDone;
            if (nativeExited && live.processRecordFile) {
              await unlink(live.processRecordFile).catch(error => {
                if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
                  cleanupFailure ||= error;
                  this.log(id, `\r\n运行进程回执清理失败：${String(error)}\r\n`);
                }
              });
            }
            if (this.live.get(id)?.abort === live.abort) this.live.delete(id);
            const run = this.migrationRuns.get(id), fence = vm.liveMigrationFence;
            if (nativeExited && run?.live === live && fence &&
                run.identity === migrationFenceIdentity(fence) && run.processId === fence.sourceProcessId) {
              run.stoppedAt = new Date().toISOString();
              delete run.live;
              // Persist native exit while the host is still alive, including ordinary service shutdown.
              vm.liveMigrationFence = liveMigrationFenceSchema.parse({ ...fence,
                sourceStopped: { sourceProcessId: run.processId, stoppedAt: run.stoppedAt } });
            }
            vm.lastUsedAt = new Date().toISOString();
            await this.save(id).catch((error) => this.log(id, `\r\n保存实例状态失败：${String(error)}\r\n`));
            this.emit('change');
            if (cleanupFailure) throw new AppError('实例资源清理尚未确认', 503, 'VM_CLEANUP_PENDING');
          });
        void live.done.catch(() => {});
        if (diskSecret) {
          const secret = diskSecret;
          void (async () => {
            while (this.live.get(id) === live && !live.abort.signal.aborted) {
              try {
                await qmp(qmpPort, 'query-status', undefined, 2000);
                await secret.close();
                return;
              } catch {
                await delay(100);
              }
            }
          })().catch((error) => this.log(id, `\r\n清理磁盘临时口令失败：${String(error)}\r\n`));
        }
        if (!incoming) live.bootDone = this.watchBoot(id, live).catch((e) => {
          if (!live.bootAbort.signal.aborted) this.log(id, String(e));
        });
        this.emit('change');
        return this.view(id);
      }),
    );
  }

  // 连接当前实例的串口控制台。
  // Connect to the current VM’s serial console.
  private connectSerial(id: string, live: Live) {
    const socket = createConnection({ host: '127.0.0.1', port: live.serialPort });
    socket.on('error', () => {});
    socket.on('connect', () => { live.serialConnected = true; });
    socket.on('close', () => { live.serialConnected = false; });
    socket.on('data', (data) => this.log(id, data));
    live.serial = socket;
  }

  // 核实接管期限及原运行身份，再授权该副本写入。
  // Check the takeover deadline and live identity before granting replica writes.
  private async grantReplicaWrites(vm: VMRecord, live: Live,
    grant: NonNullable<VMRecord['haReplicaActivation']>, checkDeadline: () => void, signal?: AbortSignal) {
    const id = vm.id;
    const check = () => {
      signal?.throwIfAborted();
      live.abort.signal.throwIfAborted();
      if (this.records.get(id) !== vm || this.live.get(id) !== live || live.status !== 'starting' ||
          vm.haRetirement || vm.haPromotion || replicaWriteAuthorized(vm))
        throw new AppError('首次接管期间目标实例已变化', 409);
      checkDeadline();
    };
    await this.publishRecords(next => {
      const stored = next.get(id);
      if (!stored || stored.createdAt !== vm.createdAt || stored.haRetirement || stored.haPromotion ||
          replicaWriteAuthorized(stored))
        throw new AppError('首次接管期间目标记录已变化', 409);
      const admitted = { ...stored, haReplicaActivation: grant, lastUsedAt: live.startedAt };
      replicaWriteAuthorized(admitted);
      delete admitted.lastError;
      next.set(id, admitted);
    }, { check, signal, published: () => {
      vm.haReplicaActivation = structuredClone(grant);
      vm.lastUsedAt = live.startedAt;
      delete vm.lastError;
    } });
  }

  // 把就绪状态提交到原实例，拒绝过期的启动观察结果。
  // Publish readiness only for the original VM and reject stale boot observations.
  private async publishGuestReadiness(vm: VMRecord, live: Live) {
    const origin = vm.liveMigrationOrigin, id = vm.id, signal = live.bootAbort.signal;
    if (vm.bootstrapped === true && origin?.status !== 'received') return;
    const check = () => {
      signal.throwIfAborted();
      if (this.live.get(id) !== live || live.status !== 'starting' ||
          this.records.get(id) !== vm || vm.liveMigrationOrigin !== origin)
        throw new AppError('实例启动状态已变化', 409);
    };
    let readyOrigin: VMRecord['liveMigrationOrigin'];
    await this.publishRecords(next => {
      const stored = next.get(id);
      if (!stored || stored.createdAt !== vm.createdAt) throw new AppError('实例启动记录已变化', 409);
      if (origin?.status === 'received') {
        const received = stored.liveMigrationOrigin;
        if (received?.status !== 'received' || received.transferId !== origin.transferId ||
            received.sourceVmId !== origin.sourceVmId || received.sourceHostId !== origin.sourceHostId ||
            received.sessionId !== origin.sessionId)
          throw new AppError('迁移目标就绪记录已变化', 409);
        readyOrigin = liveMigrationOriginSchema.parse({ ...received, status: 'ready', updatedAt: new Date().toISOString() });
      }
      next.set(id, { ...stored, bootstrapped: true, ...(readyOrigin ? { liveMigrationOrigin: readyOrigin } : {}) });
    }, { check, signal, published: () => {
      if (this.records.get(id) !== vm) return;
      vm.bootstrapped = true;
      if (readyOrigin && vm.liveMigrationOrigin === origin) vm.liveMigrationOrigin = structuredClone(readyOrigin);
    } });
  }
  /**
   * 入口 / Entry: Machines.watchBoot.
   * 功能：观察串口与客户机连通性，运行固定初始化并确认当前 VM 已启动。
   * Purpose: Observes serial/guest connectivity, performs fixed initialization and confirms VM boot readiness.
   * 设计：有期限重试保留原 Live 引用；状态或取消改变时退出，实际 boot 读取推进执行身份而不凭 SSH 名称推断。
   * Design: Deadline retries retain the original Live reference; transitions/cancellation stop observation and actual boot reads establish execution identity.
   * 输入 / Inputs: id: string; live: Live
   * 输出 / Returns: `void`.
   * 副作用 / Effects: `this.connectSerial`; `this.exec`; `writeIdentityFile`; `rm`; `this.save`; 更新 / updates `vm.liveMigrationOrigin`, `live.error`, `live.status`, `this.get(id).bootstrapped`.
   * 拒绝 / Refusals: 条件 / conditions `result.code !== 0`; `existsSync(identityFile)`; `prepared.code !== 0`; 异常 / errors `new Error('Linux initialization is not finished')`; `new Error(prepared.stderr)`.
   * 失败处理：catch 分支执行 `if (signal.aborted) return;`; `await delay(Math.min(250, Math.max(0, deadline - performance.now())), undefined, { signal });`，是否吞掉错误或重新拒绝由这些语句决定。
   * Failure handling: Catch paths execute `if (signal.aborted) return;`; `await delay(Math.min(250, Math.max(0, deadline - performance.now())), undefined, { signal });`; these statements determine whether a failure is absorbed or rejected again.
   */
  private async watchBoot(id: string, live: Live) {
    const deadline = performance.now() + BOOT_TIMEOUT_MS;
    let nextMarkerProbe = performance.now() + BOOT_MARKER_PROBE_INTERVAL_MS;
    const { signal } = live.bootAbort;
    const vm = this.get(id);
    const ownsBoot = () => this.records.get(id) === vm && this.live.get(id) === live &&
      live.status === 'starting' && !signal.aborted;
    while (performance.now() < deadline && ownsBoot()) {
      if (!live.serial || live.serial.destroyed) {
        this.connectSerial(id, live);
      }
      // The serial marker belongs to first boot and may precede the serial connection.
      // Give it priority, then periodically check the same authenticated guest proof used on every boot.
      if (live.bootstrapKnown === false && !live.serialReady) {
        const now = performance.now();
        if (now < nextMarkerProbe) {
          await delay(Math.min(100, nextMarkerProbe - now), undefined, { signal });
          continue;
        }
        nextMarkerProbe = now + BOOT_MARKER_PROBE_INTERVAL_MS;
      }
      try {
        // The first SSH daemon is reachable before user-data restarts it. Do not
        // expose terminals until Tiny Cloud has finished provisioning the guest.
        const result = await this.exec(
          id,
          vm.distro && vm.distro !== 'alpine'
            ? 'test -f /var/lib/cloud/instance/boot-finished && test -d /workspace && /bin/sync'
            : `set -e\ntest -f /var/lib/cloud/.bootstrap-complete\n${bootSetup()}\n/bin/sync`,
          Math.max(1, Math.min(live.accelerator === 'tcg' ? 10_000 : 1800, deadline - performance.now())),
          signal,
        );
        if (result.code !== 0) throw new Error('Linux initialization is not finished');
        if (!ownsBoot()) return;
        const identityFile = join(vmDir(id), 'identity.json');
        if (existsSync(identityFile)) {
          const identity = JSON.parse(await readFile(identityFile, 'utf8')) as ReturnType<
            typeof createSshKey
          >;
          // Keep the existing key usable until the new host key is durable.
          // Power loss between these steps can then be retried with either key.
          const prepared = await this.exec(
            id,
            `set -e\ngrep -qxF '${identity.publicText}' /root/.ssh/authorized_keys || printf '\\n%s\\n' '${identity.publicText}' >> /root/.ssh/authorized_keys\nchmod 600 /root/.ssh/authorized_keys\nsync\n`,
            10000,
            signal,
          );
          if (prepared.code !== 0) throw new Error(prepared.stderr);
          await writeIdentityFile(join(vmDir(id), 'id_rsa'), identity.privateText);
          const changed = await this.exec(
            id,
            `set -e\nprintf '%s\\n' '${identity.publicText}' > /root/.ssh/authorized_keys.sakura-tmp\nchmod 600 /root/.ssh/authorized_keys.sakura-tmp\nmv /root/.ssh/authorized_keys.sakura-tmp /root/.ssh/authorized_keys\nhostname '${this.get(id).name}'\nprintf '%s\\n' '${this.get(id).name}' > /etc/hostname\n/bin/sync\n`,
            10000,
            signal,
          );
          if (changed.code !== 0) throw new Error(changed.stderr);
          await rm(identityFile);
        }
        if (ownsBoot()) {
          // Secure UEFI may reset once to register its signed boot loader. Once
          // Linux is ready, restore the usual stop-on-guest-reboot behavior.
          if (live.allowInitialReset)
            await qmp(live.qmpPort, 'set-action', { reboot: 'shutdown' });
          if (!ownsBoot()) return;
          try { await this.publishGuestReadiness(vm, live); }
          catch (error) {
            if (ownsBoot()) {
              live.error = `${vm.liveMigrationOrigin?.status === 'received' ? '迁移目标' : '实例'}就绪记录保存失败：${String(error)}`;
              live.status = 'error';
              this.emit('change');
            }
            return;
          }
          if (!ownsBoot()) return;
          await resetBootGuard(id);
          if (!ownsBoot()) return;
          live.bootstrapKnown = true;
          live.status = 'running';
          this.emit('change');
        }
        return;
      } catch {
        if (signal.aborted) return;
        await delay(Math.min(250, Math.max(0, deadline - performance.now())), undefined, { signal });
      }
    }
    if (ownsBoot()) {
      live.error = 'Linux 启动超时；请查看启动日志，然后停止并重试。';
      live.status = 'error';
      this.emit('change');
    }
  }

  // 为当前实例服务创建客户机连接适配器。
  // Create a guest transport bound to this VM service.
  private get transport() { return new MachineTransport(this); }

  // 按实例建立客户机 SSH 连接。
  // Open an SSH connection for the requested VM.
  connect(...args: Parameters<MachineTransport['connect']>) {
    return this.transport.connect(...args);
  }

  // 在客户机执行命令并返回输出和退出状态。
  // Execute a guest command and return output and exit status.
  exec(...args: Parameters<MachineTransport['exec']>) {
    return this.transport.exec(...args);
  }

  // 向客户机命令传入指定的标准输入。
  // Run a guest command with the supplied standard input.
  execInput(...args: Parameters<MachineTransport['execInput']>) {
    return this.transport.execInput(...args);
  }

  // 打开指向客户机端口的流。
  // Open a stream to a guest TCP port.
  openGuestTcpStream(...args: Parameters<MachineTransport['openGuestTcpStream']>) {
    return this.transport.openGuestTcpStream(...args);
  }

  // 尝试一次客户机 SSH 连接。
  // Attempt a single guest SSH connection.
  private connectOnce(...args: Parameters<MachineTransport['connectOnce']>) {
    return this.transport.connectOnce(...args);
  }

  // 在客户机文件传输会话内运行回调。
  // Run the callback in a guest SFTP session.
  sftp<T>(id: string, work: (sftp: SFTPWrapper, transportSignal?: AbortSignal) => Promise<T>, signal?: AbortSignal) {
    return this.transport.sftp(id, work, signal);
  }

  // 列出客户机目录并转换文件属性。
  // List a guest directory and project file attributes.
  async files(id: string, path: string) {
    return this.sftp(
      id,
      (ftp) =>
        new Promise((res, rej) =>
          ftp.readdir(guestPath(path), (err, entries) =>
            err
              ? rej(err)
              : res(
                  entries
                    .map((e) => ({
                      name: e.filename,
                      size: e.attrs.size,
                      directory: e.attrs.isDirectory(),
                      symlink: e.attrs.isSymbolicLink(),
                      modified: e.attrs.mtime,
                    }))
                    .sort(
                      (a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name),
                    ),
                ),
          ),
        ),
    );
  }

  // 在文本大小限制内读取客户机文件。
  // Read a guest file within the text size limit.
  async readGuestFile(id: string, path: string) {
    return this.sftp(id, async (ftp) => {
      const bytes = await new Promise<Buffer>((resolve, reject) => {
        const chunks: Buffer[] = [];
        let size = 0;
        let ended = false;
        const stream = ftp.createReadStream(guestPath(path));
        stream.on('data', (data: Buffer) => {
          size += data.length;
          if (size > MAX_TEXT_BYTES) stream.destroy(new AppError('仅支持预览 1 MiB 以内的文本文件'));
          else if (data.includes(0)) stream.destroy(new AppError('二进制文件不能作为文本编辑'));
          else chunks.push(data);
        });
        stream.on('error', reject);
        stream.on('end', () => {
          ended = true;
        });
        // SFTP closes its remote handle after EOF; keep SSH alive until that completes.
        stream.on('close', () =>
          ended ? resolve(Buffer.concat(chunks)) : reject(new AppError('文件读取未完成')),
        );
      });
      if (!isUtf8(bytes)) throw new AppError('文件不是有效的 UTF-8 文本，请下载原文件处理');
      return bytes.toString('utf8');
    });
  }

  // 校验文本大小和预期版本后按覆盖选项写入客户机文件。
  // Write guest text subject to size, version and overwrite constraints.
  async writeGuestFile(
    id: string,
    path: string,
    content: string,
    overwrite = true,
    expectedVersion?: string,
  ) {
    const bytes = Buffer.from(content, 'utf8');
    if (bytes.length > MAX_TEXT_BYTES) throw new AppError('仅支持保存 1 MiB 以内的文本文件', 413);
    await this.locked(`text:${id}:${path}`, () => {
      const files = new Files(this);
      return files.upload(id, path, Readable.from(bytes), overwrite, undefined, expectedVersion);
    });
  }

  // 按指定停机方式结束实例运行。
  // Stop the VM using the requested shutdown mode.
  async stop(id: string, force = false) {
    return this.transition(id, async () => this.stopInternal(id, force), true, force);
  }

  // 读取启动保护状态，只有停机后才允许重置。
  // Read boot guard status and allow resets only while stopped.
  async bootGuard(id: string, reset = false) {
    this.get(id);
    if (reset)
      await this.locked(id, async () => {
        this.requireStopped(id);
        await resetBootGuard(id);
      });
    return bootGuardStatus(id);
  }

  // 暂停正在运行的实例并更新状态。
  // Pause a running VM and update its state.
  async suspend(id: string) {
    return this.transition(id, async () => {
      this.requireMigrationRunAllowed(id);
      const live = this.live.get(id);
      if (!live || live.status !== 'running') throw new AppError('只有运行中的发行版可以暂停', 409);
      await qmp(live.qmpPort, 'stop');
      live.status = 'paused';
      this.emit('change');
      return this.view(id);
    });
  }

  // 继续执行已暂停的实例并更新状态。
  // Resume a paused VM and update its state.
  async resume(id: string) {
    return this.locked(id, async () => {
      this.requireMigrationRunAllowed(id);
      this.requireSandboxLifetime(this.get(id));
      const live = this.live.get(id);
      if (!live || live.status !== 'paused') throw new AppError('只有已暂停的发行版可以恢复', 409);
      if (live.incoming) throw new AppError('迁移接收中的目标实例不能手动恢复', 409);
      await qmp(live.qmpPort, 'cont');
      live.status = 'running';
      this.emit('change');
      return this.view(id);
    });
  }

  // 协调停机请求与运行资源释放，处理正常关机和强制结束。
  // Coordinate graceful or forced shutdown with runtime resource release.
  private async stopInternal(id: string, force: boolean) {
    const vm = this.get(id);
    const live = this.live.get(id);
    if (!live) return this.view(id);
    if (live.incoming || vm.liveMigrationFence) force = true;
    // Guest poweroff can finish before status reaches "stopping". Notify
    // lifecycle observers before sending the graceful shutdown command.
    this.emit('stop-requested', id);
    live.bootAbort.abort();
    if (!force && live.status === 'paused') {
      await qmp(live.qmpPort, 'cont').catch(() => {});
      live.status = 'running';
    }
    if (!force && live.status === 'running') await this.exec(id, 'sync; poweroff', 5000).catch(() => {});
    if (this.live.get(id) !== live) return this.view(id);
    live.status = 'stopping';
    this.emit('change');
    if (!force) {
      await qmp(live.qmpPort, 'system_powerdown').catch(() => {});
      // Keep final shutdown alive even after HTTP and IPC no longer hold the event loop.
      // Cancel the deadline when the guest exits so it cannot delay a successful close.
      const deadline = new AbortController();
      try {
        await Promise.race([live.done, delay(15000, undefined, { signal: deadline.signal })]);
      } finally {
        deadline.abort();
      }
    }
    if (this.live.has(id)) live.abort.abort();
    await live.done;
    return this.view(id);
  }

  // 检查当前迁移状态是否允许实例运行。
  // Require migration state to permit running this VM.
  private requireMigrationRunAllowed(id: string) {
    const vm = this.get(id);
    if (vm.liveMigrationFence)
      throw new AppError('来源实例已为在线迁移设置栅栏，不能改变客户机运行状态',
        409, 'LIVE_MIGRATION_SOURCE_FENCED');
    if (vm.liveMigrationOrigin?.status === 'prepared')
      throw new AppError('迁移接收中的目标实例仍在等待客户机状态，不能改变客户机运行状态', 409);
  }

  // 在实例锁内复核调用方版本条件，再校验并保存资源配置。
  // Recheck the caller’s precondition under the VM lock before validating and saving settings.
  async update(id: string, input: unknown | ((current: VMRecord) => unknown),
    guard?: (current: VMRecord) => void) {
    return this.locked(id, async () => {
      const vm = this.get(id);
      this.requireMutableConfig(vm);
      this.requireStopped(id);
      guard?.(vm);
      const config = createSchema.parse(typeof input === 'function' ? input(vm) : input);
      if (config.architecture === undefined && vm.architecture)
        config.architecture = vm.architecture;
      if (config.firmware === undefined && vm.architecture === 'aarch64')
        config.firmware = vm.firmware;
      this.requireUnreservedPorts(config.forwards);
      if (config.firmware === 'uefi') await requireUefiSupport(config.architecture ?? vm.architecture);
      if (config.name !== vm.name) throw new AppError('实例名称创建后不可修改');
      if (config.diskGiB !== vm.diskGiB) throw new AppError('磁盘大小创建后不可修改');
      if (config.storagePoolId !== undefined &&
          config.storagePoolId !== (vm.storagePoolId || 'default'))
        throw new AppError('请使用存储池迁移操作移动已有实例', 409);
      if ((config.distro || 'alpine') !== (vm.distro || 'alpine'))
        throw new AppError('不能更改已有磁盘的发行版');
      if (config.architecture !== undefined && config.architecture !== (vm.architecture || 'x86_64'))
        throw new AppError('不能更改已有磁盘的架构');
      if (config.memoryMiB < distroInfo(vm.distro, vm.architecture).minimumMemory)
        throw new AppError('内存低于发行版最低要求');
      createSchema.parse({ ...config, architecture: vm.architecture,
        firmware: config.firmware ?? vm.firmware, hardware: config.hardware ?? vm.hardware });
      this.requireUnreservedPorts(config.forwards);
      await this.save(id, { ...vm, ...config });
      Object.assign(vm, config);
      this.emit('change');
      return this.view(id);
    });
  }

  // 按硬件面板提供的原始配置核对并保存设备变更。
  // Check the hardware editor’s expected settings before persisting device changes.
  async configureHardware(id: string, input: unknown,
    expected?: { hardware: unknown; memoryMiB: number; architecture?: string }) {
    const hardware = hardwareSchema.parse(input);
    return this.update(id, (vm: VMRecord) => ({
      name: vm.name, memoryMiB: vm.memoryMiB, cpus: vm.cpus, diskGiB: vm.diskGiB,
      accelerator: vm.accelerator, distro: vm.distro, architecture: vm.architecture,
      template: vm.template, firmware: vm.firmware, forwards: vm.forwards, hardware,
    }), (vm) => {
      if (expected && (JSON.stringify(vm.hardware || {}) !== JSON.stringify(expected.hardware) ||
          vm.memoryMiB !== expected.memoryMiB || vm.architecture !== expected.architecture))
        throw new AppError('实例配置已变化，请重新预览 GPU 档案', 409);
    });
  }
  /**
   * 入口 / Entry: Machines.hotplug.
   * 功能：读取可用 CPU/内存插槽并按目标在线添加资源，核对 QEMU 和客户机上线结果。
   * Purpose: Reads CPU/RAM slots and adds requested resources online, checking both QEMU state and guest activation.
   * 设计：目标必须符合预留、发行版和宿主资源限制；每次实际添加后保存状态，部分成功不伪装成完整客户机上线。
   * Design: Targets obey reservations/distribution/host limits; successful additions persist state and partial success does not imply full guest activation.
   * 输入 / Inputs: id: string; kind: 'cpu' | 'memory'; target: number optional; signal: AbortSignal optional
   * 输出 / Returns: `this.locked('launch', () => this.locked(id, async () => { const vm = this.get(id), live = this.live.get(id); this.requireMuta…`.
   * 副作用 / Effects: 此函数体没有直接状态赋值；所委派调用的 I/O 见其提供者契约 / no direct state assignment in this body; delegated I/O follows the provider contract.
   * 失败 / Failure: 无直接 throw；依赖调用仍可能抛出或拒绝，处理方式见本实现 / no direct throw; dependency calls may throw or reject as handled by this implementation.
   */
  async hotplug(id: string, kind: 'cpu' | 'memory', target?: number, signal?: AbortSignal) {
    return this.locked('launch', () =>
      this.locked(id,
      async () => {
        const vm = this.get(id),
          live = this.live.get(id);
        this.requireMutableConfig(vm);
        if (!live || live.status !== 'running') throw new AppError('请先启动发行版', 409);
        signal?.throwIfAborted();
        if (target !== undefined && live.accelerator === 'whpx')
          throw new AppError(
            '当前 Windows QEMU 的 WHPX 热插拔不可靠，请停止后切换到 TCG 兼容模式或离线调整资源',
            409,
            'HOTPLUG_ACCELERATOR_UNSUPPORTED',
          );
        if (kind === 'cpu') {
          const slots = (await qmp(live.qmpPort, 'query-hotpluggable-cpus')) as Array<{
            type: string;
            props: Record<string, number>;
            'qom-path'?: string;
            'vcpus-count': number;
          }>;
          let current = slots
            .filter((slot) => slot['qom-path'])
            .reduce((sum, slot) => sum + slot['vcpus-count'], 0);
          const maximum = slots.reduce((sum, slot) => sum + slot['vcpus-count'], 0);
          const possible = await this.exec(id, 'cat /sys/devices/system/cpu/possible', 10000, signal);
          const guestPossible = possible.code === 0 ? cpuSetSize(possible.stdout) : 0;
          if (target === undefined)
            return {
              kind,
              current,
              maximum,
              slots,
              canAdd: live.accelerator !== 'whpx' && guestPossible > current,
              accelerator: live.accelerator,
              guestPossible,
            };
          if (!Number.isInteger(target) || target <= current || target > maximum || target > 8)
            throw new AppError('仅支持在线增加到预留的 CPU 插槽数量');
          if (guestPossible < target)
            throw new AppError(
              '当前客户机内核没有识别 QEMU 预留的 CPU；请离线调整 CPU 数量，或使用支持当前加速器热插拔的内核',
              409,
              'GUEST_CPU_SLOTS',
            );
          validateAdmission(
            await resourcePolicy(),
            { ...vm, cpus: target },
            [...this.live.keys()].map((key) => this.get(key)),
          );
          const additions = [];
          for (const slot of slots
            .filter((slot) => !slot['qom-path'])
            .sort(
              (a, b) =>
                (a.props['socket-id'] || 0) - (b.props['socket-id'] || 0) ||
                (a.props['core-id'] || 0) - (b.props['core-id'] || 0) ||
                (a.props['thread-id'] || 0) - (b.props['thread-id'] || 0),
            )) {
            if (current === target) break;
            if (current + slot['vcpus-count'] > target) continue;
            additions.push(slot);
            current += slot['vcpus-count'];
          }
          if (current !== target) throw new AppError('目标数量无法匹配可用 CPU 插槽');
          for (const slot of additions) {
            signal?.throwIfAborted();
            await qmp(live.qmpPort, 'device_add', {
              ...slot.props,
              driver: slot.type,
              id: 'sakura-cpu-' + randomUUID(),
            });
            const present = (await qmp(live.qmpPort, 'query-cpus-fast')) as unknown[];
            vm.cpus = present.length;
            await this.save(id);
          }
          const guest = await this.exec(
            id,
            `set -e; i=0; while [ "$i" -lt 40 ]; do for cpu in /sys/devices/system/cpu/cpu[0-9]*/online; do [ ! -f "$cpu" ] || echo 1 > "$cpu"; done; n=$(grep -c '^processor' /proc/cpuinfo); [ "$n" -lt ${target} ] || { echo "$n"; exit 0; }; i=$((i+1)); sleep 0.25; done; echo "$n"; exit 1`,
            30000,
            signal,
          );
          this.emit('change');
          return {
            kind,
            code: guest.code,
            ready: guest.code === 0,
            current: vm.cpus,
            maximum,
            guestOnline: Number(guest.stdout.trim()) || null,
            guestCode: guest.code,
            ...(guest.code ? { warning: 'CPU 已添加；客户机未确认全部上线：' + guest.stderr } : {}),
          };
        }
        const size = (await qmp(live.qmpPort, 'query-memory-size-summary')) as {
          'base-memory': number;
          'plugged-memory'?: number;
        };
        const devices = (await qmp(live.qmpPort, 'query-memory-devices')) as Array<{
          type: string;
          data: { slot?: number; size?: number; id?: string };
        }>;
        const current = (size['base-memory'] + (size['plugged-memory'] || 0)) / 1024 ** 2;
        const maximum = vm.hardware?.memory?.maxMiB || current;
        if (target === undefined)
          return {
            kind,
            current,
            maximum,
            devices,
            canAdd: live.accelerator !== 'whpx',
            accelerator: live.accelerator,
          };
        if (
          !vm.hardware?.memory ||
          !Number.isInteger(target) ||
          target % 128 ||
          target <= current ||
          target > maximum
        )
          throw new AppError('请先在停止状态预留内存插槽；目标需要按 128 MiB 对齐并大于当前内存');
        validateAdmission(
          await resourcePolicy(),
          { ...vm, memoryMiB: target },
          [...this.live.keys()].map((key) => this.get(key)),
        );
        const used = new Set(devices.map((device) => device.data.slot));
        const slot = Array.from({ length: vm.hardware.memory.slots }, (_, index) => index).find(
          (value) => !used.has(value),
        );
        if (slot === undefined) throw new AppError('没有空闲内存插槽，请停止后调整配置');
        const online = await this.exec(
          id,
          "test -w /sys/devices/system/memory/auto_online_blocks && echo online > /sys/devices/system/memory/auto_online_blocks && awk '/MemTotal:/ { print $2 }' /proc/meminfo",
          15000,
          signal,
        );
        if (online.code) throw new AppError('客户机内核未提供自动上线内存支持');
        const beforeKiB = Number(online.stdout.trim());
        if (!Number.isSafeInteger(beforeKiB) || beforeKiB <= 0) throw new AppError('无法确认客户机当前内存');
        signal?.throwIfAborted();
        const objectId = 'sakura-ram-' + randomUUID();
        await qmp(live.qmpPort, 'object-add', {
          'qom-type': 'memory-backend-ram',
          id: objectId,
          size: (target - current) * 1024 ** 2,
        });
        try {
          await qmp(live.qmpPort, 'device_add', {
            driver: 'pc-dimm',
            id: 'sakura-dimm-' + slot,
            memdev: objectId,
            slot,
          });
        } catch (error) {
          await qmp(live.qmpPort, 'object-del', { id: objectId }).catch(() => {});
          throw error;
        }
        const actual = (await qmp(live.qmpPort, 'query-memory-size-summary')) as typeof size;
        vm.memoryMiB = (actual['base-memory'] + (actual['plugged-memory'] || 0)) / 1024 ** 2;
        await this.save(id);
        this.emit('change');
        const expectedKiB = Math.floor(beforeKiB + (target - current) * 1024 * 0.95);
        const guest = await this.exec(
          id,
          `i=0; while [ "$i" -lt 40 ]; do n=$(awk '/MemTotal:/ { print $2 }' /proc/meminfo); [ "$n" -lt ${expectedKiB} ] || { echo "$n"; exit 0; }; i=$((i+1)); sleep 0.25; done; echo "$n"; exit 1`,
          30000,
          signal,
        );
        return {
          kind,
          code: guest.code,
          ready: guest.code === 0,
          guestMemoryKiB: Number(guest.stdout.trim()) || null,
          ...(guest.code
            ? { warning: '内存设备已添加；客户机未确认新内存上线，离线重启后使用新增容量。' }
            : {}),
          current: vm.memoryMiB,
          maximum,
          devices: await qmp(live.qmpPort, 'query-memory-devices'),
        };
      }),
    );
  }

  // 保存实例的组织信息。
  // Save organizational metadata for the VM.
  async organize(id: string, input: unknown) {
    const organization = organizationSchema.parse(input);
    organization.tags = [...new Set(organization.tags)];
    return this.locked(id, async () => {
      const vm = this.get(id),
        before = vm.organization;
      vm.organization = organization;
      try {
        await this.save(id);
      } catch (error) {
        vm.organization = before;
        throw error;
      }
      this.emit('change');
      return this.view(id);
    });
  }
  private readonly resizes = new VmResize({
    get: id => this.get(id),
    view: id => this.view(id),
    requireMutable: vm => this.requireMutableConfig(vm),
    requireStopped: id => this.requireStopped(id),
    requireUnlocked: id => this.requireUnlocked(id),
    locked: (id, work) => this.locked(id, work),
    check: async () => captureOperationCheck()(),
    engine: () => this.engine,
    withDiskSecret: (vm, work) => this.withDiskSecret(vm, work),
    backup: vm => this.createSnapshot(vm, '扩容前自动备份'),
    save: vm => this.save(vm.id, vm),
    changed: () => { this.emit('change'); },
  });

  // 在停机状态下为扩容创建备份，交由存储模块提交新容量。
  // Delegate offline growth with a backup and capacity commit to the storage module.
  async resize(id: string, diskGiB: number, signal?: AbortSignal) {
    return this.resizes.resize(id, diskGiB, signal);
  }

  // 持久登记客户机已完成文件系统扩展。
  // Persist guest filesystem growth completion.
  async completeResize(id: string) {
    return this.resizes.complete(id);
  }

  // 拒绝仍在运行或受迁移栅栏保护的实例。
  // Reject live VMs and fenced migration sources.
  requireStopped(id: string) {
    if (this.live.has(id)) throw new AppError('请先停止发行版，再进行此操作', 409);
    if (this.get(id).liveMigrationFence)
      throw new AppError('在线迁移来源已设置栅栏，请先完成目标验证与安全回退',
        409, 'LIVE_MIGRATION_SOURCE_FENCED');
  }
  /** Holds the source lock until the read-only attachment's QEMU process has exited. */
  /**
   * 入口 / Entry: Machines.withRescue.
   * 功能：在原停止实例锁内创建有界救援附件，把原磁盘以指定模式交付给救援工作。
   * Purpose: Creates bounded rescue attachments under the stopped source VM lock and exposes its disk in the requested mode.
   * 设计：原磁盘锁一直保持到救援 QEMU 物理退出；截止、锁定和取消共同触发收尾，不能早于退出交还磁盘。
   * Design: The source disk lock remains until rescue QEMU physically exits; deadline/lockdown/cancellation cannot release it prematurely.
   * 输入 / Inputs: sourceId: string; signal: AbortSignal; phase: (text: string) => void; work: (rescueId: string, signal: AbortSignal) => Promise<T>; diagnostic: (text: string) => void default=() => {}; readOnlyDisk: default=join(vmDir(sourceId), 'disk.qcow2'); comparisonDisk: string optional; targetDisk: { file: string; writable: boolean } optional
   * 输出 / Returns: `await this.locked(sourceId, async () => { const source = this.get(sourceId); this.requireStopped(sourceId); if (source.sandbo…`.
   * 副作用 / Effects: `AbortSignal.any`; `AbortSignal.timeout`; `this.rescueControllers.add`; `this.rescueControllers.delete`.
   * 失败 / Failure: 无直接 throw；依赖调用仍可能抛出或拒绝，处理方式见本实现 / no direct throw; dependency calls may throw or reject as handled by this implementation.
   * 收尾：退出 try 区域时始终执行 `this.off('incident-lockdown', lockdown);`; `this.rescueControllers.delete(controller);`；这些步骤也适用于异常退出。
   * Finalization: Leaving the try region always executes `this.off('incident-lockdown', lockdown);`; `this.rescueControllers.delete(controller);`; these steps also apply to exceptional exits.
   */
  async withRescue<T>(
    sourceId: string,
    signal: AbortSignal,
    phase: (text: string) => void,
    work: (rescueId: string, signal: AbortSignal) => Promise<T>,
    diagnostic: (text: string) => void = () => {},
    readOnlyDisk = join(vmDir(sourceId), 'disk.qcow2'),
    comparisonDisk?: string,
    targetDisk?: { file: string; writable: boolean },
  ) {
    const controller = new AbortController();
    const combined = AbortSignal.any([signal, controller.signal, AbortSignal.timeout(35 * 60_000)]);
    this.rescueControllers.add(controller);
    let rescueId: string | undefined;
    const lockdown = (id: string) => {
      if (id === sourceId || id === rescueId) controller.abort();
    };
    this.on('incident-lockdown', lockdown);
    try {
      return await this.locked(sourceId, async () => {
        const source = this.get(sourceId);
        this.requireStopped(sourceId);
        if (source.sandbox) throw new AppError('救援目标必须是普通实例', 409);
        if (source.diskEncryption)
          throw new AppError('加密实例的只读救援尚不支持密钥挂载', 409);
        combined.throwIfAborted();
        try {
          phase('创建临时救援系统');
          const rescue = await this.createInternal(
            {
              name: 'rescue-' + randomUUID().slice(0, 12),
              distro: 'alpine',
              memoryMiB: 512,
              cpus: 1,
              diskGiB: 4,
              accelerator: source.accelerator,
              forwards: [],
              template: 'none',
            },
            {
              network: 'isolated',
              storage: 'discard-on-stop',
              onExpire: 'delete',
              expiresAt: new Date(Date.now() + 40 * 60_000).toISOString(),
            },
            sourceId,
          );
          rescueId = rescue.id;
          combined.throwIfAborted();
          phase('启动临时救援系统');
          await this.startInternal(rescueId, sourceId);
          const deadline = Date.now() + BOOT_TIMEOUT_MS;
          while (this.state(rescueId) !== 'running') {
            combined.throwIfAborted();
            if (this.state(rescueId) !== 'starting' || Date.now() >= deadline) {
              diagnostic((this.logs.get(rescueId) || '').slice(-8000));
              throw new AppError('临时救援系统启动失败，启动日志已附在任务记录', 409);
            }
            await delay(100, undefined, { signal: combined });
          }
          combined.throwIfAborted();
          this.requireUnlocked(sourceId);
          this.requireStopped(sourceId);
          phase('只读连接源磁盘');
          const port = this.live.get(rescueId)!.qmpPort;
          // Attach only after boot: the source may share the rescue image's filesystem UUID.
          const attach = async (file: string, role: 'source' | 'compare' | 'target', writable = false) => {
            const node = `sakura-rescue-${role}`;
            await qmp(port, 'blockdev-add', {
              driver: 'qcow2',
              'node-name': node,
              'read-only': !writable,
              file: { driver: 'file', filename: file, 'read-only': !writable },
            });
            combined.throwIfAborted();
            await qmp(port, 'device_add', {
              driver: 'virtio-blk-pci',
              drive: node,
              id: `sakura-rescue-${role === 'source' ? 'disk' : role + '-disk'}`,
              bus: role === 'source' ? 'sakura-rescue-port' :
                role === 'compare' ? 'sakura-rescue-compare-port' : 'sakura-rescue-target-port',
              serial: `sakura-${role}`,
            });
            const nodes = (await qmp(port, 'query-named-block-nodes')) as {
              'node-name': string;
              ro: boolean;
            }[];
            if (
              !Array.isArray(nodes) ||
              !nodes.some((entry) => entry['node-name'] === node && entry.ro === !writable)
            )
              throw new AppError(writable ? '救援磁盘未确认读写，已终止任务' :
                '救援磁盘未确认只读，已终止任务', 409);
          };
          await attach(readOnlyDisk, 'source');
          if (comparisonDisk) await attach(comparisonDisk, 'compare');
          if (targetDisk) await attach(targetDisk.file, 'target', targetDisk.writable);
          combined.throwIfAborted();
          return await work(rescueId, combined);
        } finally {
          if (rescueId && this.records.has(rescueId)) {
            phase('停止并清理临时救援系统');
            await this.terminateSandbox(rescueId);
            // During host close, init will clean the expired rescue record next time.
            if (!this.closing) await this.deletions.remove(rescueId, true);
          }
        }
      });
    } finally {
      this.off('incident-lockdown', lockdown);
      this.rescueControllers.delete(controller);
    }
  }

  // 获取当前虚拟磁盘的身份信息。
  // Obtain the current virtual disk identity.
  private async diskIdentity(id: string, snapshotId?: string) { return this.snapshots.identity(id, snapshotId); }

  // 获取指定快照的身份信息。
  // Obtain the selected snapshot identity.
  async snapshotIdentity(id: string, snapshotId?: string) { return this.snapshots.snapshotIdentity(id, snapshotId); }

  // 采集运行引擎、处理器与设备状态，供恢复内存快照时比对。
  // Capture runtime, CPU and device state for memory snapshot compatibility checks.
  private async vmStateFingerprint(vm: VMRecord, qmpPort: number, accelerator: string) {
    // The command-line QMP listener serves one client at a time.
    const version = await qmp(qmpPort, 'query-version');
    const cpuSlots = await qmp(qmpPort, 'query-hotpluggable-cpus');
    const memorySize = await qmp(qmpPort, 'query-memory-size-summary');
    const memoryDevices = await qmp(qmpPort, 'query-memory-devices');
    return createHash('sha256').update(JSON.stringify({
      version, accelerator, architecture: vm.architecture || 'x86_64',
      networkBackend: 'sakura-managed-user-v1',
      ...(vm.architecture === 'aarch64' ? {} : { cpuModel: qemuCpuModel(vm.architecture) }),
      distro: vm.distro || 'alpine', firmware: vm.firmware || 'bios',
      memoryMiB: vm.memoryMiB, cpus: vm.cpus, diskGiB: vm.diskGiB,
      hardware: vm.hardware || null, cpuSlots, memorySize, memoryDevices,
    })).digest('hex');
  }

  // 在调用方保护下创建指定实例的快照。
  // Create a VM snapshot within the caller’s guarded operation.
  private async createSnapshot(vm: VMRecord, name: string, onlinePort?: number, stateFingerprint?: string) {
    return this.snapshots.capture(vm, name, onlinePort, stateFingerprint);
  }

  // 按实例标识和名称请求快照。
  // Request a snapshot by VM ID and name.
  async snapshot(id: string, name: string) { return this.snapshots.snapshot(id, name); }

  // 协调运行中实例的快照和状态恢复。
  // Coordinate live snapshots and restoration of runtime state.
  async onlineSnapshot(id: string, name: string) {
    return this.transition(id, async () => {
      const vm = this.get(id);
      const live = this.live.get(id);
      if (!live || live.status !== 'running') throw new AppError('在线快照要求实例正在运行', 409);
      if (vm.sandbox?.storage === 'discard-on-stop')
        throw new AppError('临时写时复制实例不能保存在线快照', 409);
      if (vm.snapshots.length >= 20) throw new AppError('最多保留 20 个磁盘快照');
      await this.trustedBootSnapshot?.ensureOnlineAllowed(id);
      let agent: GuestAgent | undefined;
      try {
        agent = await GuestAgent.connect(live.agentPort);
        await agent.execute('guest-ping', undefined, 5000);
      } catch (error) {
        agent?.close();
        throw new AppError(`客户机代理不可用；请在 Linux 内安装并启动 qemu-guest-agent：${String((error as Error).message || error)}`, 409);
      }
      let freezeAttempted = false;
      let freezeCount = 0;
      let failure: unknown;
      let result: Awaited<ReturnType<typeof this.createSnapshot>> | undefined;
      try {
        freezeAttempted = true;
        const count = await agent.execute('guest-fsfreeze-freeze', undefined, 30000);
        if (typeof count !== 'number' || count < 1)
          throw new AppError('客户机代理未冻结任何文件系统，已取消在线快照', 409);
        freezeCount = count;
        result = await this.createSnapshot(vm, name, live.qmpPort);
      } catch (error) {
        failure = error;
      } finally {
        if (freezeAttempted) {
          try {
            const thawed = await agent.execute('guest-fsfreeze-thaw', undefined, 30000);
            if (freezeCount > 0 && (typeof thawed !== 'number' || thawed < freezeCount))
              throw new Error(`仅解冻 ${String(thawed)} / ${freezeCount} 个文件系统`);
          } catch (error) {
            failure = new AppError(`文件系统解冻失败，实例将停止以解除冻结：${String((error as Error).message || error)}`, 500);
            await this.stopInternal(id, true).catch(() => {});
          }
        }
        agent.close();
      }
      if (failure) throw failure;
      return result!;
    });
  }

  // 保存带运行兼容信息的内存快照。
  // Capture a memory snapshot with runtime compatibility information.
  async memorySnapshot(id: string, name: string) {
    return this.transition(id, async () => {
      this.requireMigrationRunAllowed(id);
      const vm = this.get(id);
      const live = this.live.get(id);
      if (!live || live.status !== 'running')
        throw new AppError('整机状态快照要求实例正在运行', 409);
      if (vm.rescueOf) throw new AppError('临时救援实例不能保存整机状态', 409);
      if (live.accelerator !== 'tcg')
        throw new AppError('当前 WHPX 无法保存 RAM 状态；请停机后将加速器切换为 TCG', 409);
      if (vm.sandbox?.storage === 'discard-on-stop' || vm.diskEncryption ||
          vm.firmware === 'uefi')
        throw new AppError('当前实例的临时磁盘、加密磁盘或 UEFI NVRAM 不支持整机状态快照', 409);
      if (vm.snapshots.length >= 20) throw new AppError('最多保留 20 个快照');
      const fingerprint = await this.vmStateFingerprint(vm, live.qmpPort, live.accelerator);
      return this.createSnapshot(vm, name, live.qmpPort, fingerprint);
    });
  }

  // 复核运行兼容性后加载指定的内存快照。
  // Check runtime compatibility before loading a memory snapshot.
  async restoreMemory(id: string, snapshotId: string, backup = false) {
    return this.transition(id, async () => {
      this.requireMigrationRunAllowed(id);
      const vm = this.get(id);
      const shot = vm.snapshots.find((item) => item.id === snapshotId);
      if (!shot || shot.consistency !== 'vmstate' || !shot.stateFingerprint)
        throw new AppError('整机状态快照不存在', 404);
      const live = this.live.get(id);
      if (!live || live.status !== 'running')
        throw new AppError('请先启动实例，再恢复整机状态', 409);
      if (live.accelerator !== 'tcg')
        throw new AppError('当前 WHPX 无法恢复 RAM 状态；请停机后将加速器切换为 TCG', 409);
      if (vm.sandbox?.storage === 'discard-on-stop' || vm.diskEncryption ||
          vm.firmware === 'uefi')
        throw new AppError('当前实例的临时磁盘、加密磁盘或 UEFI NVRAM 不支持整机状态恢复', 409);
      const fingerprint = await this.vmStateFingerprint(vm, live.qmpPort, live.accelerator);
      if (fingerprint !== shot.stateFingerprint)
        throw new AppError('QEMU 版本或实例硬件已变化，拒绝恢复不兼容的 RAM 状态', 409);
      const [currentIdentity, snapshotIdentity] = await Promise.all([
        this.diskIdentity(id), this.diskIdentity(id, snapshotId),
      ]);
      if (currentIdentity.key !== snapshotIdentity.key ||
          !currentIdentity.seed.equals(snapshotIdentity.seed) ||
          currentIdentity.pending !== snapshotIdentity.pending)
        throw new AppError('实例控制身份或初始化镜像已变化，拒绝加载不匹配的整机状态', 409);
      if (backup) {
        if (vm.snapshots.length >= 20)
          throw new AppError('请先删除一个旧快照，为恢复前备份留出位置', 409);
        await this.createSnapshot(vm, '恢复前整机状态自动备份', live.qmpPort, fingerprint);
      }
      // Block new SSH work while network and RAM move to the restored generation.
      live.status = 'paused';
      const lifetime = vmLifetime(id, live);
      lifetime.advanceExecution();
      this.emit('change');
      try {
        if (live.network) {
          // Isolate Ethernet while changing generations. Let snapshot-load own the
          // CPU pause/resume transition, preserving QEMU's running-state restore path.
          await live.network.setConnected(false);
          live.network = await live.network.renew(randomUUID());
          if (live.abort.signal.aborted || this.live.get(id)?.abort !== live.abort) {
            await live.network.close();
            throw new AppError('实例在恢复网络期间已退出', 409);
          }
          await lifetime.setNetwork(live.network);
        }
        // Keep compatibility checks in callers that pin the Live object, even without a NIC.
        const restored = { ...live, serialConnected: false };
        this.live.set(id, restored);
        live.serial?.destroy();
        if (live.network) this.connectSerial(id, restored);
        for (const client of live.clients) client.destroy();
        await qmpSnapshotJob(live.qmpPort, 'snapshot-load', shot.id);
        const status = await qmp(live.qmpPort, 'query-status');
        if (!status || typeof status !== 'object' ||
            (status as { running?: boolean }).running !== true)
          throw new AppError('整机状态已加载，但客户机尚未恢复运行，请检查实例', 409);
        await live.network?.setConnected(true);
        if (live.abort.signal.aborted || this.live.get(id)?.abort !== live.abort) {
          await live.network?.close();
          throw new AppError('实例在恢复网络期间已退出', 409);
        }
        this.live.get(id)!.status = 'running';
      } catch (error) {
        // A partially restored guest must never regain network access implicitly.
        if (this.live.get(id)?.abort === live.abort)
          await this.stopInternal(id, true).catch(() => {});
        throw error;
      } finally { this.emit('change'); }
      return this.view(id);
    });
  }

  // 将指定实例恢复至选定快照。
  // Restore the selected VM snapshot.
  async restore(id: string, snapshotId: string, backup = false) { return this.snapshots.restore(id, snapshotId, backup); }

  // 组合实例记录摘要、磁盘文件大小和修改时间。
  // Combine the record digest with disk file size and modification time.
  private async fingerprint(id: string): Promise<MigrationFingerprint> {
    const dir = vmDir(id);
    const disk = await stat(join(dir, 'disk.qcow2'));
    if (!disk.isFile()) throw new AppError('实例磁盘文件无效', 409);
    const metadata = createHash('sha256').update(JSON.stringify(this.get(id)));
    const names = (await readdir(dir)).filter((name) =>
      ['id_rsa', 'seed.iso', 'project.json', 'projects.json'].includes(name) ||
      /^project-[a-f0-9]{16}\.json$/.test(name)).sort();
    for (const name of names) {
      const contents = await readFile(join(dir, name));
      metadata.update(name).update(String(contents.length)).update(contents);
    }
    if (this.trustedBootStateFingerprint)
      metadata.update(await this.trustedBootStateFingerprint(id));
    return { recordHash: metadata.digest('hex'),
      diskSize: disk.size, diskMtimeMs: disk.mtimeMs };
  }

  // 在实例锁内捕获停机迁移的来源状态。
  // Capture stopped migration source state under the VM lock.
  async migrationFingerprint(id: string) {
    return this.locked(id, async () => {
      this.requireStopped(id);
      return this.fingerprint(id);
    });
  }

  // 协调实例存储池迁移、取消和进度输出。
  // Delegate pool relocation with cancellation and progress reporting.
  async moveStoragePool(id: string, targetPoolId: string, signal?: AbortSignal, log: (text: string) => void = () => {}) {
    return this.storagePlacement.moveStoragePool(id, targetPoolId, signal, log);
  }
  private readonly deletions = new VmDeletion({
    pools: this.storagePools,
    records: this.records,
    get: id => this.get(id),
    locked: (id, work, allowIncident) => this.locked(id, work, allowIncident),
    requireStopped: id => this.requireStopped(id),
    fingerprint: id => this.fingerprint(id),
    commit: (vm, allowIncident) => {
      const { id } = vm;
      return this.publishRecords(next => { next.delete(id); }, {
        check: () => {
          if (this.get(id) !== vm) throw new AppError('实例已变化，请刷新后重试', 409);
          if (!allowIncident) this.requireUnlocked(id);
          this.requireStopped(id);
        },
        published: () => {
          this.records.delete(id);
          this.logs.delete(id);
          this.storagePools.unbind(id);
          this.migrationRuns.delete(id);
          this.migrationCompletions.delete(id);
          this.emit('change');
        },
      });
    },
  });

  // 删除停机实例，提供迁移指纹时必须与当前来源一致。
  // Remove a stopped VM only if any supplied migration fingerprint still matches.
  async delete(id: string, expected?: MigrationFingerprint) {
    return this.deletions.remove(id, false, expected);
  }

  // 更新快照名称与备注，空补丁表示删除。
  // Edit the snapshot name and note or remove it for a null patch.
  async editSnapshot(id: string, snapshotId: string, patch: { name: string; note: string } | null) {
    return this.snapshots.editSnapshot(id, snapshotId, patch);
  }

  // 按实例创建时间和启动时间核对当前运行，再检查或变更网络隔离。
  // Match creation and launch times before inspecting or changing live network isolation.
  async networkIsolation(id: string, createdAt: string, startedAt: string, isolated?: boolean, expiresAt?: number) {
    return this.locked(`bounded-network:${id}`, async () => {
      const vm = this.get(id), live = this.live.get(id);
      if (vm.createdAt !== createdAt || !live?.network || live.startedAt !== startedAt || live.abort.signal.aborted)
        throw new AppError('出站策略的实例运行身份已改变', 409);
      if (vm.managedNetwork !== 'isolated' && vm.sandbox?.network !== 'isolated')
        throw new AppError('有限出站策略要求实例默认隔离', 409);
      if (!live.network.setIsolation || !live.network.observeIsolation) throw new AppError('网络后端不支持有限出站策略', 409);
      if (isolated === false && (!Number.isFinite(expiresAt) || expiresAt! <= Date.now() || expiresAt! > Date.now() + 86400000))
        throw new AppError('出站策略必须具有 24 小时以内的绝对期限', 409);
      const state = isolated === undefined ? await live.network.observeIsolation() : await live.network.setIsolation(isolated, expiresAt);
      if (this.live.get(id) !== live) throw new AppError('策略切换期间实例身份变化', 409);
      return state;
    });
  }

  // 核对实例创建时间后隔离已停机实例。
  // Match the creation time before isolating a stopped VM.
  async isolateStopped(id: string, createdAt: string) {
    return this.locked(id, async () => {
      this.requireStopped(id);
      this.requireUnlocked(id);
      const vm = this.get(id);
      if (vm.createdAt !== createdAt) throw new AppError('恢复副本创建身份已改变', 409);
      vm.managedNetwork = 'isolated';
      await this.save(id);
      return this.view(id);
    });
  }

  // 持有启动锁和实例锁时核对旧规则，协调实时转发与持久配置。
  // Check old forwards under launch and VM locks and coordinate live and persisted rules.
  async setForwards(id: string, input: unknown, expected?: VMConfig['forwards']) {
    return this.locked('launch', () =>
      this.locked(id,
      async () => {
        const vm = this.get(id);
        this.requireMutableConfig(vm);
        if (expected && JSON.stringify(vm.forwards) !== JSON.stringify(expected))
          throw new AppError('端口映射已变化，请重新预览', 409);
        const previous = vm.forwards;
        let rollback = async () => {};
        const parsed = createSchema.parse({ name: vm.name, forwards: input }).forwards;
        this.requireUnreservedPorts(parsed);
        for (const [otherId, other] of this.records) {
          if (
            otherId !== id &&
            this.live.has(otherId) &&
            other.forwards.some((p) => parsed.some((n) => n.host === p.host))
          )
            throw new AppError('主机端口已被其他运行中的实例使用', 409);
        }
        const live = this.live.get(id);
        if (live && live.status !== 'running') throw new AppError('请等待实例启动或停止完成', 409);
        if (live) {
          const removed = vm.forwards.filter(
            (p) => !parsed.some((n) => n.host === p.host && n.guest === p.guest),
          );
          const added = parsed.filter(
            (p) => !vm.forwards.some((n) => n.host === p.host && n.guest === p.guest),
          );
          const applied: typeof parsed = [],
            taken: typeof parsed = [];
          const command = async (verb: 'add' | 'remove', p: (typeof parsed)[number]) => {
            if (!live.network) throw new AppError('实例缺少统一网络租约', 503);
            await live.network.forward(verb, p);
          };
          rollback = async () => {
            const failures: string[] = [];
            for (const p of [...applied].reverse())
              await command('remove', p).catch((error) => failures.push(String(error)));
            for (const p of taken) await command('add', p).catch((error) => failures.push(String(error)));
            if (failures.length) throw new AppError('端口修改失败，回滚未完成：' + failures.join('；'), 409);
          };
          try {
            for (const p of removed) {
              await command('remove', p);
              taken.push(p);
            }
            for (const p of added) {
              await command('add', p);
              applied.push(p);
            }
          } catch (error) {
            await rollback();
            throw error;
          }
        }
        vm.forwards = parsed;
        try {
          await this.save(id);
        } catch (error) {
          vm.forwards = previous;
          await rollback();
          throw error;
        }
        this.emit('change');
        return this.view(id);
      }),
    );
  }

  // 向运行中实例设置内存目标并更新当前视图。
  // Set the live VM memory target and update runtime state.
  async setMemoryTarget(id: string, memoryMiB: number) {
    return this.locked(id, async () => {
      const vm = this.get(id),
        live = this.live.get(id);
      if (!live || live.status !== 'running') throw new AppError('请先启动发行版', 409);
      if (!Number.isInteger(memoryMiB) || memoryMiB < 256 || memoryMiB > vm.memoryMiB)
        throw new AppError(`动态内存目标必须在 256 MiB 到 ${vm.memoryMiB} MiB 之间`);
      await qmp(live.qmpPort, 'balloon', { value: memoryMiB * 1024 * 1024 });
      live.memoryTargetMiB = memoryMiB;
      this.emit('change');
      return this.view(id);
    });
  }
  // Provision a converted cloud image with a new controller identity on its first boot.
  async importDisk(
    input: unknown,
    disk: string,
    options: { signal?: AbortSignal; pendingResize?: boolean; storage?: StorageLease; sandbox?: SandboxPolicy; network?: 'isolated' | 'nat'; record?: (vm: Pick<VMRecord, 'id' | 'createdAt'>) => Promise<void> } = {},
  ) {
    return this.locked('storage-pools', () => this.locked('create',
    async () => {
      const { signal, pendingResize } = options;
      const sandbox = options.sandbox ? sandboxPolicySchema.parse(options.sandbox) : undefined;
      if (sandbox && sandboxExpired(sandbox)) throw new AppError('镜像实例期限必须晚于当前时间');
      const config = createSchema.parse(input);
      if (config.firmware === 'uefi') await requireUefiSupport(config.architecture);
      if (!config.distro || (config.template && config.template !== 'none'))
        throw new AppError('导入镜像需要选择 Linux 发行版，且不能自动安装模板');
      const image = distroInfo(config.distro, config.architecture);
      if (config.memoryMiB < image.minimumMemory || config.diskGiB < image.minimumDisk)
        throw new AppError(
          `${image.name} 至少需要 ${image.minimumMemory} MiB 内存、${image.minimumDisk} GiB 磁盘`,
        );
      if (this.records.size >= 32 || [...this.records.values()].some((vm) => vm.name === config.name))
        throw new AppError('名称已存在或已达到 32 个实例上限', 409);
      const vm: VMRecord = {
        ...config,
        id: randomUUID(),
        createdAt: new Date().toISOString(),
        snapshots: [],
        bootstrapped: false,
        pendingResize: !!pendingResize,
        ...(sandbox ? { sandbox } : {}),
        ...(options.network ? { managedNetwork: z.enum(['isolated', 'nat']).parse(options.network) } : {}),
      };
      if (sandbox && config.forwards.length) throw new AppError('镜像沙箱不允许额外端口转发');
      await options.record?.(vm);
      const destination = this.storagePools.directory(vm.id, vm.storagePoolId || 'default');
      return withStorageLease({ owner: 'core:disk-adoption', taskId: 'disk-adoption:' + vm.id,
        label: 'Publish imported disk', mode: 'write', paths: [disk, destination],
        dynamicTemporary: [destination], buffers: 1024 ** 2, files: 6, signal }, options.storage, async (lease) => {
      lease.assertActive();
      const dir = await this.prepareVmDirectory(vm);
      const output = join(dir, 'disk.qcow2');
      let saved = false;
      try {
        signal?.throwIfAborted();
        const key = createSshKey();
        const seed = seedIso({
          'meta-data': metaData(vm.id, vm.name, key.publicText),
          'user-data':
            vm.distro === 'alpine'
              ? userData(vm.name, key.publicText)
              : cloudUserData(vm.name, key.publicText,
                vm.architecture === 'aarch64' ? '/dev/ttyAMA0' : '/dev/ttyS0'),
          ...(vm.distro === 'alpine' ? {} : { 'network-config': cloudNetwork }),
        });
        await lease.reserveTemporary(output, (await stat(disk)).size);
        await pipeline(
          createReadStream(disk),
          createWriteStream(join(dir, 'disk.qcow2'), { flags: 'wx', mode: 0o600 }),
          { signal },
        );
        await writeFile(join(dir, 'id_rsa'), key.privateText, { mode: 0o600 });
        await writeFile(join(dir, 'seed.iso'), seed);
        signal?.throwIfAborted();
        this.records.set(vm.id, vm);
        await this.save(vm.id);
        saved = true;
        signal?.throwIfAborted();
        await lease.releaseTemporary(output);
        this.emit('change');
        return this.view(vm.id);
      } catch (error) {
        this.records.delete(vm.id);
        if (saved) await this.save(vm.id);
        try { await this.removeVmDirectory(vm); }
        catch (cleanup) { lease.cleanupPending(cleanup); throw cleanup; }
        this.storagePools.unbind(vm.id);
        throw error;
      }
      });
    }));
  }
  // Publish a validated standalone disk and rotate its controller key at first boot.
  async adopt(
    input: unknown,
    disk: string,
    key: string,
    seed: Buffer,
    project?: unknown,
    pendingResize = false,
    projects?: { active: string; projects: { id: string; name: string }[]; configs: Record<string, unknown> },
    migrationOrigin?: VMRecord['migrationOrigin'],
    diskEncryption?: VMRecord['diskEncryption'],
    branchOrigin?: VMRecord['branchOrigin'],
    storage?: StorageLease,
    signal?: AbortSignal,
  ) {
    return this.locked('storage-pools', () => this.locked('create',
    async () => {
      const config = createSchema.parse(input);
      if (migrationOrigin && [...this.records.values()].some((vm) =>
        vm.migrationOrigin?.sourceHostId === migrationOrigin.sourceHostId &&
        vm.migrationOrigin.transferId === migrationOrigin.transferId))
        throw new AppError('此迁移任务已经导入', 409);
      if (config.firmware === 'uefi') await requireUefiSupport(config.architecture);
      if (this.records.size >= 32 || [...this.records.values()].some((v) => v.name === config.name))
        throw new AppError('名称已存在或已达到 32 个实例上限', 409);
      const vm: VMRecord = {
        ...config,
        id: randomUUID(),
        createdAt: new Date().toISOString(),
        snapshots: [],
        bootstrapped: true,
        pendingResize,
        ...(migrationOrigin ? { migrationOrigin } : {}),
        ...(diskEncryption ? { diskEncryption: diskEncryptionSchema.parse(diskEncryption) } : {}),
        ...(branchOrigin ? { branchOrigin } : {}),
      };
      const destination = this.storagePools.directory(vm.id, vm.storagePoolId || 'default');
      return withStorageLease({ owner: 'core:disk-adoption', taskId: 'disk-adoption:' + vm.id,
        label: 'Publish imported disk', mode: 'write', paths: [disk, destination],
        dynamicTemporary: [destination], buffers: 1024 ** 2, files: 6, signal }, storage, async (lease) => {
      lease.assertActive();
      const dir = await this.prepareVmDirectory(vm);
      const output = join(dir, 'disk.qcow2');
      try {
        signal?.throwIfAborted();
        await lease.reserveTemporary(output, (await stat(disk)).size);
        if (branchOrigin) await lease.reserveTemporary(join(dir, 'branch-base.qcow2'), (await stat(disk)).size);
        await copyFile(disk, output);
        if (branchOrigin) await copyFile(disk, join(dir, 'branch-base.qcow2'));
        signal?.throwIfAborted();
        await writeFile(join(dir, 'id_rsa'), key, { mode: 0o600 });
        await writeFile(join(dir, 'seed.iso'), seed);
        await writeFile(join(dir, 'identity.json'), JSON.stringify(createSshKey()), { mode: 0o600 });
        if (projects) {
          await writeFile(
            join(dir, 'projects.json'),
            JSON.stringify({ active: projects.active, projects: projects.projects }, null, 2),
          );
          for (const entry of projects.projects)
            if (projects.configs[entry.id])
              await writeFile(
                join(dir, entry.id === 'default' ? 'project.json' : `project-${entry.id}.json`),
                JSON.stringify(projects.configs[entry.id], null, 2),
              );
        } else if (project) await writeFile(join(dir, 'project.json'), JSON.stringify(project, null, 2));
        this.records.set(vm.id, vm);
        await this.save(vm.id);
        await lease.releaseTemporary(output);
        if (branchOrigin) await lease.releaseTemporary(join(dir, 'branch-base.qcow2'));
        this.emit('change');
        return this.view(vm.id);
      } catch (error) {
        this.records.delete(vm.id);
        try { await this.removeVmDirectory(vm); }
        catch (cleanup) { lease.cleanupPending(cleanup); throw cleanup; }
        this.storagePools.unbind(vm.id);
        throw error;
      }
      });
    }));
  }

  // 在实例停机时保存合并来源。
  // Record the merge origin while the VM is stopped.
  async recordMerge(id: string, origin: NonNullable<VMRecord['mergeOrigin']>) {
    return this.locked(id, async () => {
      const vm = this.get(id);
      this.requireStopped(id);
      vm.mergeOrigin = origin;
      await this.save(id);
      this.emit('change');
      return this.view(id);
    });
  }

  // 阻止新操作，等待在途任务并关闭运行资源。
  // Stop admitting work, await active operations and close runtime resources.
  async close() {
    if (this.closeTask) return this.closeTask;
    this.closing = true;
    for (const controller of this.rescueControllers) controller.abort();
    this.closeTask = (async () => {
      await this.sandboxes.close();
      await this.incidentWrites.catch(() => {});
      // Launch and disk operations admitted before shutdown must settle before
      // taking the final live-process snapshot or releasing their runtime.
      await Promise.allSettled([...this.operations]);
      const stopped = await Promise.allSettled([...this.live].map(([id, live]) =>
        vmLifetime(id, live).barrier(() => this.stopInternal(id, false), true, true)));
      await this.saveQueue.catch(() => {});
      await this.engine.runtime.close();
      this.migrationRuns.clear();
      this.migrationCompletions.clear();
      const failures = stopped.flatMap(result => result.status === 'rejected' ? [result.reason] : []);
      if (failures.length) throw new AppError('实例关闭清理尚未确认', 503, 'VM_CLEANUP_PENDING');
    })();
    return this.closeTask;
  }
}
