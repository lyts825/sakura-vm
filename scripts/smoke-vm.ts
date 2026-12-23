/** 烟雾验收：验证PosixLoom/QEMU 真实实例启动、来宾命令与生命周期。
 * Smoke acceptance for real PosixLoom/QEMU boot, guest commands and VM lifecycle. */
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { finished } from 'node:stream/promises';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { resolve, join, dirname, basename } from 'node:path';
import { bootSetup } from '../apps/controller/src/seed.ts';
const testRoot = await mkdtemp(join(tmpdir(), 'sakura-smoke-'));
process.env.SAKURA_DATA_DIR = testRoot;
process.env.SAKURA_IMAGE_PATH = resolve('.data/images/alpine-3.23.qcow2');
const { createRuntime } = await import('../apps/controller/src/runtime.ts');
const { Machines } = await import('../apps/controller/src/machines.ts');
const { Desktops } = await import('../apps/controller/src/desktop.ts');
const { freePort } = await import('../apps/controller/src/qmp.ts');
await mkdir('artifacts', { recursive: true });
const log = createWriteStream('artifacts/vm-smoke.log', { flags: 'a' });
const engine = await createRuntime();
console.log('ENGINE', engine.version, 'via PosixLoom', engine.runtime.info().nativeHost);
const machines = new Machines(engine);
const desktops = new Desktops(machines);
const testDesktop = process.env.SAKURA_TEST_DESKTOP === '1';
const memoryMiB = testDesktop ? 2048 : 512;
await machines.init();
let id = '';
const bootTimes: number[] = [];
/** 启动给定实例，然后轮询正式状态至 running；只在源码限定的启动期限内等待，超时或停止/错误状态将抛错并附启动日志。
 * Start the specified VM, then poll production state until running within the source-defined startup deadline; timeout or stopped/error state fails with boot logs. */
async function boot() {
  const began = performance.now();
  await machines.start(id);
  const until = Date.now() + 270000;
  while (Date.now() < until) {
    const status = machines.state(id);
    if (status === 'running') {
      const seconds = Number(((performance.now() - began) / 1000).toFixed(2));
      bootTimes.push(seconds);
      console.log(`SSH ready in ${seconds}s`);
      return;
    }
    if (status === 'error' || status === 'stopped')
      throw new Error(JSON.stringify(await machines.view(id)) + '\n' + machines.logs.get(id));
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('Boot timed out\n' + machines.logs.get(id));
}
/** 等待桌面 ready 后经真实 SSH 读取 RFB banner，验证专用桌面账号与 Plasma 进程；期限或协议/进程断言失败拒绝，finally 结束 SSH。
 * Await desktop readiness, read an RFB banner over real SSH and verify the dedicated desktop account/Plasma processes; deadline/protocol/process failures reject and finally closes SSH. */
async function checkDesktop() {
  const deadline = Date.now() + 180000;
  while ((await desktops.view(id)).status !== 'ready') {
    assert.ok(Date.now() < deadline, 'Desktop did not start with the guest');
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  const client = await machines.connect(id);
  try {
    await new Promise<void>(/** 经真实 guest SSH nc 读取 VNC banner，最多十秒；首完整行须 RFB 003.008，成功主动关通道，创建/流错误拒绝。
 * Read the VNC banner through real guest SSH nc within ten seconds; require RFB 003.008 on the first full line, close the channel on success and reject creation/stream errors. */ (resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('VNC banner timed out')), 10000);
      client.exec('exec nc 127.0.0.1 5901', /** SSH nc 通道成功后累积到首换行，再撤计时并关通道校验 RFB 版本；流错误撤计时并拒绝，避免连接创建成功冒充 VNC 就绪。
 * Accumulate the SSH nc channel to the first newline, clear timer/close and validate RFB version; reject stream errors with timer cleanup rather than equating channel creation with VNC readiness. */ (error, channel) => {
        if (error) {
          clearTimeout(timer);
          reject(error);
          return;
        }
        let banner = '';
        channel.on('error', (e: Error) => {
          clearTimeout(timer);
          reject(e);
        });
        channel.on('data', (data: Buffer) => {
          banner += data;
          if (!banner.includes('\n')) return;
          clearTimeout(timer);
          channel.close();
          /^RFB 003\.008\n/.test(banner) ? resolve() : reject(new Error(`Unexpected VNC banner: ${banner}`));
        });
      });
    });
  } finally {
    client.end();
  }
  const user = await machines.exec(
    id,
    "set -e; id -u sakura-desktop; pgrep -u sakura-desktop -f '(^|/)plasmashell( |$)'; pgrep -u sakura-desktop -f '(^|/)kwin_(x11|wayland)( |$)'",
  );
  assert.equal(user.code, 0, user.stderr);
  assert.notEqual(user.stdout.trim().split('\n')[0], '0');
  console.log('KDE Plasma session and SSH-tunneled VNC OK');
}
try {
  const forwardPort = await freePort();
  const vm = await machines.create({
    name: `verify-${Date.now().toString(36)}`,
    memoryMiB,
    cpus: 2,
    diskGiB: 8,
    accelerator: process.env.SAKURA_TEST_ACCELERATOR || 'auto',
    forwards: [{ host: forwardPort, guest: 22 }],
  });
  id = vm.id;
  machines.on(`log:${id}`, (text) => {
    log.write(text);
  });
  console.log('Boot 1: provisioning guest');
  await boot();
  const uname = await machines.exec(id, 'uname -a; cat /etc/alpine-release');
  console.log('\nREAL GUEST', uname.stdout);
  assert.equal(uname.code, 0);
  assert.match(uname.stdout, /Linux/);
  const cloudHooks = await machines.exec(
    id,
    "find /etc/runlevels/boot /etc/runlevels/default -type l -name 'tiny-cloud-*' -print",
  );
  assert.equal(cloudHooks.code, 0, cloudHooks.stderr);
  assert.equal(cloudHooks.stdout.trim(), '', 'Tiny Cloud hooks should not run after provisioning');
  const chrony = await machines.exec(id, "grep -qx 'FAST_STARTUP=yes' /etc/conf.d/chronyd");
  assert.equal(chrony.code, 0, 'chronyd should start asynchronously after provisioning');
  if (testDesktop) {
    assert.equal((await desktops.view(id)).status, 'not-installed');
    desktops.start(id, 'install');
    const deadline = Date.now() + 930000;
    while (true) {
      const desktop = await desktops.view(id);
      if (desktop.status === 'ready') break;
      assert.notEqual(desktop.status, 'error', `${desktop.error}\n${desktop.log}`);
      assert.ok(Date.now() < deadline, `Desktop installation timed out\n${desktop.log}`);
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    await checkDesktop();
  }
  const network = await machines.exec(id, 'ip -4 addr show eth0; ip route; cat /etc/resolv.conf');
  assert.equal(network.code, 0);
  assert.match(network.stdout, /10\.0\.2\.15\/24/);
  assert.match(network.stdout, /default via 10\.0\.2\.2/);
  assert.match(network.stdout, /nameserver 10\.0\.2\.3/);
  const interrupts = await machines.exec(id, 'grep -H . /sys/class/net/eth0/device/../msi_irqs/*');
  assert.equal(interrupts.code, 0, 'virtio-net must expose dedicated MSI-X interrupts');
  assert.match(interrupts.stdout, /:msix/);
  await new Promise<void>(/** 真实连接自有主机转发端口，十秒超时或 banner 前关闭拒绝；首行验证 SSH-2.0 后销毁 socket，证明转发实际可用。
 * Connect to the owned host-forwarded port, rejecting ten-second timeout or closure before banner; validate SSH-2.0 on the first line and destroy the socket to prove forwarding actually works. */ (resolve, reject) => {
    const socket = createConnection({ host: '127.0.0.1', port: forwardPort });
    let banner = '';
    socket.setTimeout(10000, () => socket.destroy(new Error('Forwarded SSH port timed out')));
    socket.on('error', reject);
    socket.on('close', () => reject(new Error('Forwarded port closed before its SSH banner')));
    socket.on('data', (data) => {
      banner += data.toString();
      if (!banner.includes('\n')) return;
      socket.destroy();
      if (/^SSH-2\.0-/.test(banner)) resolve();
      else reject(new Error(`Unexpected forwarded SSH banner: ${banner}`));
    });
  });
  if (process.env.SAKURA_TEST_NETWORK === '1') {
    const internet = await machines.exec(
      id,
      'nslookup dl-cdn.alpinelinux.org && wget -q -T 15 -O /dev/null https://dl-cdn.alpinelinux.org/alpine/MIRRORS.txt',
    );
    assert.equal(internet.code, 0, internet.stderr);
    console.log('DNS and HTTPS egress OK');
  }
  if (process.env.SAKURA_TEST_CONNECTIONS === '1') {
    await Promise.all(
      Array.from({ length: 6 }, async () => {
        for (let attempt = 0; attempt < 50; attempt++) {
          const result = await machines.exec(id, 'head -c 262144 /dev/zero | base64');
          assert.equal(result.code, 0, result.stderr);
          assert.ok(Buffer.from(result.stdout, 'base64').equals(Buffer.alloc(262144)));
        }
      }),
    );
    console.log('300 SSH transfers across 6 concurrent clients OK');
  }
  await machines.writeGuestFile(id, '/workspace/persistence.txt', 'before snapshot\n');
  assert.equal(await machines.readGuestFile(id, '/workspace/persistence.txt'), 'before snapshot\n');
  await assert.rejects(
    machines.writeGuestFile(id, '/workspace/persistence.txt', 'must not overwrite', false),
    /已存在/,
  );
  await assert.rejects(
    machines.writeGuestFile(id, '/workspace/persistence.txt', '中'.repeat(Math.ceil(1024 ** 2 / 3))),
    /1 MiB/,
  );
  assert.equal(await machines.readGuestFile(id, '/workspace/persistence.txt'), 'before snapshot\n');
  const textPath = '/workspace/text-editor.txt';
  const textContent = '\uFEFF中文 🌸\r\n';
  await machines.writeGuestFile(id, textPath, '', false);
  assert.equal(await machines.readGuestFile(id, textPath), '');
  assert.equal((await machines.exec(id, `chown 1000:1000 ${textPath} && chmod 660 ${textPath}`)).code, 0);
  await machines.writeGuestFile(id, textPath, textContent);
  assert.equal(await machines.readGuestFile(id, textPath), textContent);
  assert.equal((await machines.exec(id, `stat -c %u:%g:%a ${textPath}`)).stdout.trim(), '1000:1000:660');
  assert.equal(
    (await machines.exec(id, String.raw`printf '\377\376\101' > /workspace/invalid-utf8.txt`)).code,
    0,
  );
  await assert.rejects(machines.readGuestFile(id, '/workspace/invalid-utf8.txt'), /UTF-8/);
  console.log('Text editor create protection, UTF-8 validation, byte limit and atomic save OK');
  console.log('SFTP OK', await machines.files(id, '/workspace'));
  await assert.rejects(machines.snapshot(id, 'unsafe'), /停止/);
  await machines.stop(id);
  const snapshot = await machines.snapshot(id, 'Verified clean state');
  console.log('Boot 2: checking persisted files');
  await boot();
  if (testDesktop) await checkDesktop();
  assert.equal(await machines.readGuestFile(id, '/workspace/persistence.txt'), 'before snapshot\n');
  await machines.writeGuestFile(id, '/workspace/persistence.txt', 'after snapshot\n');
  await machines.stop(id);
  await machines.restore(id, snapshot.id);
  console.log('Boot 3: checking restored snapshot');
  await boot();
  if (testDesktop) await checkDesktop();
  assert.equal(await machines.readGuestFile(id, '/workspace/persistence.txt'), 'before snapshot\n');
  // Exercise the real shell migration on a legacy configuration, then ensure
  // subsequent checks preserve a guest owner's custom settings.
  const legacyNetwork =
    '# stock cloud image\nauto lo\niface lo inet loopback\nauto eth0\niface eth0 inet dhcp\n';
  await machines.writeGuestFile(id, '/etc/network/interfaces', legacyNetwork);
  await machines.writeGuestFile(id, '/etc/update-extlinux.conf', 'timeout=10\n');
  await machines.writeGuestFile(id, '/boot/extlinux.conf', 'TIMEOUT 100\n');
  assert.equal((await machines.exec(id, `set -e\n${bootSetup()}`)).code, 0);
  assert.match(await machines.readGuestFile(id, '/etc/network/interfaces'), /iface eth0 inet static/);
  assert.equal(await machines.readGuestFile(id, '/etc/network/interfaces.sakura-backup'), legacyNetwork);
  assert.equal(await machines.readGuestFile(id, '/etc/update-extlinux.conf'), 'timeout=1\n');
  assert.equal(await machines.readGuestFile(id, '/boot/extlinux.conf'), 'TIMEOUT 10\n');
  const customNetwork = 'auto eth0\niface eth0 inet static\n  address 10.0.2.20/24\n';
  await machines.writeGuestFile(id, '/etc/network/interfaces', customNetwork);
  await machines.writeGuestFile(id, '/etc/update-extlinux.conf', 'timeout=5\n');
  await machines.writeGuestFile(id, '/boot/extlinux.conf', 'TIMEOUT 50\n');
  assert.equal((await machines.exec(id, `set -e\n${bootSetup()}`)).code, 0);
  assert.equal(await machines.readGuestFile(id, '/etc/network/interfaces'), customNetwork);
  assert.equal(await machines.readGuestFile(id, '/etc/update-extlinux.conf'), 'timeout=5\n');
  assert.equal(await machines.readGuestFile(id, '/boot/extlinux.conf'), 'TIMEOUT 50\n');
  assert.equal((await machines.exec(id, 'mkdir -p /etc/sakura; touch /etc/sakura/keep-boot-config')).code, 0);
  await machines.writeGuestFile(id, '/etc/network/interfaces', legacyNetwork);
  await machines.writeGuestFile(id, '/etc/update-extlinux.conf', 'timeout=10\n');
  await machines.writeGuestFile(id, '/boot/extlinux.conf', 'TIMEOUT 100\n');
  assert.equal((await machines.exec(id, `set -e\n${bootSetup()}`)).code, 0);
  assert.equal(await machines.readGuestFile(id, '/etc/network/interfaces'), legacyNetwork);
  assert.equal(await machines.readGuestFile(id, '/etc/update-extlinux.conf'), 'timeout=10\n');
  assert.equal(await machines.readGuestFile(id, '/boot/extlinux.conf'), 'TIMEOUT 100\n');
  await writeFile(
    'artifacts/boot-timings.json',
    JSON.stringify(
      {
        engine: engine.version,
        accelerator: (await machines.view(id)).activeAccelerator,
        cpus: 2,
        memoryMiB,
        desktop: testDesktop,
        firstBootSeconds: bootTimes[0],
        subsequentBootSeconds: bootTimes.slice(1),
      },
      null,
      2,
    ),
  );
  console.log(
    '\nPASS: real Linux, SSH, SFTP, NAT forwarding, reboot persistence, snapshot restore, legacy migration.',
  );
} finally {
  if (id) {
    await machines.stop(id, true).catch(() => {});
    await machines.delete(id).catch(() => {});
  }
  await machines.close();
  log.end();
  await finished(log);
  assert.equal(dirname(testRoot), resolve(tmpdir()));
  assert.ok(basename(testRoot).startsWith('sakura-smoke-'));
  await rm(testRoot, { recursive: true, force: true });
}
