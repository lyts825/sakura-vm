/** Disk checks for a stopped HA replica; callers retain its VM lock through use. */
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { AppError } from '../../../packages/contracts/src/errors.ts';
import { haReplicaActivationSchema, type VMRecord } from '../../../packages/contracts/src/contracts/vm.ts';
import { fileHash, regularDirectory } from './local-store.ts';
import { encryptedImageOptions, qemuSecretObject } from './disk-encryption.ts';
import { vmDir } from './paths.ts';
import type { VmEnginePort, VmStoragePort } from './vm-ports.ts';
import { storageRuntime } from './storage-runtime.ts';

export function replicaWriteAuthorized(vm: VMRecord) {
  const origin = vm.migrationOrigin;
  if (vm.haReplicaActivation) {
    const activation = haReplicaActivationSchema.parse(vm.haReplicaActivation);
    if (!origin || activation.remoteVmId !== vm.id ||
        activation.sourceHostId !== origin.sourceHostId ||
        activation.transferId !== origin.transferId ||
        activation.sourceVmId !== origin.sourceVmId ||
        activation.snapshotId !== origin.snapshotId || activation.sha256 !== origin.diskSha256)
      throw new AppError('故障副本接管记录与导入身份不一致', 409);
    return true;
  }
  // Legacy imports never copy lastUsedAt. For snapshot replicas, startInternal
  // writes it only after authenticated HA admission, before the guest may write.
  return !!origin?.snapshotId && !!vm.lastUsedAt &&
    Number.isFinite(Date.parse(vm.lastUsedAt)) && Date.parse(vm.lastUsedAt) >= Date.parse(vm.createdAt);
}

export async function verifyReplicaDisk(vm: VMRecord,
  machines: VmEnginePort & Pick<VmStoragePort, 'withDiskSecret'>, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const authorized = replicaWriteAuthorized(vm);
  const digest = authorized ? undefined : vm.migrationOrigin?.diskSha256;
  if (!authorized && !digest)
    throw new AppError('故障副本缺少首次接管磁盘校验值', 409);
  const directory = vmDir(vm.id), file = join(directory, 'disk.qcow2');
  await regularDirectory(directory);
  await storageRuntime.run({ owner: 'core:ha-replica-verification', taskId: vm.id,
    label: 'Verify stopped HA replica disk', paths: [file], mode: 'read',
    buffers: 64 * 1024, files: 1, signal }, async () => {
    const before = await lstat(file);
    if (!before.isFile() || before.isSymbolicLink())
      throw new AppError('故障副本磁盘不是普通文件', 409);
    if (digest && await fileHash(file, signal) !== digest)
      throw new AppError('故障副本磁盘与首次导入校验值不一致', 409);
    // Authorized recovery keeps guest writes, but still requires a usable,
    // self-contained QCOW2 with the recorded encryption mode.
    const info = JSON.parse(await machines.engine.run('sakura-img', ['info', '-f', 'qcow2', '--output=json', file],
      { signal, timeoutMs: 60_000 }));
    if (info.format !== 'qcow2' || !Number.isSafeInteger(info['virtual-size']) || info['virtual-size'] < 1 ||
        info['backing-filename'] || info['format-specific']?.data?.['data-file'] ||
        !!info.encrypted !== !!vm.diskEncryption)
      throw new AppError('故障副本磁盘格式、依赖或加密状态无效', 409);
    if (vm.diskEncryption)
      await machines.withDiskSecret(vm, secret => machines.engine.run('sakura-img',
        ['check', '--object', qemuSecretObject(secret), '--image-opts', encryptedImageOptions(file)],
        { signal, timeoutMs: 120_000 }));
    else await machines.engine.run('sakura-img', ['check', '-f', 'qcow2', file],
      { signal, timeoutMs: 120_000 });
    const after = await lstat(file);
    if (!after.isFile() || after.isSymbolicLink() || before.dev !== after.dev || before.ino !== after.ino ||
        before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs)
      throw new AppError('故障副本磁盘在核验期间变化', 409);
    signal?.throwIfAborted();
  });
}
