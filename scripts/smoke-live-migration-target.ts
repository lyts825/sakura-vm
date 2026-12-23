/** 烟雾验收：验证生产接收器创建真实暂停目标、限制 QMP 并安全中止移除。
 * Smoke acceptance for real paused targets, constrained QMP and safe aborted-target removal by the production receiver. */
const peerHandlers = new WeakMap<InstanceType<typeof HostPeers>, import('../apps/controller/src/host-peers.ts').HostPeerDependencies>();
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { createSshKey, seedIso } from '../apps/controller/src/seed.ts';

const root = await mkdtemp(join(tmpdir(), 'sakura-live-target-smoke-'));
process.env.SAKURA_DATA_DIR = root;
process.env.SAKURA_IMAGE_PATH = join(process.cwd(), '.data', 'images', 'alpine-3.23.qcow2');
if (process.platform === 'linux' && !process.env.SAKURA_QEMU_DIR)
  process.env.SAKURA_QEMU_DIR = '/usr/bin';
const { createRuntime } = await import('../apps/controller/src/runtime.ts');
const { Machines } = await import('../apps/controller/src/machines.ts');
const { createSchema, vmDir } = await import('../apps/controller/src/model.ts');
const { LiveMigrationReceiver } = await import('../apps/controller/src/live-migration-receiver.ts');
const { HostPeers } = await import('../apps/controller/src/host-peers.ts');
const { qmp } = await import('../apps/controller/src/qmp.ts');
const { freePort } = await import('../apps/controller/src/qmp.ts');
let engine: Awaited<ReturnType<typeof createRuntime>> | undefined;
let machines: InstanceType<typeof Machines> | undefined;
let sourcePeers: InstanceType<typeof HostPeers> | undefined;
let targetPeers: InstanceType<typeof HostPeers> | undefined;
let targetVmId: string | undefined;
let migrationSession: string | undefined;
try {
  engine = await createRuntime();
  machines = new Machines(engine);
  await machines.init();
  /** 返回迁移夹具的固定资源与实例计数，供生产对等服务的状态接口，不影响真实迁移接收器。
   * Return fixed fixture resources/VM counts for the production peer-status interface without altering the real migration receiver. */
  const peerStatus = async () => ({ platform: process.platform, arch: process.arch,
    cpus: 4, memoryTotal: 8 * 1024 ** 3, memoryFree: 4 * 1024 ** 3,
    load: [0, 0, 0], vmCount: 1, runningVms: 0 });
  const peerPort = await freePort();
  const targetPeerFile = join(root, 'target-peer.json');
  targetPeers = new HostPeers(peerStatus, targetPeerFile, 'Target', undefined, undefined, undefined, peer => peerHandlers.get(peer) || {});
  await targetPeers.init(false);
  await targetPeers.configure({ operation: 'listener', listener: {
    enabled: true, host: '127.0.0.1', port: peerPort,
  } });
  await targetPeers.close();
  targetPeers = new HostPeers(peerStatus, targetPeerFile, 'Target', undefined, undefined, undefined, peer => peerHandlers.get(peer) || {});
  await targetPeers.init(true);
  sourcePeers = new HostPeers(peerStatus, join(root, 'source-peer.json'), 'Source', undefined, undefined, undefined, peer => peerHandlers.get(peer) || {});
  await sourcePeers.init(false);
  const code = await targetPeers.configure({ operation: 'create-code' });
  if (!('pairing' in code) || !code.pairing) throw new Error('Missing peer code');
  await sourcePeers.configure({ operation: 'connect',
    url: `https://127.0.0.1:${peerPort}/`,
    fingerprint: targetPeers.view().fingerprint, code: code.pairing.value });
  const inboundId = targetPeers.view().incoming[0].id;
  const outboundId = sourcePeers.view().outbound[0].id;
  await targetPeers.configure({ operation: 'allow-import', id: inboundId, enabled: true });
  await targetPeers.configure({ operation: 'allow-activate', id: inboundId, enabled: true });
  const receiver = new LiveMigrationReceiver(machines, targetPeers);
  peerHandlers.set(targetPeers, { ...peerHandlers.get(targetPeers), liveMigrationReceiver: {
    /** 将会话输入转发到生产接收器 prepare，返回预备票据并传播验证/资源失败。
     * Forward session input to production receiver prepare, returning its preparation receipt and propagating validation/resource failures. */
    prepare: (input) => receiver.prepare(input),
    /** 转发完成输入给生产接收器，使认证票据和所有权交接仍由正式实现验证。
     * Forward completion input to the production receiver so authenticated receipts/ownership transfer remain validated by the real implementation. */
    complete: (input) => receiver.complete(input),
    /** 转发指定会话的撤销输入，保持正式接收器的资源归属和阶段检查。
     * Forward abort input for the specified session, retaining production ownership/phase checks. */
    abort: (input) => receiver.abort(input),
    /** 调用 verifiedStatus 返回经验证会话状态，避免用夹具伪造迁移完成证据。
     * Call verifiedStatus for validated session state instead of fabricating completion evidence in the fixture. */
    status: (input) => receiver.verifiedStatus(input),
  } });
  const key = createSshKey().privateText;
  const seed = seedIso({ 'meta-data': 'migration smoke', 'user-data': 'smoke setup' });
  const prepared = await sourcePeers.prepareLiveTarget(outboundId, {
    sourceVmId: randomUUID(), transferId: randomUUID(),
    config: createSchema.parse({ name: 'migration-target', accelerator: 'tcg',
      memoryMiB: 256, cpus: 1, diskGiB: 2 }), key, seedBase64: seed.toString('base64'),
  });
  targetVmId = prepared.targetVmId;
  migrationSession = prepared.sessionId;
  assert.equal(machines.state(targetVmId), 'paused');
  assert.equal(machines.get(targetVmId).liveMigrationOrigin?.status, 'prepared');
  assert.equal(await readFile(join(vmDir(targetVmId), 'id_rsa'), 'utf8'), key);
  assert.deepEqual(await readFile(join(vmDir(targetVmId), 'seed.iso')), seed);
  const qmpPort = machines.live.get(targetVmId)!.qmpPort;
  assert.equal((await qmp(qmpPort, 'query-status') as { running: boolean }).running, false);
  assert.equal((await sourcePeers.targetMigrationQmp(outboundId, migrationSession,
    'query-status') as { running: boolean }).running, false);
  assert.deepEqual(await sourcePeers.inspectLiveTarget(outboundId, {
    targetVmId, transferId: machines.get(targetVmId).liveMigrationOrigin!.transferId,
  }), { targetVmId, status: 'paused', originStatus: 'prepared' });
  await assert.rejects(sourcePeers.completeLiveTarget(outboundId, {
    targetVmId, transferId: machines.get(targetVmId).liveMigrationOrigin!.transferId,
    sessionId: migrationSession,
  }), /HTTP 409/);
  await assert.rejects(machines.start(targetVmId), /尚未接收客户机状态/);
  assert.deepEqual(await sourcePeers.abortLiveTarget(outboundId, {
    targetVmId, transferId: machines.get(targetVmId).liveMigrationOrigin!.transferId,
    sessionId: migrationSession, sourceRunning: true,
  }), { targetVmId, aborted: true });
  assert.equal(machines!.live.has(targetVmId), false);
  assert.throws(() => machines!.get(targetVmId!), /不存在/);
  console.log('A paired TLS request created a real paused Sakura QEMU target, verified its identity and restricted QMP, then safely aborted and removed it.');
} finally {
  if (migrationSession) targetPeers?.closeMigrationSession(migrationSession);
  if (machines && targetVmId) {
    await machines.stop(targetVmId, true).catch(() => {});
    await machines.delete(targetVmId).catch(() => {});
  }
  await machines?.close();
  await sourcePeers?.close();
  await targetPeers?.close();
  await engine?.runtime.close();
  const [resolved, temporary] = await Promise.all([realpath(root), realpath(tmpdir())]);
  if (dirname(resolved).toLowerCase() !== temporary.toLowerCase() ||
      !basename(resolved).startsWith('sakura-live-target-smoke-'))
    throw new Error('Refusing unexpected smoke cleanup path');
  await rm(resolved, { recursive: true, force: true });
}
