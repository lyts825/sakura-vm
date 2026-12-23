/** 清单写入成功后才能移动或清理实例目录。
 * The catalogue is the commit point. No instance files move while the VM is still registered. */
import { randomUUID } from 'node:crypto';
import { lstat, readdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { MigrationFingerprint, VMRecord } from '../../../../packages/contracts/src/contracts/vm.ts';
import { AppError } from '../../../../packages/contracts/src/errors.ts';
import { checkedId } from '../../../../packages/contracts/src/paths.ts';
import { readCommittedStore, regularDirectory, writeStore } from '../local-store.ts';
import { DATA } from '../paths.ts';
import type { StoragePools } from '../storage-pools.ts';
import type { VmLockPort } from '../vm-ports.ts';

const deletion = z.object({
  version: z.literal(1),
  vmId: z.uuid(),
  poolId: z.string().regex(/^(default|[0-9a-f]{16})$/),
  transaction: z.uuid(),
  directory: z.string().regex(/^\d+:\d+:-?\d+$/),
}).strict();
type Deletion = z.infer<typeof deletion>;
type Ports = Pick<VmLockPort, 'locked' | 'requireStopped'> & {
  pools: Pick<StoragePools, 'directory' | 'ensure' | 'hasPendingCleanup'>;
  records: ReadonlyMap<string, VMRecord>;
  get(id: string): VMRecord;
  fingerprint(id: string): Promise<MigrationFingerprint>;
  commit(vm: VMRecord, allowIncident: boolean): Promise<void>;
};

const journal = (id: string) => join(DATA, '.vm-delete-' + checkedId(id) + '.json');

// 只把路径不存在视为缺失，保留目录身份所需的整数精度。
// Treat only a missing path as absent and keep full filesystem ID precision.
async function inspect(path: string) {
  return lstat(path, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
}

// 以设备号、文件号和创建时间识别原目录，拒绝链接。
// Identify a directory by device, inode and birth time and reject links.
async function identity(path: string) {
  const entry = await inspect(path);
  if (!entry) return;
  if (!entry.isDirectory() || entry.isSymbolicLink() || !entry.ino)
    throw new AppError('无法核对待删除的实例目录', 409);
  return [entry.dev, entry.ino, entry.birthtimeNs].join(':');
}

// 检查普通文件、记录格式和实例标识后返回删除意图。
// Read a deletion intent only from a regular file matching the requested VM.
async function readDeletion(id: string) {
  const file = journal(id);
  const info = await inspect(file);
  if (!info) return;
  if (!info.isFile() || info.isSymbolicLink()) throw new AppError('实例删除记录不是普通文件', 409);
  const entry = deletion.parse(await readCommittedStore(file, () => undefined));
  if (entry.vmId !== id) throw new AppError('实例删除记录与原实例不匹配', 409);
  return entry;
}

export class VmDeletion {
  // 通过注入的锁、清单和存储池操作协调删除。
  // Coordinate removal through the supplied lock, catalogue and pool operations.
  constructor(private readonly ports: Ports) {}

  // 要求目录恰好是指定存储池下该实例的直接子目录。
  // Require the exact VM directory immediately below the selected pool.
  private async directory(id: string, poolId: string) {
    const root = await this.ports.pools.ensure(poolId);
    const dir = this.ports.pools.directory(id, poolId);
    if (dir !== join(root, checkedId(id))) throw new AppError('实例目录超出存储池', 409);
    return { root, dir };
  }

  // 清单仍有实例时撤销删除意图，否则只清理身份匹配的原目录。
  // Cancel an uncommitted intent or retire only the original directory after commit.
  private async finish(entry: Deletion) {
    const { vmId, poolId, transaction, directory } = entry;
    if (!this.ports.records.has(vmId)) {
      const { root, dir } = await this.directory(vmId, poolId);
      const retired = join(root, '.deleted-' + checkedId(transaction));
      // Never recurse into a new directory occupying the old name after interruption.
      if (!await identity(retired)) {
        const current = await identity(dir);
        if (current && current !== directory) throw new AppError('原实例目录已变化，保留待核对记录', 409);
        if (current) await rename(dir, retired);
      }
      const staged = await identity(retired);
      if (staged) {
        if (staged !== directory) throw new AppError('待清理目录身份已变化', 409);
        await regularDirectory(retired);
        await rm(retired, { recursive: true, force: true, maxRetries: 3 });
      }
    }
    if ((await readDeletion(vmId))?.transaction === transaction) await rm(journal(vmId));
  }

  // Only a successfully read catalogue can establish that deletion committed.
  // 逐条恢复已知格式的意图，无法确认时保留原记录。
  // Resume known intents independently and retain inconclusive records.
  async recover() {
    for (const name of await readdir(DATA)) {
      const id = /^\.vm-delete-([a-f0-9-]{36})\.json$/.exec(name)?.[1];
      if (!id) continue;
      try {
        const entry = await readDeletion(id);
        if (entry) await this.finish(entry);
      } catch (error) {
        console.warn('实例删除记录仍待核对，已保留', id, (error as Error).message);
      }
    }
  }

  // 持有存储池和实例锁时复核迁移来源，依次保存意图、提交清单、清理目录。
  // Recheck the source under both locks, persist intent, commit the catalogue and retire files.
  remove(id: string, allowIncident: boolean, expected?: MigrationFingerprint) {
    return this.ports.locked('storage-pools', () => this.ports.locked(id, async () => {
      const vm = this.ports.get(id);
      this.ports.requireStopped(id);
      if (this.ports.pools.hasPendingCleanup(id))
        throw new AppError('请先清理存储池迁移的旧副本，再删除实例', 409);
      if (vm.haWitnessEnrollment)
        throw new AppError('请先在故障接管策略中撤销见证登记，再删除实例', 409, 'HA_WITNESS_ENROLLED');
      if (expected) {
        const current = await this.ports.fingerprint(id);
        if (current.recordHash !== expected.recordHash || current.diskSize !== expected.diskSize ||
            current.diskMtimeMs !== expected.diskMtimeMs)
          throw new AppError('源实例在迁移后已变化，保留源实例，请重新预览', 409);
      }
      const previous = await readDeletion(id);
      if (previous) await this.finish(previous);
      const poolId = vm.storagePoolId || 'default';
      const { dir } = await this.directory(id, poolId);
      const directory = await identity(dir);
      // A historical record may already have no directory. Remove just that record.
      if (!directory) return this.ports.commit(vm, allowIncident);
      const entry = deletion.parse({ version: 1, vmId: id, poolId, transaction: randomUUID(), directory });
      await writeStore(journal(id), entry);
      try {
        await this.ports.commit(vm, allowIncident);
      } finally {
        // Failed commits retain the registered VM. Failed cleanup after commit is retried on startup.
        await this.finish(entry).catch(error => console.warn('实例删除收尾待重试', id, error.message));
      }
    }, allowIncident));
  }
}
