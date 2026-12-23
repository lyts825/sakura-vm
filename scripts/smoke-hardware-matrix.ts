/** 烟雾验收：验证硬件/加速器能力矩阵与实际引擎检测结果的一致性。
 * Smoke acceptance for consistency between hardware/accelerator capability matrices and actual engine detection. */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import type { Machines } from '../apps/controller/src/machines.ts';

const directory = await mkdtemp(join(tmpdir(), 'sakura-hardware-matrix-'));
assert.equal(dirname(directory), resolve(tmpdir()));
assert.ok(basename(directory).startsWith('sakura-hardware-matrix-'));
process.env.SAKURA_DATA_DIR = directory;
const { createRuntime } = await import('../apps/controller/src/runtime.ts');
const { createSchema } = await import('../apps/controller/src/model.ts');
const { hardwareCompatibility } = await import('../apps/controller/src/hardware-compatibility.ts');
const engine = await createRuntime();
try {
  const machines = {
    engine,
    /** 用生产创建 schema 验证 matrix-real/自动加速器配置，返回合法默认值供真实硬件矩阵启动。
     * Validate matrix-real/auto-accelerator settings with the production creation schema and return valid defaults for real hardware-matrix boot. */
    get: () => createSchema.parse({ name: 'matrix-real', accelerator: 'auto' }),
  } as unknown as Machines;
  const report = await hardwareCompatibility(machines, 'matrix-real');
  assert.equal(report.ready, true, JSON.stringify(report.probes));
  assert.equal(report.current.compatible, true, report.current.issues.join('\n'));
  for (const device of ['virtio-net-pci', 'e1000', 'virtio-rng-pci', 'virtio-balloon-pci', 'pc-dimm'])
    assert.equal(report.matrix.devices.find((row) => row.id === device)?.available, true, device);
  assert.equal(report.matrix.accelerators.find((row) => row.id === 'tcg')?.available, true);
  assert.equal(report.matrix.accelerators.find((row) => row.id === 'whpx')?.available, engine.whpxAvailable);
  console.log(
    `QEMU hardware matrix passed: ${engine.version}; default accelerator ${report.current.accelerator}`,
  );
} finally {
  await engine.runtime.close();
  await rm(directory, { recursive: true, force: true });
}
