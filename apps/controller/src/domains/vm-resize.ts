/** 磁盘扩容不可逆，必须先核对原盘才能继续修改。
 * Disk growth is irreversible. Reconcile the original disk before admitting further changes. */
import { lstat, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { Snapshot, VMRecord, VMView } from '../../../../packages/contracts/src/contracts/vm.ts';
import { AppError } from '../../../../packages/contracts/src/errors.ts';
import { encryptedImageOptions, qemuSecretObject } from '../disk-encryption.ts';
import { readStore, regularDirectory, writeStore } from '../local-store.ts';
import { vmDir } from '../paths.ts';
import type { Engine } from '../runtime.ts';
import type { VmLockPort, VmStoragePort } from '../vm-ports.ts';
import { readQcow2Info } from '../vm-storage.ts';

const capacity = z.number().int().min(2).max(128);
const resizeRecord = z.object({
  version: z.literal(1),
  vmId: z.uuid(),
  createdAt: z.string(),
  snapshotId: z.uuid(),
  from: capacity,
  to: capacity,
}).strict().refine(record => record.to > record.from);
const journal = (id: string) => join(vmDir(id), '.disk-resize.pending.json');
const disk = (id: string) => join(vmDir(id), 'disk.qcow2');
export const resizeRecoveryMessage = '磁盘扩容结果待核对，请检查磁盘和扩容前快照后重试';

type Ports = Pick<VmLockPort, 'locked' | 'requireStopped' | 'requireUnlocked'> &
  Pick<VmStoragePort, 'withDiskSecret'> & {
    engine(): Pick<Engine, 'run'>;
    get(id: string): VMRecord;
    view(id: string): Promise<VMView>;
    requireMutable(vm: VMRecord): void;
    check(): Promise<void>;
    backup(vm: VMRecord): Promise<Snapshot>;
    save(vm: VMRecord): Promise<void>;
    changed(): void;
  };

export class VmResize {
  private readonly pending = new Set<string>();

  // 通过实例服务执行快照、磁盘命令和清单提交。
  // Delegate snapshot, disk and catalogue operations to the VM service.
  constructor(private readonly ports: Ports) {}

  // 返回当前实例是否需要先恢复，再接受下一项操作。
  // Report whether this VM needs reconciliation before another operation.
  needsRecovery(id: string) { return this.pending.has(id); }

  // 先保存目标容量和客户机扩展状态，再更新共享实例对象。
  // Persist capacity and guest growth state before changing the shared record.
  private async publish(vm: VMRecord, diskGiB: number, pendingResize: boolean) {
    await this.ports.save({ ...vm, diskGiB, pendingResize });
    vm.diskGiB = diskGiB;
    vm.pendingResize = pendingResize;
  }

  // 删除恢复文件成功后才允许后续操作跳过核对。
  // Clear the recovery flag only after removing the journal.
  private async finish(id: string) {
    await rm(journal(id), { force: true });
    this.pending.delete(id);
  }

  // 核对原快照和真实容量以恢复清单，绝不重放扩容命令。
  // Use the original snapshot and observed capacity to recover without repeating resize.
  async recover(vm: VMRecord) {
    const { id } = vm;
    const file = journal(id);
    try {
      const entry = await lstat(file).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
        return undefined;
      });
      if (!entry && !this.pending.has(id)) return;
      if (!entry?.isFile() || entry.isSymbolicLink()) throw new Error('扩容记录不可用');
      await regularDirectory(vmDir(id));
      const tx = resizeRecord.parse(await readStore(file, () => undefined));
      if (tx.vmId !== id || tx.createdAt !== vm.createdAt ||
          (vm.diskGiB !== tx.from && vm.diskGiB !== tx.to) ||
          !vm.snapshots.some(shot => shot.id === tx.snapshotId && shot.diskGiB === tx.from) ||
          !(await lstat(disk(id))).isFile())
        throw new Error('扩容记录与实例不匹配');
      const info = await readQcow2Info(this.ports.engine(), disk(id));
      if (!!info.encrypted !== !!vm.diskEncryption || !info.snapshots?.some(tag => tag.name === tx.snapshotId))
        throw new Error('原磁盘或扩容前快照不匹配');
      if (info['virtual-size'] === tx.to * 2 ** 30) {
        if (vm.diskGiB !== tx.to || !vm.pendingResize) await this.publish(vm, tx.to, true);
      } else if (vm.diskGiB !== tx.from || info['virtual-size'] !== tx.from * 2 ** 30) {
        throw new Error('实际容量与扩容前后记录均不一致');
      }
      await this.finish(id);
    } catch (error) {
      this.pending.add(id);
      console.warn('磁盘扩容恢复待处理', id, error instanceof z.ZodError ? '扩容记录格式错误' : (error as Error).message);
      throw new AppError(resizeRecoveryMessage, 503, 'DISK_RESIZE_RECOVERY_PENDING');
    }
  }

  // 在实例锁内备份原盘并记录目标，未确认结果留待下次核对。
  // Back up and record the target under lock and retain uncertain outcomes for reconciliation.
  async resize(id: string, target: number, signal?: AbortSignal) {
    if (!capacity.safeParse(target).success) throw new AppError('磁盘容量必须是 2–128 GiB 的整数');
    const retry = this.pending.has(id);
    return this.ports.locked(id, async () => {
      const vm = this.ports.get(id);
      this.ports.requireMutable(vm);
      this.ports.requireStopped(id);
      signal?.throwIfAborted();
      if (retry && target === vm.diskGiB && vm.pendingResize) return this.ports.view(id);
      if (target <= vm.diskGiB) throw new AppError('仅支持扩容，目标容量必须大于当前容量');
      if (vm.snapshots.length >= 20) throw new AppError('请先删除一个快照，为扩容前备份留出位置');

      // Snapshots predating resize support always inherited the original capacity.
      const from = vm.diskGiB;
      for (const shot of vm.snapshots) shot.diskGiB ??= from;
      const backup = await this.ports.backup(vm);
      if (from !== vm.diskGiB || backup.diskGiB !== from)
        throw new AppError('磁盘容量已变化，请重新确认扩容目标', 409);
      signal?.throwIfAborted();
      const tx = resizeRecord.parse({ version: 1, vmId: id, createdAt: vm.createdAt,
        snapshotId: backup.id, from, to: target });
      await writeStore(journal(id), tx);
      const resize = async (args: string[]) => {
        await this.ports.check();
        this.ports.requireUnlocked(id);
        signal?.throwIfAborted();
        await this.ports.engine().run('sakura-img', ['resize', ...args, target + 'G']);
      };
      try {
        if (vm.diskEncryption)
          await this.ports.withDiskSecret(vm, file => resize([
            '--object', qemuSecretObject(file), '--image-opts', encryptedImageOptions(disk(id)),
          ]));
        else await resize(['-f', 'qcow2', disk(id)]);
        await this.publish(vm, target, true);
      } catch (error) {
        this.pending.add(id);
        throw error;
      }
      await this.finish(id).catch(error => {
        this.pending.add(id);
        console.warn('磁盘扩容收尾待重试', id, error.message);
      });
      this.ports.changed();
      return this.ports.view(id);
    });
  }

  // 客户机完成扩展后持久清除待办标志。
  // Persist completion of guest filesystem growth.
  complete(id: string) {
    return this.ports.locked(id, async () => {
      const vm = this.ports.get(id);
      await this.publish(vm, vm.diskGiB, false);
      this.ports.changed();
    });
  }
}
