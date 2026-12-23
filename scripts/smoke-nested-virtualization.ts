/** 烟雾验收：验证来宾嵌套虚拟化能力检查及实际工具执行结果。
 * Smoke acceptance for guest nested-virtualization capabilities and actual tool execution. */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import type { Workspaces } from '../apps/controller/src/workspaces.ts';

const directory = await mkdtemp(join(tmpdir(), 'sakura-nested-vm-'));
assert.equal(dirname(directory), resolve(tmpdir()));
assert.ok(basename(directory).startsWith('sakura-nested-vm-'));
process.env.SAKURA_DATA_DIR = directory;
process.env.SAKURA_IMAGE_PATH = resolve('.data/images/alpine-3.23.qcow2');
const { createRuntime } = await import('../apps/controller/src/runtime.ts');
const { Machines } = await import('../apps/controller/src/machines.ts');
const { NextFeatures } = await import('../apps/controller/src/next-features.ts');
const machines = new Machines(await createRuntime());
await machines.init();
const workspaces = {
  projects: { /** 为此单项目验收提供稳定的 default 项目上下文，不读取或切换用户项目。
 * Provide the stable default project context for this single-project check without reading/switching user projects. */ current: () => 'default', /** 为单项目夹具返回原实例标识作为配置键；不增加生产多项目键空间。
 * Use the original VM identifier as the configuration key for this single-project fixture without introducing production multi-project key space. */ key: (id: string) => id },
} as unknown as Workspaces;
const features = new NextFeatures(machines, workspaces);
const observation = z
  .object({
    ready: z.boolean(),
    kernel: z.string(),
    cpuExtension: z.enum(['vmx', 'svm']).nullable(),
    kvmDevice: z.boolean(),
    nestedCandidate: z.boolean(),
  })
  .passthrough();
try {
  const vm = await machines.create({ name: 'nested-smoke', memoryMiB: 512, cpus: 2, diskGiB: 4 });
  await machines.start(vm.id);
  const deadline = Date.now() + 270000;
  while (machines.state(vm.id) !== 'running') {
    assert.equal(machines.state(vm.id), 'starting', machines.logs.get(vm.id));
    assert.ok(Date.now() < deadline, machines.logs.get(vm.id));
    await delay(200);
  }
  const checked = observation.parse(
    await features.action(vm.id, { action: 'check', featureId: 'nested-virtualization' }),
  );
  assert.equal(checked.ready, true, JSON.stringify(checked));
  assert.ok(checked.kernel);
  assert.equal(checked.nestedCandidate, Boolean(checked.cpuExtension && checked.kvmDevice));
  const job = z
    .object({ status: z.string(), id: z.string().optional(), error: z.string().optional() })
    .parse(await features.action(vm.id, { action: 'run', featureId: 'nested-virtualization' }));
  await features.jobs.wait(`${vm.id}:nested-virtualization`);
  assert.equal(features.jobs.get(job.id!)?.status, 'done', features.jobs.get(job.id!)?.error);
  const result = await features.jobs.result(job.id!);
  assert.equal(result.executed, true);
  assert.equal((await features.view(vm.id)).executions.length, 2);
  console.log(
    `Real guest nested probe passed: CPU=${checked.cpuExtension || 'none'}, /dev/kvm=${checked.kvmDevice}.`,
  );
} finally {
  await features.close();
  await machines.close();
  await rm(directory, { recursive: true, force: true });
}
