/** 烟雾验收：验证真实 QMP 热插拔及工程工具在独立 VM 中的集成。
 * Smoke acceptance for real QMP hotplug and engineering-tool integration in an independent VM. */
import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { authorizeOwnedProjectFixture } from './owned-project-fixture.ts';
import { quote } from '../apps/controller/src/shell.ts';

const directory = await mkdtemp(join(tmpdir(), 'sakura-engineering-vm-'));
await mkdir(join(directory, 'images'), { recursive: true });
await copyFile(resolve('.data/images/alpine-3.23.qcow2'), join(directory, 'images/alpine-3.23.qcow2'));
process.env.SAKURA_DATA_DIR = directory;
process.env.SAKURA_IMAGE_PATH = join(directory, 'images/alpine-3.23.qcow2');
const { Machines } = await import('../apps/controller/src/machines.ts');
const { createRuntime } = await import('../apps/controller/src/runtime.ts');
const { Features } = await import('../apps/controller/src/features.ts');
const machines = new Machines(await createRuntime());
await machines.init();
const features = await Features.create(machines, ['extensions', 'platform', 'git', 'commands']);
const projectVm = features.system.vm('operation-host', machines);
let id: string | undefined;
const failures: unknown[] = [];
const software = process.env.SAKURA_TEST_ACCELERATOR === 'tcg';

async function startGuestHttpServer(vmId: string, directory: string, port: number, resource: string) {
  const log = '/tmp/sakura-http-' + port + '.log';
  const url = 'http://127.0.0.1:' + port + '/' + resource;
  const server = await machines.exec(vmId, [
    'set -eu', 'cd ' + quote(directory),
    `nohup python3 -m http.server ${port} --bind 127.0.0.1 >${quote(log)} 2>&1 </dev/null &`,
    'pid=$!', 'for attempt in $(seq 1 60); do',
    '  if ! kill -0 "$pid" 2>/dev/null; then break; fi',
    `  if wget -q -T 1 -O /dev/null ${quote(url)}; then echo "$pid"; exit 0; fi`,
    '  sleep 1', 'done', 'cat ' + quote(log) + ' >&2', 'kill "$pid" 2>/dev/null || true', 'exit 1',
  ].join('\n'), 125_000);
  assert.equal(server.code, 0, server.stderr);
  const pid = Number(server.stdout.trim());
  assert.ok(Number.isInteger(pid) && pid > 1, server.stdout);
  return pid;
}
try {
  const vm = await machines.create({
    name: 'engineering-smoke',
    memoryMiB: 1024,
    diskGiB: 4,
    cpus: 1,
    hardware: {
      cpu: { sockets: 1, cores: 4, threads: 1 },
      memory: { maxMiB: 2048, slots: 4 },
      devices: { discard: true },
    },
    accelerator: process.env.SAKURA_TEST_ACCELERATOR || 'tcg',
  });
  id = vm.id;
  console.log('Booting isolated engineering VM');
  await machines.start(id);
  const deadline = Date.now() + 300000;
  while (machines.state(id) !== 'running') {
    if (Date.now() > deadline || ['error', 'stopped'].includes(machines.state(id)))
      throw new Error(machines.logs.get(id));
    await delay(250);
  }
  console.log('Checking real QMP CPU and memory hotplug');
  const cpuSupport = await machines.hotplug(id, 'cpu');
  if ('canAdd' in cpuSupport && cpuSupport.canAdd) {
    const cpu = await machines.hotplug(id, 'cpu', 2);
    assert.equal(cpu.current, 2, JSON.stringify(cpu));
    assert.equal((cpu as any).guestOnline, 2, JSON.stringify(cpu));
  } else {
    await assert.rejects(machines.hotplug(id, 'cpu', 2), {
      code:
        process.env.SAKURA_TEST_ACCELERATOR === 'whpx'
          ? 'HOTPLUG_ACCELERATOR_UNSUPPORTED'
          : 'GUEST_CPU_SLOTS',
    });
    console.log(
      'CPU hotplug rejected before mutation: guest kernel/accelerator does not expose usable reserved CPUs',
    );
  }
  const memory = await machines.hotplug(id, 'memory', 1152);
  assert.equal(memory.current, 1152, JSON.stringify(memory));
  assert.equal('ready' in memory && memory.ready, true, JSON.stringify(memory));
  const actualMemory = await machines.exec(id, "awk '/MemTotal:/ { print $2 }' /proc/meminfo");
  assert.ok(Number(actualMemory.stdout.trim()) > 1024 * 1024, actualMemory.stdout);
  // Keep the longer engineering suite fast, and verify the new resources survive a cold boot.
  if (!process.env.SAKURA_TEST_ACCELERATOR) {
    console.log('Restarting with host acceleration after hotplug verification');
    await machines.stop(id, false);
    const current = machines.get(id);
    await machines.update(id, {
      name: current.name,
      cpus: current.cpus,
      memoryMiB: current.memoryMiB,
      diskGiB: current.diskGiB,
      accelerator: 'auto',
      hardware: current.hardware,
      forwards: current.forwards,
    });
    await machines.start(id);
    const restartDeadline = Date.now() + 300000;
    while (machines.state(id) !== 'running') {
      if (Date.now() > restartDeadline || ['error', 'stopped'].includes(machines.state(id)))
        throw new Error(machines.logs.get(id));
      await delay(250);
    }
  }
  console.log('Installing guest test tools');
  const install = await machines.exec(
    id,
    'apk add --no-cache python3 tmux git coreutils iproute2 acl openssl nodejs npm tcpdump && mkdir -p /workspace/regression/apps/controller/src /workspace/regression/tests /workspace/app',
    600000,
  );
  assert.equal(install.code, 0, install.stderr);
  for (const file of [
    'apps/controller/src/engineering-runner.py',
    'tests/engineering_runner_test.py',
    'tests/capability_runner_test.py',
  ])
    await machines.writeGuestFile(
      id,
      '/workspace/regression/' + file,
      await readFile(resolve(file), 'utf8'),
      false,
    );
  const guestSuiteTimeout = process.platform === 'win32' && software
    ? 20 * 60_000 : 5 * 60_000;
  for (const suite of ['engineering_runner_test.py', 'capability_runner_test.py']) {
    console.log('Running guest regression suite: ' + suite);
    const result = await machines.exec(id, 'cd /workspace/regression && python3 tests/' + suite,
      guestSuiteTimeout, undefined, text => process.stdout.write(text));
    assert.equal(result.code, 0, suite + '\n' + result.stderr);
  }
  await features.workspaces.save(id, {
    directory: '/workspace/app',
    environment: { MODE: 'dev', FLAG: 'true' },
  });
  await machines.writeGuestFile(
    id,
    '/workspace/app/package.json',
    '{"name":"fixture","scripts":{"test":"true"}}',
    false,
  );
  await machines.writeGuestFile(id, '/workspace/app/file.txt', 'hello', false);
  await authorizeOwnedProjectFixture(machines, features.workspaces, id);
  /** 提交指定工程操作并等待任务，与预期 done/error 比较；返回 JSON 日志结果，失败附操作名和完整诊断。
   * Submit the engineering operation/await its job and compare expected done/error; return JSON log results with operation/full diagnostics on mismatch. */
  const operate = async (
    operation: string,
    parameters: Record<string, unknown>,
    expected: 'done' | 'error' = 'done',
  ) => {
    const job: any = await features.extended.action(id!, { action: 'operation', operation, parameters });
    await features.extended.jobs.wait(job.key);
    const result = features.extended.jobs.view(job.key)!;
    assert.equal(result.status, expected, operation + '\n' + result.log + '\n' + result.error);
    console.log(operation + ': ' + result.status);
    return JSON.parse(result.log.trim());
  };
  assert.equal((await operate('hash-manifest', { path: '.', output: 'manifest.json' })).entries.length, 2);
  assert.equal((await operate('task-import', { save: true })).saved, 1);
  assert.equal((await features.commands.list(id)).length, 1);
  await operate('env-schema', { rules: { MODE: { choices: ['dev'] }, FLAG: { type: 'boolean' } } });
  await operate('env-schema', { rules: { MODE: { choices: ['production'] } } }, 'error');
  await operate(
    'release-gates',
    {
      checks: [
        { name: 'fail', command: 'exit 7' },
        { name: 'later', command: 'true' },
      ],
    },
    'error',
  );
  await operate('process-history', {});
  await operate('disk-io-metrics', {});
  await operate('network-metrics', {});
  await operate('posix-acl', { mode: 'read', path: 'file.txt' });
  await operate('static-routes', { mode: 'list' });
  await operate('guest-clock-policy', { mode: 'inspect' });
  await operate('command-risk', { command: 'rm -rf build' });
  console.log('Checking reviewed npm dependency upgrade in the guest');
  const fixture = '/workspace/dependency-bot-fixture';
  // Use a guest-local registry so the real npm review/apply/restore exercise has fixed versions.
  const packageName = 'sakura-smoke-dependency';
  const registry = 'http://127.0.0.1:18765';
  const registrySetup = await machines.exec(id, `set -eu
mkdir -p ${fixture} /tmp/sakura-npm-registry
cd /tmp/sakura-npm-registry
python3 - <<'PY'
import base64, hashlib, io, json, tarfile
from pathlib import Path
name = '${packageName}'
versions = {}
for version in ('6.0.0', '7.0.0'):
    manifest = dict(name=name, version=version)
    content = json.dumps(manifest).encode()
    archive = Path(f'{name}-{version}.tgz')
    with tarfile.open(archive, 'w:gz') as tar:
        info = tarfile.TarInfo('package/package.json')
        info.size = len(content)
        tar.addfile(info, io.BytesIO(content))
    integrity = 'sha512-' + base64.b64encode(hashlib.sha512(archive.read_bytes()).digest()).decode()
    versions[version] = {**manifest, 'dist': dict(tarball='${registry}/' + archive.name, integrity=integrity)}
Path(name).write_text(json.dumps({'name': name, 'dist-tags': {'latest': '7.0.0'}, 'versions': versions}))
PY`);
  assert.equal(registrySetup.code, 0, registrySetup.stderr);
  const registryPid = await startGuestHttpServer(id, '/tmp/sakura-npm-registry', 18765, packageName);
  await machines.writeGuestFile(id, fixture + '/.npmrc', 'registry=' + registry + '/\nfetch-retries=0\n', false);
  await machines.writeGuestFile(
    id,
    fixture + '/package.json',
    JSON.stringify({ name: 'sakura-bot-smoke', version: '1.0.0', dependencies: { [packageName]: '6.0.0' } }),
    false,
  );
  const npmLock = await machines.exec(
    id,
    `cd ${fixture} && npm install --package-lock-only --ignore-scripts --no-audit --no-fund`,
    300_000,
  );
  assert.equal(npmLock.code, 0, npmLock.stderr);
  await features.workspaces.save(id, { directory: fixture, environment: {} });
  await authorizeOwnedProjectFixture(machines, features.workspaces, id);
  /** 通过 next 功能提交 dependency-bot 任务，等待 done 并取正式结果；保留错误与日志判断执行成功。
   * Submit dependency-bot through next capabilities, await done and fetch its production result using errors/logs to assess execution success. */
  const botRun = async (options: Record<string, unknown>) => {
    const job: any = await features.next.action(id!, {
      action: 'run',
      featureId: 'dependency-bot',
      options: { timeout: 300, ...options },
    });
    await features.next.jobs.wait(job.key);
    const state = features.next.jobs.view(job.key)!;
    assert.equal(state.status, 'done', state.log + '\n' + state.error);
    return (await features.next.jobs.result(job.id)) as any;
  };
  const upgradeScan = await botRun({ mode: 'scan', allowMajor: true });
  const upgradePlan = upgradeScan.candidates.find((candidate: any) => candidate.name === packageName);
  assert.equal(upgradePlan?.target, '7.0.0');
  const upgrade = await botRun({ mode: 'apply', allowMajor: true, planId: upgradePlan.planId });
  assert.equal(upgrade.updated.target, '7.0.0');
  const upgradedManifest = await machines.exec(id, `cat ${fixture}/package.json`);
  assert.equal(JSON.parse(upgradedManifest.stdout).dependencies[packageName], '7.0.0');
  const reverted = await botRun({ mode: 'restore', revisionId: upgrade.revisionId });
  assert.equal(reverted.restoredFrom, upgrade.revisionId);
  const restoredManifest = await machines.exec(id, `cat ${fixture}/package.json`);
  assert.equal(JSON.parse(restoredManifest.stdout).dependencies[packageName], '6.0.0');
  assert.equal((await machines.exec(id, `kill ${registryPid}`)).code, 0);
  await features.workspaces.save(id, {
    directory: '/workspace/app',
    environment: { MODE: 'dev', FLAG: 'true' },
  });
  console.log('Checking commit gate and process cancellation');
  const gitSetup = await machines.exec(
    id,
    'git config --global --add safe.directory /workspace/app && cd /workspace/app && git init && git config user.name Test && git config user.email test@example.invalid && git add package.json && git commit -m initial',
    30000,
  );
  assert.equal(gitSetup.code, 0, gitSetup.stderr);
  await authorizeOwnedProjectFixture(machines, features.workspaces, id);
  console.log('Checking worktree project switching');
  const { CapabilityActions } = await import('../apps/controller/src/capability-actions.ts');
  const capabilities = new CapabilityActions(projectVm, features.workspaces);
  const capabilitySignal = new AbortController().signal;
  let captureFinished = false;
  const capture = capabilities.run(
    id,
    'packet-capture',
    {
      interface: 'eth0',
      durationSeconds: 3,
      maxPackets: 200,
      protocol: 'tcp',
      port: 22,
    },
    capabilitySignal,
  ).finally(() => { captureFinished = true; });
  // Preparation verifies project ownership before tcpdump starts. Keep real SSH
  // traffic flowing through that admission and the bounded capture window.
  const [captured] = await Promise.all([capture, (async () => {
    const trafficDeadline = Date.now() + 60000;
    while (!captureFinished && Date.now() < trafficDeadline) {
      const trigger = await machines.exec(id, 'echo capture-trigger');
      assert.equal(trigger.code, 0, trigger.stderr);
      await delay(200);
    }
  })()]);
  assert.equal(captured.code, 0, JSON.stringify(captured));
  assert.ok('capturedPackets' in captured, JSON.stringify(captured));
  assert.ok('redacted' in captured && 'payloadIncluded' in captured, JSON.stringify(captured));
  assert.ok(Number(captured.capturedPackets) > 0, JSON.stringify(captured));
  assert.equal(captured.redacted, true);
  assert.equal(captured.payloadIncluded, false);
  assert.doesNotMatch(JSON.stringify(captured), /\b(?:\d{1,3}\.){3}\d{1,3}\b/);
  console.log('PASS bounded guest tcpdump capture with anonymous flows');
  const httpPid = await startGuestHttpServer(id, '/workspace/app', 8765, 'file.txt');
  const { ReverseTunnels } = await import('../apps/controller/src/reverse-tunnels.ts');
  const tunnels = new ReverseTunnels(projectVm, features.workspaces);
  // Software emulation must finish the real UID, cgroup and listener proofs within the lease.
  const leaseSeconds = software ? 300 : 60;
  const expirySeconds = software ? 120 : 10;
  try {
    const guestResponse = await machines.exec(id, 'wget -qO- http://127.0.0.1:8765/file.txt');
    assert.equal(guestResponse.code, 0, guestResponse.stderr);
    assert.equal(guestResponse.stdout, 'hello');
    const openedTunnel = await tunnels.open(id, 8765, leaseSeconds);
    assert.equal(openedTunnel.active, true);
    const address = `http://127.0.0.1:${openedTunnel.localPort}/file.txt`;
    const response = await fetch(address, { headers: { connection: 'close' } });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), 'hello');
    assert.equal(await tunnels.stop(id), true);
    await assert.rejects(fetch(address));
    const expiringTunnel = await tunnels.open(id, 8765, expirySeconds);
    const expires = Date.parse(expiringTunnel.expiresAt);
    assert.ok(Number.isFinite(expires));
    await delay(Math.max(0, expires - Date.now()) + 300);
    assert.equal(tunnels.status(id).active, false);
    await assert.rejects(fetch(`http://127.0.0.1:${expiringTunnel.localPort}/file.txt`));
    console.log('PASS expiring localhost TCP tunnel reaches the guest and closes');
  } finally {
    await tunnels.close();
  }
  const tunnelCheck: any = await features.extended.action(id, {
    action: 'check',
    featureId: 'reverse-tunnel',
  });
  assert.equal(tunnelCheck.ready, true);
  const tunnelJob: any = await features.extended.action(id, {
    action: 'run',
    featureId: 'reverse-tunnel',
    options: { mode: 'open', guestPort: 8765, durationSeconds: leaseSeconds },
  });
  await features.extended.jobs.wait(tunnelJob.key);
  const tunnelState = features.extended.jobs.view(tunnelJob.key);
  assert.equal(tunnelState?.status, 'done', tunnelState?.error || tunnelState?.log);
  const tunnelResult: any = await features.extended.jobs.result(tunnelJob.id);
  assert.equal(tunnelResult.active, true);
  const routed = await fetch(`http://127.0.0.1:${tunnelResult.localPort}/file.txt`, {
    headers: { connection: 'close' },
  });
  assert.equal(await routed.text(), 'hello');
  const closeJob: any = await features.extended.action(id, {
    action: 'run',
    featureId: 'reverse-tunnel',
    options: { mode: 'close' },
  });
  await features.extended.jobs.wait(closeJob.key);
  const closeState = features.extended.jobs.view(closeJob.key);
  assert.equal(closeState?.status, 'done', closeState?.error || closeState?.log);
  await assert.rejects(fetch(`http://127.0.0.1:${tunnelResult.localPort}/file.txt`));
  await machines.exec(id, `kill ${httpPid} 2>/dev/null || true`);
  const created = await capabilities.run(
    id,
    'git-worktrees',
    { mode: 'create', path: '.worktrees/topic', branch: 'feature/topic' },
    capabilitySignal,
  );
  assert.equal(created.code, 0, JSON.stringify(created));
  const opened = await capabilities.run(
    id,
    'git-worktrees',
    { mode: 'open', directory: '/workspace/app/.worktrees/topic', projectName: 'Topic' },
    capabilitySignal,
  );
  assert.equal(opened.code, 0, JSON.stringify(opened));
  assert.equal((await features.workspaces.projects.list(id)).active, (opened as any).projectId);
  const selected = await features.workspaces.projects.with(id, (opened as any).projectId, () =>
    features.workspaces.config(id!),
  );
  assert.equal(selected.directory, '/workspace/app/.worktrees/topic');
  await assert.rejects(
    capabilities.run(
      id,
      'git-worktrees',
      { mode: 'remove', directory: selected.directory },
      capabilitySignal,
    ),
    /项目引用/,
  );
  await features.workspaces.projects.update(id, 'default');
  const secret = 'AKIA' + 'A'.repeat(16);
  await machines.writeGuestFile(id, '/workspace/app/credentials.txt', secret, false);
  await machines.exec(id, 'cd /workspace/app && git add credentials.txt');
  const commit: any = await features.git.run(id, { action: 'commit', message: 'blocked' });
  await features.git.jobs.wait(commit.key);
  const commitResult = features.git.jobs.view(commit.key)!;
  assert.equal(commitResult.status, 'error');
  assert.ok(!commitResult.log.includes(secret));
  const cancelled: any = await features.extended.action(id, {
    action: 'operation',
    operation: 'runbooks',
    parameters: {
      steps: [
        {
          name: 'wait',
          command: 'echo $$ > /workspace/app/child.pid; sleep 30; touch /workspace/app/escaped',
          timeout: 60,
        },
      ],
    },
  });
  const until = Date.now() + (software ? 240_000 : 15_000);
  try {
    while ((await machines.exec(id, 'test -f /workspace/app/child.pid')).code !== 0) {
      const job = features.extended.jobs.view(cancelled.key);
      if (job?.status !== 'running') throw new Error('Cancellable job ended before its child started: ' + job?.status + ' ' + (job?.error || ''));
      if (Date.now() >= until) throw new Error('Cancellable job did not create its child PID before the admission deadline');
      await delay(software ? 1000 : 100);
    }
  } finally {
    features.extended.jobs.cancel(cancelled.key);
    await features.extended.jobs.wait(cancelled.key);
  }
  assert.equal(features.extended.jobs.view(cancelled.key)?.status, 'cancelled');
  const checkChild = await machines.exec(
    id,
    'p=$(cat /workspace/app/child.pid); ! kill -0 "$p" 2>/dev/null && test ! -e /workspace/app/escaped',
  );
  assert.equal(checkChild.code, 0, 'cancelled engineering child escaped');
  const check: any = await features.next.action(id, { action: 'check', featureId: 'incident-lockdown' });
  assert.equal(check.locked, false);
  await machines.setIncidentLockdown(id, true);
  assert.equal(machines.live.has(id), false);
  await assert.rejects(machines.start(id), /应急锁定/);
  await machines.setIncidentLockdown(id, false);
} catch (error) {
  if (id) console.error('Guest/QEMU diagnostic tail:\n' + (machines.logs.get(id) || '').slice(-12000));
  failures.push(error);
}
try { await features.close(); } catch (error) { failures.push(error); }
try {
  await machines.close();
  assert.equal(dirname(directory), resolve(tmpdir()));
  assert.ok(basename(directory).startsWith('sakura-engineering-vm-'));
  await rm(directory, { recursive: true, force: true });
} catch (error) { failures.push(error); }
if (failures.length === 1) throw failures[0];
if (failures.length) throw new AggregateError(failures, 'Engineering scenario and resource cleanup failed');
console.log('Engineering VM validation passed');
