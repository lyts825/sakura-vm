/**
 * 模块职责：核对实例磁盘快照与替换副本，写入身份文件，校验存储迁移的目录复制。
 * Module purpose: Checks disk snapshots and replacement backups, writes VM identity files, and verifies storage migration copies.
 */
import { writeFile, rename, rm, readdir, mkdir, lstat } from 'node:fs/promises';
import { createReadStream, createWriteStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import { AppError } from '../../../packages/contracts/src/errors.ts';
import { fileHash } from './local-store.ts';
import { diskReplacementBackups, snapshotTransactionFile, vmDir } from './paths.ts';
import type { Engine } from './runtime.ts';
import { storageGrowth, type StorageLease } from './storage-runtime.ts';

const qcow2Info = z.object({
  format: z.literal('qcow2'),
  'virtual-size': z.number().int().nonnegative().optional(),
  encrypted: z.boolean().optional(),
  'backing-filename': z.string().optional(),
  snapshots: z.array(z.object({
    name: z.string(), 'date-sec': z.number().optional(), 'vm-state-size': z.number().nonnegative(),
  })).optional(),
});

/** Read the snapshot table from the image that owns it, including tags created outside Sakura. */
export async function readQcow2Info(engine: Pick<Engine, 'run'>, disk: string, signal?: AbortSignal) {
  const output = await engine.run('sakura-img', ['info', '-f', 'qcow2', '--output=json', disk], { signal });
  signal?.throwIfAborted();
  return qcow2Info.parse(JSON.parse(output));
}

/** Called under the stopped VM's lock. Conversion copies only the active disk state.
 * Leave a pending capture for its owner to reconcile with the original tag and identity. */
export async function inspectDiskForReplacement(engine: Pick<Engine, 'run'>, id: string, signal?: AbortSignal) {
  const pending = await lstat(snapshotTransactionFile(id)).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
  if (pending)
    throw new AppError('快照操作尚待核对，请先重试原快照或重启服务', 409, 'SNAPSHOT_RECOVERY_PENDING');
  const info = await readQcow2Info(engine, join(vmDir(id), 'disk.qcow2'), signal);
  if (info.snapshots?.length)
    throw new AppError('磁盘含内部快照，请先核对并处理这些快照，再转换磁盘', 409);
  return info;
}

async function diskBackupStat(file: string) {
  const stat = await lstat(file, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
  if (stat && !stat.isFile()) throw new AppError('原磁盘副本必须是普通文件', 409);
  return stat;
}

/** Old conversions could leave the only physical tag on the pre-conversion disk. */
export async function findSnapshotBackup(engine: Pick<Engine, 'run'>, id: string, snapshotId: string) {
  for (const file of Object.values(diskReplacementBackups(id))) {
    if (await diskBackupStat(file)) {
      const info = await readQcow2Info(engine, file);
      if (info.snapshots?.some(tag => tag.name === snapshotId)) return file;
    }
  }
}

/** A failed publication may still have replaced the pathname. During rollback, unlink only an
 * alias of the current disk. After known publication, also allow an inspected, snapshot-free backup. */
export async function removeDiskBackup(engine: Pick<Engine, 'run'>, disk: string, backup: string,
  publication: 'committed' | 'unconfirmed') {
  const saved = await diskBackupStat(backup);
  if (!saved) return true;
  const active = await lstat(disk, { bigint: true });
  if (saved.ino === 0n || saved.ino !== active.ino || saved.dev !== active.dev) {
    if (publication === 'unconfirmed') return false;
    const info = await readQcow2Info(engine, backup);
    if (info.snapshots?.length) return false;
  }
  await rm(backup);
  return true;
}

/**
 * 入口 / Entry: writeIdentityFile.
 * 功能：在写入实例身份文件并验证目录复制中，校验并提交领域状态变更；完成下述调用及状态处理（`vm-storage.ts`）。
 * Purpose: Validates and commits a domain state change in `vm-storage.ts`; the calls and state transitions below complete the operation. Module context: Writes VM identity files and verifies copied directories, refusing links/special files in storage migration.
 * 处理：通过 `writeFile`, `rename`, `rm` 协调依赖；下列分支决定是否继续、返回或拒绝。
 * Processing: Coordinates its dependencies through `writeFile`, `rename`, `rm`; the branches below determine continuation, return or refusal.
 * 输入 / Inputs: file: string; contents: string | Buffer
 * 输出 / Returns: 无显式返回值；异步实现成功时完成 Promise / no explicit value; async implementations resolve on success.
 * 副作用 / Effects: `writeFile`; `rename`; `rm`.
 * 失败 / Failure: 无直接 throw；依赖调用仍可能抛出或拒绝，处理方式见本实现 / no direct throw; dependency calls may throw or reject as handled by this implementation.
 * 收尾：退出 try 区域时始终执行 `await rm(temporary, { force: true });`；这些步骤也适用于异常退出。
 * Finalization: Leaving the try region always executes `await rm(temporary, { force: true });`; these steps also apply to exceptional exits.
 */
export async function writeIdentityFile(file: string, contents: string | Buffer) {
  const temporary = `${file}.tmp`;
  try {
    await writeFile(temporary, contents, { mode: 0o600, flush: true });
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

/**
 * 入口 / Entry: directoryEntries.
 * 功能：在写入实例身份文件并验证目录复制中，执行此领域的具体处理步骤并返回其结果；本入口产生 `found.sort()` 供上层消费（`vm-storage.ts`）。
 * Purpose: Executes the domain-specific processing steps and returns their outcome in `vm-storage.ts`; this entry produces `found.sort()` for its caller. Module context: Writes VM identity files and verifies copied directories, refusing links/special files in storage migration.
 * 处理：通过 `visit`, `found.sort` 协调依赖；下列分支决定是否继续、返回或拒绝。
 * Processing: Coordinates its dependencies through `visit`, `found.sort`; the branches below determine continuation, return or refusal.
 * 输入 / Inputs: root: string
 * 输出 / Returns: Promise<string[]>；结果来自 / values from `found.sort()`.
 * 副作用 / Effects: 此函数体没有直接状态赋值；所委派调用的 I/O 见其提供者契约 / no direct state assignment in this body; delegated I/O follows the provider contract.
 * 失败 / Failure: 无直接 throw；依赖调用仍可能抛出或拒绝，处理方式见本实现 / no direct throw; dependency calls may throw or reject as handled by this implementation.
 */
async function directoryEntries(root: string): Promise<string[]> {
  const found: string[] = [];
  /**
   * 入口 / Entry: directoryEntries.visit.
   * 功能：在写入实例身份文件并验证目录复制中，执行此领域的具体处理步骤并返回其结果；完成下述调用及状态处理（`vm-storage.ts`）。
   * Purpose: Executes the domain-specific processing steps and returns their outcome in `vm-storage.ts`; the calls and state transitions below complete the operation. Module context: Writes VM identity files and verifies copied directories, refusing links/special files in storage migration.
   * 处理：通过 `readdir`, `entry.isDirectory`, `found.push`, `visit` 协调依赖；下列分支决定是否继续、返回或拒绝。
   * Processing: Coordinates its dependencies through `readdir`, `entry.isDirectory`, `found.push`, `visit`; the branches below determine continuation, return or refusal.
   * 分支 / Branches: `entry.isDirectory()`; `entry.isFile()`.
   * 输入 / Inputs: folder: string; prefix: string
   * 输出 / Returns: 无显式返回值；异步实现成功时完成 Promise / no explicit value; async implementations resolve on success.
   * 副作用 / Effects: `found.push`.
   * 拒绝 / Refusals: 异常 / errors `new AppError('实例目录包含无法迁移的链接或特殊文件', 409)`.
   */
  const visit = async (folder: string, prefix: string) => {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const relativePath = prefix + entry.name;
      if (entry.isDirectory()) {
        found.push(relativePath + '/');
        await visit(join(folder, entry.name), relativePath + '/');
      } else if (entry.isFile()) found.push(relativePath);
      else throw new AppError('实例目录包含无法迁移的链接或特殊文件', 409);
    }
  };
  await visit(root, '');
  return found.sort();
}

/**
 * 入口 / Entry: copyDirectoryVerified.
 * 功能：在写入实例身份文件并验证目录复制中，执行此领域的具体处理步骤并返回其结果；完成下述调用及状态处理（`vm-storage.ts`）。
 * Purpose: Executes the domain-specific processing steps and returns their outcome in `vm-storage.ts`; the calls and state transitions below complete the operation. Module context: Writes VM identity files and verifies copied directories, refusing links/special files in storage migration.
 * 处理：通过 `directoryEntries`, `mkdir`, `visit` 协调依赖；下列分支决定是否继续、返回或拒绝。
 * Processing: Coordinates its dependencies through `directoryEntries`, `mkdir`, `visit`; the branches below determine continuation, return or refusal.
 * 输入 / Inputs: source: string; destination: string; signal: AbortSignal optional; progress: (text: string) => void default=() => {}; lease: StorageLease optional
 * 输出 / Returns: 无显式返回值；异步实现成功时完成 Promise / no explicit value; async implementations resolve on success.
 * 副作用 / Effects: `mkdir`.
 * 拒绝 / Refusals: 条件 / conditions `JSON.stringify(before) !== JSON.stringify(await directoryEntries(source)) || JSON.stringify(before) !== JSON.stringify(await …`; 异常 / errors `new AppError('迁移期间实例目录发生变化', 409)`.
 */
export async function copyDirectoryVerified(
  source: string,
  destination: string,
  signal?: AbortSignal,
  progress: (text: string) => void = () => {},
  lease?: StorageLease,
) {
  const before = await directoryEntries(source);
  await mkdir(destination);
  /**
   * 入口 / Entry: copyDirectoryVerified.visit.
   * 功能：在写入实例身份文件并验证目录复制中，执行此领域的具体处理步骤并返回其结果；完成下述调用及状态处理（`vm-storage.ts`）。
   * Purpose: Executes the domain-specific processing steps and returns their outcome in `vm-storage.ts`; the calls and state transitions below complete the operation. Module context: Writes VM identity files and verifies copied directories, refusing links/special files in storage migration.
   * 处理：通过 `readdir`, `signal.throwIfAborted`, `join`, `entry.isDirectory` 协调依赖；下列分支决定是否继续、返回或拒绝。
   * Processing: Coordinates its dependencies through `readdir`, `signal.throwIfAborted`, `join`, `entry.isDirectory`; the branches below determine continuation, return or refusal.
   * 分支 / Branches: `entry.isDirectory()`; `lease`.
   * 输入 / Inputs: folder: string; target: string
   * 输出 / Returns: 无显式返回值；异步实现成功时完成 Promise / no explicit value; async implementations resolve on success.
   * 副作用 / Effects: `mkdir`; `createHash`; `createReadStream`; `createWriteStream`.
   * 拒绝 / Refusals: 条件 / conditions `entry.isFile()`; `checksum.digest('hex') !== destinationHash`; `after.size !== sourceInfo.size || after.mtimeMs !== sourceInfo.mtimeMs`; 异常 / errors `new AppError(`存储池迁移校验失败：${entry.name}`, 409)`; `new AppError(`迁移期间源文件发生变化：${entry.name}`, 409)`.
   */
  const visit = async (folder: string, target: string) => {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      signal?.throwIfAborted();
      const input = join(folder, entry.name),
        output = join(target, entry.name);
      if (entry.isDirectory()) {
        await mkdir(output);
        await visit(input, output);
      } else if (entry.isFile()) {
        const sourceInfo = await lstat(input);
        const checksum = createHash('sha256');
        if (lease) await lease.reserveTemporary(output, sourceInfo.size);
        await pipeline(
          createReadStream(input, { signal }),
          new Transform({
            /**
             * 入口 / Entry: copyDirectoryVerified.transform.
             * 功能：在写入实例身份文件并验证目录复制中，执行此领域的具体处理步骤并返回其结果；完成下述调用及状态处理（`vm-storage.ts`）。
             * Purpose: Executes the domain-specific processing steps and returns their outcome in `vm-storage.ts`; the calls and state transitions below complete the operation. Module context: Writes VM identity files and verifies copied directories, refusing links/special files in storage migration.
             * 处理：通过 `checksum.update`, `callback` 协调依赖；下列分支决定是否继续、返回或拒绝。
             * Processing: Coordinates its dependencies through `checksum.update`, `callback`; the branches below determine continuation, return or refusal.
             * 输入 / Inputs: chunk; _encoding; callback
             * 输出 / Returns: 无显式返回值；异步实现成功时完成 Promise / no explicit value; async implementations resolve on success.
             * 副作用 / Effects: `checksum.update`.
             * 失败 / Failure: 无直接 throw；依赖调用仍可能抛出或拒绝，处理方式见本实现 / no direct throw; dependency calls may throw or reject as handled by this implementation.
             */
            transform(chunk, _encoding, callback) {
              checksum.update(chunk);
              callback(null, chunk);
            },
          }),
          ...(lease ? [storageGrowth(lease, output, sourceInfo.size)] : []),
          createWriteStream(output, { flags: 'wx', mode: sourceInfo.mode & 0o777 }),
          { signal },
        );
        const destinationHash = await fileHash(output, signal);
        if (checksum.digest('hex') !== destinationHash)
          throw new AppError(`存储池迁移校验失败：${entry.name}`, 409);
        const after = await lstat(input);
        if (after.size !== sourceInfo.size || after.mtimeMs !== sourceInfo.mtimeMs)
          throw new AppError(`迁移期间源文件发生变化：${entry.name}`, 409);
        progress(`已校验 ${entry.name}（${after.size} 字节）\n`);
      } else throw new AppError('实例目录包含无法迁移的链接或特殊文件', 409);
    }
  };
  await visit(source, destination);
  if (
    JSON.stringify(before) !== JSON.stringify(await directoryEntries(source)) ||
    JSON.stringify(before) !== JSON.stringify(await directoryEntries(destination))
  )
    throw new AppError('迁移期间实例目录发生变化', 409);
}
