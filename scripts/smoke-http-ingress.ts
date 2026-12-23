/** 烟雾验收：验证真实 QEMU NAT 的 HTTP/HTTPS 入口、证书轮换、mTLS 和停止实例拒绝。
 * Smoke acceptance for real QEMU NAT HTTP/HTTPS ingress, certificate rotation, mTLS and stopped-VM refusal. */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { request as secureRequest } from 'node:https';
import { ingressAlias } from '../packages/contracts/src/http-ingress.ts';
import { setTimeout as delay } from 'node:timers/promises';
import { generate } from 'selfsigned';

const directory = await mkdtemp(join(tmpdir(), 'sakura-http-ingress-smoke-'));
assert.equal(dirname(directory), resolve(tmpdir()));
assert.ok(basename(directory).startsWith('sakura-http-ingress-smoke-'));
process.env.SAKURA_DATA_DIR = directory;
process.env.SAKURA_IMAGE_PATH = resolve('.data/images/alpine-3.23.qcow2');
const { Machines } = await import('../apps/controller/src/machines.ts');
const { HttpIngress } = await import('../apps/controller/src/http-ingress.ts');
const { IngressCertificates } = await import('../apps/controller/src/ingress-certificates.ts');
const { createRuntime } = await import('../apps/controller/src/runtime.ts');
const { freePort } = await import('../apps/controller/src/qmp.ts');
const machines = new Machines(await createRuntime());
await machines.init();
const certificates = new IngressCertificates(join(directory, 'certificates.json'));
await certificates.init();
const ingress = new HttpIngress(machines, join(directory, 'ingress.json'), certificates);
/** 访问本机 /app，使用给定 CA 严格验证 TLS，可提供 SNI 和客户端证书；收集完整正文和状态，TLS/连接失败拒绝。
 * Request local /app with strict TLS validation from the supplied CA and optional SNI/client certificate; collect body/status and reject TLS/connection failures. */
async function secureGet(port: number, ca: string, hostname?: string, client?: { cert: string; key: string }) {
  return new Promise<{ status: number; body: string }>(/** 以指定 CA 和可选客户端证书发起独立 HTTPS 请求，可同时控制 SNI/Host；收集完整响应状态/正文，TLS 或连接错误拒绝，保持服务端证书校验。
 * Issue an isolated HTTPS request using the supplied CA/optional client certificate and controlled SNI/Host; collect status/full body, reject TLS/connection errors and retain server-certificate verification. */ (resolve, reject) => {
    const req = secureRequest(
      {
        hostname: '127.0.0.1', port, path: '/app', ca, rejectUnauthorized: true, agent: false,
        ...(hostname ? { servername: hostname, headers: { host: `${hostname}:${port}` } } : {}),
        ...(client || {}),
      },
      async (response) => {
        const chunks: Buffer[] = [];
        for await (const chunk of response) chunks.push(chunk);
        resolve({ status: response.statusCode || 0, body: Buffer.concat(chunks).toString() });
      },
    );
    req.on('error', reject);
    req.end();
  });
}
try {
  let forward = await freePort(),
    listener = await freePort(),
    secureListener = await freePort();
  while (listener === forward) listener = await freePort();
  while (secureListener === forward || secureListener === listener) secureListener = await freePort();
  const vm = await machines.create({
    name: 'http-ingress-smoke',
    memoryMiB: 512,
    cpus: 2,
    diskGiB: 4,
    forwards: [{ name: 'web', host: forward, guest: 8080 }],
  });
  await machines.start(vm.id);
  const deadline = Date.now() + 270000;
  while (machines.state(vm.id) !== 'running') {
    assert.equal(machines.state(vm.id), 'starting', machines.logs.get(vm.id));
    assert.ok(Date.now() < deadline, machines.logs.get(vm.id));
    await delay(200);
  }
  const web = await machines.exec(
    vm.id,
    "set -e\napk add --no-cache python3\nmkdir -p /workspace/web\nprintf 'Sakura ingress proof' > /workspace/web/index.html\nnohup python3 -m http.server 8080 --bind 0.0.0.0 --directory /workspace/web </dev/null >/tmp/sakura-http.log 2>&1 &",
    300000,
  );
  assert.equal(web.code, 0, web.stderr);
  let upstreamReady = false;
  for (let attempt = 0; attempt < 40; attempt++) {
    upstreamReady = await fetch(`http://127.0.0.1:${forward}/`)
      .then((response) => response.status === 200)
      .catch(() => false);
    if (upstreamReady) break;
    await delay(250);
  }
  assert.equal(upstreamReady, true, '客户机 HTTP 服务没有通过 QEMU 端口转发就绪');
  await ingress.init();
  const view = await ingress.action({
    action: 'save',
    entry: {
      name: 'web',
      listenPort: listener,
      pathPrefix: '/app',
      vmId: vm.id,
      upstreamPort: forward,
      healthPath: '/',
      stripPrefix: true,
    },
  });
  assert.equal(view.entries.length, 1);
  const response = await fetch(`http://127.0.0.1:${listener}/app`);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'Sakura ingress proof');
  const secureView = await ingress.action({
    action: 'save',
    entry: {
      name: 'secure-web', protocol: 'https', listenPort: secureListener, pathPrefix: '/app',
      vmId: vm.id, upstreamPort: forward, healthPath: '/', stripPrefix: true,
    },
  });
  assert.equal(secureView.entries.length, 2);
  const firstCertificate = certificates.view().certificate;
  assert.ok(firstCertificate);
  assert.deepEqual(await secureGet(secureListener, firstCertificate.pem), {
    status: 200, body: 'Sakura ingress proof',
  });
  const aliasEntry = (await ingress.action({
    action: 'save',
    entry: {
      name: 'domain-web', protocol: 'https', domainAlias: true, listenPort: secureListener,
      pathPrefix: '/app', vmId: vm.id, upstreamPort: forward, healthPath: '/', stripPrefix: true,
    },
  })).entries.find((entry) => entry.name === 'domain-web');
  assert.ok(aliasEntry);
  const aliasHost = ingressAlias(aliasEntry.id);
  const aliasCertificate = certificates.view().certificate;
  assert.ok(aliasCertificate);
  assert.deepEqual(await secureGet(secureListener, aliasCertificate.pem, aliasHost), {
    status: 200, body: 'Sakura ingress proof',
  });
  const rotatedCertificate = (await certificates.action({ action: 'rotate' })).certificate;
  assert.ok(rotatedCertificate);
  assert.notEqual(rotatedCertificate.fingerprint256, firstCertificate.fingerprint256);
  assert.deepEqual(await secureGet(secureListener, rotatedCertificate.pem), {
    status: 200, body: 'Sakura ingress proof',
  });
  assert.equal((await secureGet(secureListener, rotatedCertificate.pem, aliasHost)).status, 200);
  await assert.rejects(secureGet(secureListener, firstCertificate.pem));
  const clientCertificate = await generate([{ name: 'commonName', value: 'Sakura smoke client' }], {
    keyType: 'ec', curve: 'P-256', algorithm: 'sha256',
    notBeforeDate: new Date(Date.now() - 3600000),
    notAfterDate: new Date(Date.now() + 86400000),
    extensions: [
      { name: 'basicConstraints', cA: false, critical: true },
      { name: 'keyUsage', digitalSignature: true, critical: true },
      { name: 'extKeyUsage', clientAuth: true },
    ],
  });
  await ingress.action({ action: 'save', entry: {
    id: secureView.entries.find((entry) => entry.name === 'secure-web')!.id,
    name: 'secure-web', protocol: 'https', listenPort: secureListener, pathPrefix: '/app',
    vmId: vm.id, upstreamPort: forward, healthPath: '/', stripPrefix: true,
    clientAuth: { currentPem: clientCertificate.cert },
  } });
  assert.equal((await secureGet(secureListener, rotatedCertificate.pem)).status, 403);
  assert.deepEqual(await secureGet(secureListener, rotatedCertificate.pem, undefined,
    { cert: clientCertificate.cert, key: clientCertificate.private }), {
    status: 200, body: 'Sakura ingress proof',
  });
  assert.equal((await secureGet(secureListener, rotatedCertificate.pem, aliasHost)).status, 200);
  const checked = await ingress.action({ action: 'check', id: view.entries[0].id });
  assert.equal(checked.entries[0].health.status, 'healthy');
  await machines.stop(vm.id);
  assert.equal((await fetch(`http://127.0.0.1:${listener}/app`)).status, 503);
  assert.equal((await secureGet(secureListener, rotatedCertificate.pem, undefined,
    { cert: clientCertificate.cert, key: clientCertificate.private })).status, 503);
  assert.equal((await secureGet(secureListener, rotatedCertificate.pem, aliasHost)).status, 503);
  console.log('Real QEMU NAT to HTTP/HTTPS and local-domain ingress, certificate rotation, mTLS, health check and stopped-instance refusal passed.');
} finally {
  await ingress.close();
  await certificates.close();
  await machines.close();
  await rm(directory, { recursive: true, force: true });
}
