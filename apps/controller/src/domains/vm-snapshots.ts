/**
 * 模块职责：管理磁盘快照及对应身份记录，恢复和编辑前校验快照归属与数量限制。
 * Module purpose: Owns disk snapshots and identity records, validating ownership and count limits before restore or edit.
 */
import { randomUUID } from 'node:crypto';
import { lstat, readFile, readdir, rm, stat } from 'node:fs/promises';
import { z } from 'zod';
import { readStore, writeStore } from '../local-store.ts';
import { basename, join } from 'node:path';
import type { Snapshot, VMRecord, VMView } from '../../../../packages/contracts/src/contracts/vm.ts';
import { AppError, SnapshotRecoveryError } from '../../../../packages/contracts/src/errors.ts';
import { checkedId } from '../../../../packages/contracts/src/paths.ts';
import { encryptedImageOptions, qemuSecretObject } from '../disk-encryption.ts';
import { snapshotTransactionFile, trustedSnapshotFile, vmDir } from '../paths.ts';
import { qmp, qmpSnapshotJob } from '../qmp.ts';
import { readTrustedBootPolicies } from '../trusted-boot-policy.ts';
import type { VmEnginePort, VmLockPort, VmSnapshotStatePort, VmStoragePort } from '../vm-ports.ts';
import { findSnapshotBackup, readQcow2Info, writeIdentityFile } from '../vm-storage.ts';

export const snapshotRecoveryMessage = '快照恢复待处理，请核对实例磁盘和快照记录后重试';
const storedIdentity = z.object({ key: z.string(), seed: z.string(), pending: z.string().optional() }).strict();
const pendingSnapshot = z.object({
  version: z.literal(1), vmId: z.uuid(),
  shot: z.object({
    id: z.uuid().transform(id => id as ReturnType<typeof randomUUID>), name: z.string(), createdAt: z.iso.datetime(), diskGiB: z.number().int(),
    pendingResize: z.boolean(), consistency: z.enum(['offline', 'filesystem', 'vmstate']),
    stateFingerprint: z.string().optional(),
  }).strict(),
  identity: storedIdentity,
  restoreTarget: z.uuid().optional(),
}).strict();
const pendingRestore = z.object({
  version: z.literal(2), operation: z.literal('restore'), vmId: z.uuid(), snapshotId: z.uuid(),
  diskGiB: z.number().int().positive().optional(), pendingResize: z.boolean(),
  identity: storedIdentity, trustedBoot: z.boolean(),
}).strict();
const pendingDelete = z.object({
  version: z.literal(2), operation: z.literal('delete'), vmId: z.uuid(), snapshotId: z.uuid(),
}).strict();
const snapshotTransaction = z.union([pendingSnapshot, pendingRestore, pendingDelete]);
type RecoveredSnapshot = { operation: 'capture'; shot: z.infer<typeof pendingSnapshot>['shot']; restoreTarget?: string } |
  { operation: 'restore' | 'delete'; snapshotId: string };
export type DiskIdentity = { key: string; seed: Buffer; pending?: string };
export type VmSnapshotStorePorts = Pick<VmLockPort, 'locked' | 'requireStopped'> &
  Pick<VmStoragePort, 'withDiskSecret'> & {
    /**
     * 签名 / Signature: VmSnapshotStorePorts.get.
     * 功能：为管理磁盘快照及对应身份记录声明 get 的输入与结果契约，所属容器为 VmSnapshotStorePorts。
     * Purpose: Declares the input/result contract for get in VmSnapshotStorePorts. Module responsibility: Owns disk snapshots and identity records, validating ownership and count limits before restore or edit.
     * 输入 / Inputs: id: string
     * 输出 / Returns: VMRecord.
     * 契约：此声明定义调用形状，本身不执行 I/O；业务验证与副作用由实现方执行。
     * Contract: Defines the call shape and performs no I/O itself; the implementation performs domain validation and effects.
     */
    get(id: string): VMRecord;
    /**
     * 签名 / Signature: VmSnapshotStorePorts.engine.
     * 功能：为管理磁盘快照及对应身份记录声明 engine 的输入与结果契约，所属容器为 VmSnapshotStorePorts。
     * Purpose: Declares the input/result contract for engine in VmSnapshotStorePorts. Module responsibility: Owns disk snapshots and identity records, validating ownership and count limits before restore or edit.
     * 输入 / Inputs: 无显式参数；可使用捕获状态 / no explicit parameters; may use captured state.
     * 输出 / Returns: VmEnginePort['engine'].
     * 契约：此声明定义调用形状，本身不执行 I/O；业务验证与副作用由实现方执行。
     * Contract: Defines the call shape and performs no I/O itself; the implementation performs domain validation and effects.
     */
    engine(): VmEnginePort['engine'];
    /**
     * 签名 / Signature: VmSnapshotStorePorts.trustedBoot.
     * 功能：为管理磁盘快照及对应身份记录声明 trustedBoot 的输入与结果契约，所属容器为 VmSnapshotStorePorts。
     * Purpose: Declares the input/result contract for trustedBoot in VmSnapshotStorePorts. Module responsibility: Owns disk snapshots and identity records, validating ownership and count limits before restore or edit.
     * 输入 / Inputs: 无显式参数；可使用捕获状态 / no explicit parameters; may use captured state.
     * 输出 / Returns: VmSnapshotStatePort | undefined.
     * 契约：此声明定义调用形状，本身不执行 I/O；业务验证与副作用由实现方执行。
     * Contract: Defines the call shape and performs no I/O itself; the implementation performs domain validation and effects.
     */
    trustedBoot(): VmSnapshotStatePort | undefined;
    /**
     * 签名 / Signature: VmSnapshotStorePorts.save.
     * 功能：为管理磁盘快照及对应身份记录声明 save 的输入与结果契约，所属容器为 VmSnapshotStorePorts。
     * Purpose: Declares the input/result contract for save in VmSnapshotStorePorts. Module responsibility: Owns disk snapshots and identity records, validating ownership and count limits before restore or edit.
     * 输入 / Inputs: 无显式参数；可使用捕获状态 / no explicit parameters; may use captured state.
     * 输出 / Returns: Promise<void>.
     * 契约：此声明定义调用形状，本身不执行 I/O；业务验证与副作用由实现方执行。
     * Contract: Defines the call shape and performs no I/O itself; the implementation performs domain validation and effects.
     */
    save(vm: VMRecord): Promise<void>;
    /**
     * 签名 / Signature: VmSnapshotStorePorts.view.
     * 功能：为管理磁盘快照及对应身份记录声明 view 的输入与结果契约，所属容器为 VmSnapshotStorePorts。
     * Purpose: Declares the input/result contract for view in VmSnapshotStorePorts. Module responsibility: Owns disk snapshots and identity records, validating ownership and count limits before restore or edit.
     * 输入 / Inputs: id: string
     * 输出 / Returns: Promise<VMView>.
     * 契约：此声明定义调用形状，本身不执行 I/O；业务验证与副作用由实现方执行。
     * Contract: Defines the call shape and performs no I/O itself; the implementation performs domain validation and effects.
     */
    view(id: string): Promise<VMView>;
    /**
     * 签名 / Signature: VmSnapshotStorePorts.changed.
     * 功能：为管理磁盘快照及对应身份记录声明 changed 的输入与结果契约，所属容器为 VmSnapshotStorePorts。
     * Purpose: Declares the input/result contract for changed in VmSnapshotStorePorts. Module responsibility: Owns disk snapshots and identity records, validating ownership and count limits before restore or edit.
     * 输入 / Inputs: 无显式参数；可使用捕获状态 / no explicit parameters; may use captured state.
     * 输出 / Returns: void.
     * 契约：此声明定义调用形状，本身不执行 I/O；业务验证与副作用由实现方执行。
     * Contract: Defines the call shape and performs no I/O itself; the implementation performs domain validation and effects.
     */
    changed(): void;
  };

/** Owns disk snapshot metadata and controller identity; VM transitions stay with the host. */
export class VmSnapshots {
  /**
   * 入口 / Entry: VmSnapshots.constructor.
   * 功能：建立 VmSnapshots 的管理磁盘快照及对应身份记录上下文，绑定本实例使用的依赖、初始状态及下述字段。
   * Purpose: Constructs the VmSnapshots context for this module's responsibility: Owns disk snapshots and identity records, validating ownership and count limits before restore or edit. Instance dependencies and initial fields are bound below.
   * 输入 / Inputs: ports: VmSnapshotStorePorts
   * 输出 / Returns: 初始化后的实例 / initialized instance.
   * 副作用 / Effects: 此函数体没有直接状态赋值；所委派调用的 I/O 见其提供者契约 / no direct state assignment in this body; delegated I/O follows the provider contract.
   */
  constructor(private readonly ports: VmSnapshotStorePorts) {}
  /**
   * 入口 / Entry: VmSnapshots.snapshotIdentityFile.
   * 功能：在管理磁盘快照及对应身份记录中，读取或核对领域状态并构造调用方可消费的结果；本入口产生 `join(vmDir(id), `.snapshot-${checkedId(snapshotId)}.json`)` 供上层消费（`VmSnapshots`）。
   * Purpose: Reads/verifies domain state and constructs a caller-facing result in `VmSnapshots`; this entry produces `join(vmDir(id), `.snapshot-${checkedId(snapshotId)}.json`)` for its caller. Module context: Owns disk snapshots and identity records, validating ownership and count limits before restore or edit.
   * 处理：通过 `join`, `vmDir`, `checkedId` 协调依赖；下列分支决定是否继续、返回或拒绝。
   * Processing: Coordinates its dependencies through `join`, `vmDir`, `checkedId`; the branches below determine continuation, return or refusal.
   * 输入 / Inputs: id: string; snapshotId: string
   * 输出 / Returns: `join(vmDir(id), `.snapshot-${checkedId(snapshotId)}.json`)`.
   * 副作用 / Effects: 此函数体没有直接状态赋值；所委派调用的 I/O 见其提供者契约 / no direct state assignment in this body; delegated I/O follows the provider contract.
   * 失败 / Failure: 无直接 throw；依赖调用仍可能抛出或拒绝，处理方式见本实现 / no direct throw; dependency calls may throw or reject as handled by this implementation.
   */
  private snapshotIdentityFile(id: string, snapshotId: string) {
    return join(vmDir(id), `.snapshot-${checkedId(snapshotId)}.json`);
  }
  private async diskSnapshots(vm: VMRecord) {
    const info = await readQcow2Info(this.ports.engine(), join(vmDir(vm.id), 'disk.qcow2'));
    return info.snapshots ?? [];
  }

  /** A stale catalogue entry must not create a backup or a permanently unplayable journal. */
  private async requireRestoreTag(vm: VMRecord, snapshotId: string) {
    const disk = join(vmDir(vm.id), 'disk.qcow2');
    const local = await lstat(disk).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return undefined;
    });
    if (!local) {
      // Let the image engine diagnose an unavailable disk before recording any restore intent.
      await this.ports.engine().run('sakura-img', ['info', '-f', 'qcow2', disk]);
      return;
    }
    if (!local.isFile()) throw new AppError('实例磁盘必须是普通文件', 409);
    if (!(await this.diskSnapshots(vm)).some(item => item.name === snapshotId)) {
      await this.checkBackup(vm.id, snapshotId);
      throw new AppError('当前磁盘上没有对应的快照，请核对快照清单和磁盘副本', 409);
    }
  }

  private async publish(vm: VMRecord, shot: Snapshot) {
    const snapshots = [...vm.snapshots, shot];
    await this.ports.save({ ...vm, snapshots });
    vm.snapshots = snapshots;
  }

  /** A missing provider does not make previously captured or current TPM/NVRAM state optional. */
  private async trustedForSnapshot(id: string, snapshotId: string, required = false) {
    const trusted = this.ports.trustedBoot();
    if (trusted) return trusted;
    const dir = vmDir(id);
    const hasState = required || (await Promise.all([
      trustedSnapshotFile(id, snapshotId), join(dir, 'uefi-secure-vars.fd'), join(dir, 'tpm2'),
    ].map(file => lstat(file).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return undefined;
      throw error;
    })))).some(Boolean);
    if (hasState || (await readTrustedBootPolicies())[id]?.enabled)
      throw new SnapshotRecoveryError(snapshotId, 409, '可信启动服务尚未就绪，请等服务恢复后重试快照操作');
    return undefined;
  }

  private async finishTransaction(vm: VMRecord) {
    // Clear only the transient startup diagnostic, preserving unrelated VM errors.
    if (vm.lastError === snapshotRecoveryMessage) {
      const next = { ...vm };
      delete next.lastError;
      await this.ports.save(next);
      delete vm.lastError;
    }
    await rm(snapshotTransactionFile(vm.id), { force: true });
  }

  // Report the completed operation to the caller so a retry does not take a
  // second pre-restore backup or apply the same snapshot twice.
  async recover(vm: VMRecord, running = false, retryTarget?: string): Promise<RecoveredSnapshot | undefined> {
    const file = snapshotTransactionFile(vm.id);
    const raw = await readStore<unknown>(file, () => undefined);
    if (raw === undefined) return;
    const transaction = snapshotTransaction.parse(raw);
    const { vmId } = transaction;
    if (vmId !== vm.id) throw new AppError('快照恢复记录的实例标识不匹配', 409);
    if (transaction.version === 2) {
      const { operation, snapshotId } = transaction;
      if (running)
        throw new SnapshotRecoveryError(snapshotId, 409, '上一次快照操作尚未完成，请停止实例后重试');
      if (transaction.operation === 'delete') {
        // A missing reply cannot tell whether -d ran. Never repeat a destructive
        // command during startup. A surviving tag still owns both identity files.
        try {
          if ((await this.diskSnapshots(vm)).some(item => item.name === snapshotId)) {
            await this.finishTransaction(vm);
            return;
          }
          await this.checkBackup(vm.id, snapshotId);
          await this.finishDeletion(vm, snapshotId);
        } catch (error) {
          if (error instanceof SnapshotRecoveryError) throw error;
          throw new SnapshotRecoveryError(snapshotId, 503, '快照删除待核对 ' + snapshotId + '：' + (error as Error).message);
        }
      } else await this.restorePending(vm, transaction);
      return { operation, snapshotId };
    }
    const { shot, identity, restoreTarget } = transaction;
    // Keep a matching backup journal across repeated failures to write its
    // successor. Only the restore that requested this backup can reuse it.
    const reuseBackup = !!restoreTarget && restoreTarget === retryTarget;
    if (vm.snapshots.some(item => item.id === shot.id)) {
      if (!reuseBackup) await this.finishTransaction(vm);
      return { operation: 'capture', shot, restoreTarget };
    }
    if (running) throw new SnapshotRecoveryError(shot.id, 409, '上一次快照尚待核对，请停止实例后重试');
    const found = (await this.diskSnapshots(vm)).some(item => item.name === shot.id);
    if (found) {
      await writeStore(this.snapshotIdentityFile(vm.id, shot.id), identity);
      await this.publish(vm, shot);
    } else {
      await this.checkBackup(vm.id, shot.id);
      await rm(this.snapshotIdentityFile(vm.id, shot.id), { force: true });
      await rm(trustedSnapshotFile(vm.id, shot.id), { force: true });
    }
    if (!found || !reuseBackup) await this.finishTransaction(vm);
    return found ? { operation: 'capture', shot, restoreTarget } : undefined;
  }

  private async checkBackup(id: string, snapshotId: string) {
    const backup = await findSnapshotBackup(this.ports.engine(), id, snapshotId);
    if (backup) throw new SnapshotRecoveryError(snapshotId, 409,
      `快照 ${snapshotId} 位于原磁盘副本 ${basename(backup)}，请先核对并恢复该副本`, basename(backup));
  }

  private async finishDeletion(vm: VMRecord, snapshotId: string) {
    const snapshots = vm.snapshots.filter(shot => shot.id !== snapshotId);
    if (snapshots.length !== vm.snapshots.length) {
      await this.ports.save({ ...vm, snapshots });
      vm.snapshots = snapshots;
    }
    await rm(this.snapshotIdentityFile(vm.id, snapshotId), { force: true });
    const trusted = this.ports.trustedBoot();
    if (trusted) await trusted.remove(vm.id, snapshotId);
    else await rm(trustedSnapshotFile(vm.id, snapshotId), { force: true });
    await this.finishTransaction(vm);
  }

  /** Reapply the stopped disk's tag and all matching identity state before publishing its catalogue.
   * The journal survives every partial failure, so startup cannot use a mixed disk/identity pair. */
  private async restorePending(vm: VMRecord, transaction: z.infer<typeof pendingRestore>,
    preparedTrusted?: () => Promise<void>) {
    const { snapshotId, identity } = transaction;
    if (!vm.snapshots.some(shot => shot.id === snapshotId))
      throw new SnapshotRecoveryError(snapshotId, 409, '待恢复的快照不在实例清单中，请先核对原始记录');
    const trusted = await this.trustedForSnapshot(vm.id, snapshotId, transaction.trustedBoot);
    try {
      const restoreTrusted = preparedTrusted ?? await trusted?.prepareRestore(vm.id, snapshotId);
      const dir = vmDir(vm.id);
      if (vm.diskEncryption)
        await this.ports.withDiskSecret(vm, (secret) => this.ports.engine().run('sakura-img', [
          'snapshot', '--object', qemuSecretObject(secret), '--image-opts',
          '-a', snapshotId, encryptedImageOptions(join(dir, 'disk.qcow2')),
        ]));
      else await this.ports.engine().run('sakura-img',
        ['snapshot', '-a', snapshotId, join(dir, 'disk.qcow2')]);
      await writeIdentityFile(join(dir, 'id_rsa'), identity.key);
      await writeIdentityFile(join(dir, 'seed.iso'), Buffer.from(identity.seed, 'base64'));
      if (identity.pending !== undefined)
        await writeIdentityFile(join(dir, 'identity.json'), identity.pending);
      else await rm(join(dir, 'identity.json'), { force: true });
      await restoreTrusted?.();
      const candidate = { ...vm, diskGiB: transaction.diskGiB ?? vm.diskGiB,
        pendingResize: transaction.pendingResize };
      delete candidate.lastError;
      await this.ports.save(candidate);
      vm.diskGiB = candidate.diskGiB;
      vm.pendingResize = candidate.pendingResize;
      delete vm.lastError;
      await rm(snapshotTransactionFile(vm.id), { force: true });
    } catch (error) {
      throw new SnapshotRecoveryError(snapshotId, 503, '快照恢复待核对 ' + snapshotId + '：' + (error as Error).message);
    }
  }

  // Older releases left a private identity file after a failed catalogue
  // write. Import only a matching physical tag, preserving unknown tags.
  async recoverLegacy(vm: VMRecord) {
    const dir = vmDir(vm.id);
    const files = await readdir(dir, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    const known = new Set(vm.snapshots.map(shot => shot.id));
    const candidates = files.flatMap(entry => {
      const id = /^\.snapshot-([a-f0-9-]{36})\.json$/.exec(entry.name)?.[1];
      return entry.isFile() && id && z.uuid().safeParse(id).success && !known.has(id) ? [id] : [];
    });
    if (!candidates.length) return;
    const disk = await this.diskSnapshots(vm);
    for (const id of candidates) {
      const physical = disk.find(item => item.name === id);
      if (!physical) continue;
      const file = this.snapshotIdentityFile(vm.id, id);
      try {
        storedIdentity.parse(JSON.parse(await readFile(file, 'utf8')));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
        if (!(error instanceof SyntaxError || error instanceof z.ZodError)) throw error;
        console.warn('历史快照身份文件无效，已保留原文件', vm.id, id);
        continue;
      }
      const created = physical['date-sec'] === undefined ? (await stat(file)).mtime : new Date(physical['date-sec'] * 1000);
      await this.publish(vm, { id, name: '恢复的快照 ' + id.slice(0, 8), createdAt: created.toISOString(),
        ...(physical['vm-state-size'] > 0 ? { consistency: 'vmstate' as const } : {}) });
    }
  }

  /**
   * 入口 / Entry: VmSnapshots.identity.
   * 功能：在管理磁盘快照及对应身份记录中，执行此领域的具体处理步骤并返回其结果；本入口产生 `{ key: identity.key, seed: Buffer.from(identity.seed, 'base64'), pending: identity.pending }` / `{ key, seed, pending }` 供上层消费（`VmSnapshots`）。
   * Purpose: Executes the domain-specific processing steps and returns their outcome in `VmSnapshots`; this entry produces `{ key: identity.key, seed: Buffer.from(identity.seed, 'base64'), pending: identity.pending }` / `{ key, seed, pending }` for its caller. Module context: Owns disk snapshots and identity records, validating ownership and count limits before restore or edit.
   * 处理：通过 `this.ports.get`, `vm.snapshots.some`, `readFile`, `this.snapshotIdentityFile` 协调依赖；下列分支决定是否继续、返回或拒绝。
   * Processing: Coordinates its dependencies through `this.ports.get`, `vm.snapshots.some`, `readFile`, `this.snapshotIdentityFile`; the branches below determine continuation, return or refusal.
   * 输入 / Inputs: id: string; snapshotId: string optional
   * 输出 / Returns: Promise<DiskIdentity>；结果来自 / values from `{ key: identity.key, seed: Buffer.from(identity.seed, 'base64'), pending: identity.pending }`; `{ key, seed, pending }`.
   * 副作用 / Effects: 此函数体没有直接状态赋值；所委派调用的 I/O 见其提供者契约 / no direct state assignment in this body; delegated I/O follows the provider contract.
   * 拒绝 / Refusals: 条件 / conditions `snapshotId`; `!vm.snapshots.some((shot) => shot.id === snapshotId)`; `typeof identity.key !== 'string' || typeof identity.seed !== 'string' || (identity.pending !== undefined && typeof identity.p…`; 异常 / errors `new AppError('快照不存在', 404)`; `new AppError('快照身份数据损坏')`.
   * 失败处理：catch 分支执行 `if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;`，是否吞掉错误或重新拒绝由这些语句决定。
   * Failure handling: Catch paths execute `if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;`; these statements determine whether a failure is absorbed or rejected again.
   */
  async identity(id: string, snapshotId?: string): Promise<DiskIdentity> {
    const vm = this.ports.get(id);
    if (snapshotId) {
      if (!vm.snapshots.some((shot) => shot.id === snapshotId)) throw new AppError('快照不存在', 404);
      try {
        const identity = JSON.parse(await readFile(this.snapshotIdentityFile(id, snapshotId), 'utf8'));
        if (
          typeof identity.key !== 'string' ||
          typeof identity.seed !== 'string' ||
          (identity.pending !== undefined && typeof identity.pending !== 'string')
        )
          throw new AppError('快照身份数据损坏');
        return { key: identity.key, seed: Buffer.from(identity.seed, 'base64'), pending: identity.pending };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        // Older snapshots predate identity metadata and retain their current key.
      }
    }
    const dir = vmDir(id);
    const [key, seed, pending] = await Promise.all([
      readFile(join(dir, 'id_rsa'), 'utf8'),
      readFile(join(dir, 'seed.iso')),
      readFile(join(dir, 'identity.json'), 'utf8').catch((error) => {
        if (error.code !== 'ENOENT') throw error;
        return undefined;
      }),
    ]);
    return { key, seed, pending };
  }
  /**
   * 入口 / Entry: VmSnapshots.snapshotIdentity.
   * 功能：从当前输入或状态计算 `{ key, seed }`，供调用方后续验证或使用。
   * Purpose: Computes `{ key, seed }` from current inputs/state for the caller to validate or consume.
   * 输入 / Inputs: id: string; snapshotId: string optional
   * 输出 / Returns: Promise<{ key: string; seed: Buffer }>；结果来自 / values from `{ key, seed }`.
   * 副作用 / Effects: 此函数体没有直接状态赋值；所委派调用的 I/O 见其提供者契约 / no direct state assignment in this body; delegated I/O follows the provider contract.
   * 失败 / Failure: 无直接 throw；依赖调用仍可能抛出或拒绝，处理方式见本实现 / no direct throw; dependency calls may throw or reject as handled by this implementation.
   */
  async snapshotIdentity(id: string, snapshotId?: string): Promise<{ key: string; seed: Buffer }> {
    const { key, seed } = await this.identity(id, snapshotId);
    return { key, seed };
  }
  /** 持久记录身份和磁盘标签，清单发布完成后才撤销恢复记录。
   * Journal the identity and tag before capture. Retire it only after catalogue publication. */
  async capture(vm: VMRecord, name: string, onlinePort?: number,
    stateFingerprint?: string, restoreTarget?: string) {
    const completed = await this.recover(vm, onlinePort !== undefined);
    const recovered = completed?.operation === 'capture' && completed.restoreTarget === restoreTarget ? completed.shot : undefined;
    if (recovered && recovered.name === name && recovered.consistency ===
        (stateFingerprint ? 'vmstate' : onlinePort === undefined ? 'offline' : 'filesystem')) return recovered;
    if (vm.snapshots.length >= 20) throw new AppError('最多保留 20 个磁盘快照');
    const shot = {
      id: randomUUID(),
      name,
      createdAt: new Date().toISOString(),
      diskGiB: vm.diskGiB,
      pendingResize: !!vm.pendingResize,
      consistency: stateFingerprint ? 'vmstate' as const :
        onlinePort === undefined ? 'offline' as const : 'filesystem' as const,
      ...(stateFingerprint ? { stateFingerprint } : {}),
    };
    const identity = await this.identity(vm.id);
    const trusted = await this.trustedForSnapshot(vm.id, shot.id);
    const journal = snapshotTransactionFile(vm.id);
    const savedIdentity = { ...identity, seed: identity.seed.toString('base64') };
    await writeStore(journal, { version: 1, vmId: vm.id, shot, identity: savedIdentity, restoreTarget });
    try {
      if (onlinePort === undefined)
        await trusted?.capture(vm.id, shot.id);
      else await trusted?.ensureOnlineAllowed(vm.id);
      if (onlinePort === undefined) {
        if (vm.diskEncryption)
          await this.ports.withDiskSecret(vm, (secret) => this.ports.engine().run('sakura-img', [
            'snapshot', '--object', qemuSecretObject(secret), '--image-opts',
            '-c', shot.id, encryptedImageOptions(join(vmDir(vm.id), 'disk.qcow2')),
          ]));
        else await this.ports.engine().run('sakura-img',
          ['snapshot', '-c', shot.id, join(vmDir(vm.id), 'disk.qcow2')]);
      }
      else if (stateFingerprint)
        await qmpSnapshotJob(onlinePort, 'snapshot-save', shot.id);
      else
        await qmp(onlinePort, 'blockdev-snapshot-internal-sync',
          { device: 'sakura-disk', name: shot.id }, 30000);
      await writeStore(this.snapshotIdentityFile(vm.id, shot.id), savedIdentity);
      await this.publish(vm, shot);
      // A pre-restore backup keeps its target until the restore journal replaces it.
      if (!restoreTarget) await rm(journal, { force: true });
    } catch (error) {
      throw new SnapshotRecoveryError(shot.id, 503, '快照待核对 ' + shot.id + '：' + (error as Error).message);
    }
    return shot;
  }
  /**
   * 入口 / Entry: VmSnapshots.snapshot.
   * 功能：把本层请求转交 `this.ports.locked`，沿用该实现的结果与失败路径。
   * Purpose: Delegates this request to `this.ports.locked` and propagates the provider result or rejection.
   * 输入 / Inputs: id: string; name: string
   * 输出 / Returns: `this.ports.locked(id, async () => { const vm = this.ports.get(id); this.ports.requireStopped(id); if (vm.snapshots.length >= …`.
   * 副作用 / Effects: 此函数体没有直接状态赋值；所委派调用的 I/O 见其提供者契约 / no direct state assignment in this body; delegated I/O follows the provider contract.
   * 失败 / Failure: 无直接 throw；依赖调用仍可能抛出或拒绝，处理方式见本实现 / no direct throw; dependency calls may throw or reject as handled by this implementation.
   */
  async snapshot(id: string, name: string) {
    /**
     * 入口 / Entry: VmSnapshots.snapshot.callback@112.
     * 功能：处理传入串行或作用域入口的状态分支，返回值由该入口按自身契约消费（this.ports.locked）。
     * Purpose: Processes the state branch supplied to a serialized/scoped entry, whose own contract determines consumption of its return value (this.ports.locked).
     * 输入 / Inputs: 无显式参数；可使用捕获状态 / no explicit parameters; may use captured state.
     * 输出 / Returns: `this.capture(vm, name)`.
     * 副作用 / Effects: 此函数体没有直接状态赋值；所委派调用的 I/O 见其提供者契约 / no direct state assignment in this body; delegated I/O follows the provider contract.
     * 拒绝 / Refusals: 条件 / conditions `vm.snapshots.length >= 20`; 异常 / errors `new AppError('最多保留 20 个磁盘快照')`.
     */
    return this.ports.locked(id, async () => {
      const vm = this.ports.get(id);
      this.ports.requireStopped(id);
      return this.capture(vm, name);
    });
  }
  /**
   * 入口 / Entry: VmSnapshots.restore.
   * 功能：把本层请求转交 `this.ports.locked`，沿用该实现的结果与失败路径。
   * Purpose: Delegates this request to `this.ports.locked` and propagates the provider result or rejection.
   * 输入 / Inputs: id: string; snapshotId: string; backup: default=false
   * 输出 / Returns: `this.ports.locked(id, async () => { const vm = this.ports.get(id); this.ports.requireStopped(id); const selected = vm.snapsho…`.
   * 副作用 / Effects: 此函数体没有直接状态赋值；所委派调用的 I/O 见其提供者契约 / no direct state assignment in this body; delegated I/O follows the provider contract.
   * 失败 / Failure: 无直接 throw；依赖调用仍可能抛出或拒绝，处理方式见本实现 / no direct throw; dependency calls may throw or reject as handled by this implementation.
   */
  async restore(id: string, snapshotId: string, backup = false) {
    /**
     * 入口 / Entry: VmSnapshots.restore.callback@120.
     * 功能：处理传入串行或作用域入口的状态分支，返回值由该入口按自身契约消费（this.ports.locked）。
     * Purpose: Processes the state branch supplied to a serialized/scoped entry, whose own contract determines consumption of its return value (this.ports.locked).
     * 输入 / Inputs: 无显式参数；可使用捕获状态 / no explicit parameters; may use captured state.
     * 输出 / Returns: `this.ports.view(id)`.
     * 副作用 / Effects: `writeIdentityFile`; `rm`; `this.ports.save`; 更新 / updates `vm.diskGiB`, `vm.pendingResize`.
     * 拒绝 / Refusals: 条件 / conditions `!selected`; `selected.consistency === 'vmstate'`; `backup`; 异常 / errors `new AppError('快照不存在', 404)`; `new AppError('此快照包含 RAM 状态，请启动实例并使用整机状态恢复', 409)`.
     */
    return this.ports.locked(id, async () => {
      const vm = this.ports.get(id);
      this.ports.requireStopped(id);
      const recovered = await this.recover(vm, false, backup ? snapshotId : undefined);
      if (recovered?.operation === 'restore' && recovered.snapshotId === snapshotId) return this.ports.view(id);
      const selected = vm.snapshots.find((s) => s.id === snapshotId);
      if (!selected) throw new AppError('快照不存在', 404);
      if (selected.consistency === 'vmstate')
        throw new AppError('此快照包含 RAM 状态，请启动实例并使用整机状态恢复', 409);
      const identity = await this.identity(id, snapshotId);
      const trusted = await this.trustedForSnapshot(id, snapshotId);
      const restoreTrusted = await trusted?.prepareRestore(id, snapshotId);
      await this.requireRestoreTag(vm, snapshotId);
      if (backup && !(recovered?.operation === 'capture' && recovered.restoreTarget === snapshotId)) {
        if (vm.snapshots.length >= 20) throw new AppError('请先删除一个旧快照，为恢复前备份留出位置');
        await this.capture(vm, '恢复前自动备份', undefined, undefined, snapshotId);
      }
      const transaction: z.infer<typeof pendingRestore> = { version: 2, operation: 'restore', vmId: id,
        snapshotId, diskGiB: selected.diskGiB, pendingResize: !!selected.pendingResize,
        identity: { ...identity, seed: identity.seed.toString('base64') }, trustedBoot: !!trusted };
      await writeStore(snapshotTransactionFile(id), transaction);
      await this.restorePending(vm, transaction, restoreTrusted);
      return this.ports.view(id);
    });
  }
  /**
   * 入口 / Entry: VmSnapshots.editSnapshot.
   * 功能：把本层请求转交 `this.ports.locked`，沿用该实现的结果与失败路径。
   * Purpose: Delegates this request to `this.ports.locked` and propagates the provider result or rejection.
   * 输入 / Inputs: id: string; snapshotId: string; patch: { name: string; note: string } | null
   * 输出 / Returns: `this.ports.locked(id, async () => { this.ports.requireStopped(id); const vm = this.ports.get(id); const shot = vm.snapshots.f…`.
   * 副作用 / Effects: 此函数体没有直接状态赋值；所委派调用的 I/O 见其提供者契约 / no direct state assignment in this body; delegated I/O follows the provider contract.
   * 失败 / Failure: 无直接 throw；依赖调用仍可能抛出或拒绝，处理方式见本实现 / no direct throw; dependency calls may throw or reject as handled by this implementation.
   */
  async editSnapshot(id: string, snapshotId: string, patch: { name: string; note: string } | null) {
    /**
     * 入口 / Entry: VmSnapshots.editSnapshot.callback@156.
     * 功能：处理传入串行或作用域入口的状态分支，返回值由该入口按自身契约消费（this.ports.locked）。
     * Purpose: Processes the state branch supplied to a serialized/scoped entry, whose own contract determines consumption of its return value (this.ports.locked).
     * 输入 / Inputs: 无显式参数；可使用捕获状态 / no explicit parameters; may use captured state.
     * 输出 / Returns: `this.ports.view(id)`.
     * 副作用 / Effects: `rm`; `this.ports.save`; 更新 / updates `vm.snapshots`.
     * 拒绝 / Refusals: 条件 / conditions `!shot`; 异常 / errors `new AppError('快照不存在', 404)`.
     */
    return this.ports.locked(id, async () => {
      this.ports.requireStopped(id);
      const vm = this.ports.get(id);
      const recovered = await this.recover(vm);
      if (!patch && recovered?.operation === 'delete' && recovered.snapshotId === snapshotId) {
        this.ports.changed();
        return this.ports.view(id);
      }
      const shot = vm.snapshots.find((s) => s.id === snapshotId);
      if (!shot) throw new AppError('快照不存在', 404);
      if (patch) {
        const snapshots = vm.snapshots.map(item => item === shot ? { ...item, ...patch } : item);
        await this.ports.save({ ...vm, snapshots });
        vm.snapshots = snapshots;
      } else {
        await writeStore(snapshotTransactionFile(id), { version: 2, operation: 'delete', vmId: id, snapshotId });
        try {
          if (vm.diskEncryption)
            await this.ports.withDiskSecret(vm, (secret) => this.ports.engine().run('sakura-img', [
              'snapshot', '--object', qemuSecretObject(secret), '--image-opts',
              '-d', shot.id, encryptedImageOptions(join(vmDir(id), 'disk.qcow2')),
            ]));
          else await this.ports.engine().run('sakura-img',
            ['snapshot', '-d', shot.id, join(vmDir(id), 'disk.qcow2')]);
          await this.finishDeletion(vm, snapshotId);
        } catch (error) {
          throw new SnapshotRecoveryError(snapshotId, 503, '快照删除待核对 ' + snapshotId + '：' + (error as Error).message);
        }
      }
      this.ports.changed();
      return this.ports.view(id);
    });
  }
}
