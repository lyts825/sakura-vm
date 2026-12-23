/**
 * 模块职责：验证原生应用初始化前的策略附着及 SxS、Common Controls、.local 和冷初始化拒绝边界。
 * Module: Verify policy attachment before native application initialization and rejection boundaries for SxS, Common Controls, .local and cold initialization.
 * 设计思路：编译并驱动自有夹具，在私有 station、独立状态文件与精确出生身份范围内检查实际回执；本脚本会产生临时进程/资产，执行平台及编译器要求由入口校验定义。
 * Design: Compile/drive owned fixtures and check actual receipts within private stations, separate state files and exact process-birth identities. This script creates temporary processes/assets; entry checks define platform/compiler requirements.
 */
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID, createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, cp, copyFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { createInterface } from 'node:readline';
import { basename, dirname, join, resolve } from 'node:path';
import { NativeClipboard } from '../apps/controller/src/native-clipboard.ts';

assert.equal(process.platform, 'win32');
const bits = Number(process.argv[2] || '64');
assert.ok(bits === 32 || bits === 64);
const folder = resolve('.data/native-clipboard-test-temp/early-fixture-' + randomUUID());
await mkdir(folder, { recursive: true });
process.env.TEMP = process.env.TMP = resolve('.data/native-clipboard-test-temp');
const execute = promisify(execFile);
const compiler =
  bits === 32
    ? process.env.SAKURA_NATIVE_CLIPBOARD_CXX32 || resolve('.tools/mingw32-16.2.0/mingw32/bin/g++.exe')
    : process.env.SAKURA_NATIVE_CLIPBOARD_CXX || 'g++.exe';
const common = ['-std=c++17', '-O2', '-s', '-static', '-Wl,--no-insert-timestamp'];
const application = join(folder, 'early.exe'),
  holder = join(folder, 'station.exe'),
  probe = join(folder, 'EarlySakuraProbe.dll');
const importLibrary = join(folder, 'libEarlySakuraProbe.a');
const manifestApplication = join(folder, 'manifest.exe'),
  redirectApplication = join(folder, 'redirect.exe'),
  controlRedirectApplication = join(folder, 'common-controls-redirect.exe'),
  externalManifestApplication = join(folder, 'external-manifest.exe'),
  privateApplication = join(folder, 'private-assembly.exe'),
  privateRedirectApplication = join(folder, 'private-redirect.exe');
await execute(
  compiler,
  [
    ...common,
    '-shared',
    `-Wl,--out-implib,${importLibrary}`,
    resolve('native/windows-clipboard/fixture-early-dll.cpp'),
    '-o',
    probe,
    '-lole32',
  ],
  { windowsHide: true, timeout: 60000 },
);
await execute(
  compiler,
  [
    ...common,
    '-municode',
    resolve('native/windows-clipboard/fixture-early.cpp'),
    importLibrary,
    '-o',
    application,
    '-lole32',
  ],
  { windowsHide: true, timeout: 60000 },
);
await execute(
  compiler,
  [
    ...common,
    '-municode',
    resolve('native/windows-clipboard/fixture.cpp'),
    '-o',
    holder,
    '-lole32',
    '-luuid',
    '-lshell32',
    '-ladvapi32',
  ],
  { windowsHide: true, timeout: 60000 },
);
/**
 * 中文功能：建立本轮自有命名管道，解析夹具逐行 JSON 回执，暴露写入、等待与关闭入口。
 * English: Create an owned named pipe, parse line-delimited fixture JSON receipts, and expose write/wait/close operations.
 * 输入 / Inputs: 无 / none。
 * 结果：返回受控对象，公开字段包括 `pipe, next, write, close`；各分支以实际返回对象为准。
 * Result: Return a controlled object exposing fields such as `pipe, next, write, close`; the actual branch determines its shape.
 * 协作入口 / Collaborators: `randomUUID`, `createServer`, `server.on`.
 */
async function channel() {
  const pipe = '\\\\.\\pipe\\SakuraEarlyFixture.' + randomUUID();
  const server = createServer();
  let socket, lines;
  const queued = [],
    waiting = [];
  server.on('connection', /**
   * 中文功能：执行本模块中下述具体协作步骤，准备或观察本轮原生验收所需材料。
   * English: Perform the concrete collaboration steps below to prepare or observe material required by this native smoke run.
   * 输入 / Inputs: connection。
   * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
   * Result: No explicit result value; callers observe completion, state changes or an exception.
   * 状态影响 / State effects: `socket`, `lines`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `connection.destroy`, `createInterface`, `lines.on`, `socket.on`.
   */
  (connection) => {
    if (socket) {
      connection.destroy();
      return;
    }
    socket = connection;
    lines = createInterface({ input: socket });
    lines.on('line', (line) => {
      const value = JSON.parse(line);
      if (waiting.length) waiting.shift().resolve(value);
      else queued.push(value);
    });
    socket.on('close', () => {
      for (const item of waiting.splice(0)) item.reject(new Error('owned fixture channel closed'));
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(pipe, resolve);
  });
  return {
    pipe,
    /**
     * 中文功能：优先取已排队回执，否则登记等待者；关闭或超时通过本分支的拒绝路径结束等待。
     * English: Consume a queued receipt first or register a waiter; the implemented closure/timeout rejection path ends pending waits.
     * 输入 / Inputs: 无 / none。
     * 结果：返回分支计算值（`queued.length ? Promise.resolve(queued.shift()) : new Promise((resolve, reject) …`）。
     * Result: Return the branch-computed value (`queued.length ? Promise.resolve(queued.shift()) : new Promise((resolve, reject) …`).
     * 协作入口 / Collaborators: `Promise.resolve`, `queued.shift`.
     */
    next: () =>
      queued.length
        ? Promise.resolve(queued.shift())
        : new Promise(/**
         * 中文功能：执行本模块中下述具体协作步骤，准备或观察本轮原生验收所需材料。
         * English: Perform the concrete collaboration steps below to prepare or observe material required by this native smoke run.
         * 输入 / Inputs: resolve; reject。
         * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
         * Result: No explicit result value; callers observe completion, state changes or an exception.
         * 协作入口 / Collaborators: `setTimeout`, `waiting.push`.
         */
        (resolve, reject) => {
            const item = {
              /**
               * 中文功能：清除本等待者的超时定时器并完成其成功结果。
               * English: Clear this waiter's timeout and settle its successful result.
               * 输入 / Inputs: value。
               * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
               * Result: No explicit result value; callers observe completion, state changes or an exception.
               * 协作入口 / Collaborators: `clearTimeout`, `resolve`.
               */
              resolve: (value) => {
                clearTimeout(timer);
                resolve(value);
              },
              /**
               * 中文功能：清除本等待者的超时定时器并交付失败原因。
               * English: Clear this waiter's timeout and deliver its rejection reason.
               * 输入 / Inputs: error。
               * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
               * Result: No explicit result value; callers observe completion, state changes or an exception.
               * 协作入口 / Collaborators: `clearTimeout`, `reject`.
               */
              reject: (error) => {
                clearTimeout(timer);
                reject(error);
              },
            };
            const timer = setTimeout(() => {
              waiting.splice(waiting.indexOf(item), 1);
              reject(new Error('owned fixture response timeout'));
            }, 40000);
            waiting.push(item);
          }),
    /**
     * 中文功能：向当前夹具管道写入命令；连接未建立或已结束时按本表达式处理。
     * English: Write a command to the fixture pipe; this expression handles absent or ended connections.
     * 输入 / Inputs: value。
     * 结果：返回分支计算值（`socket?.write(value)`）。
     * Result: Return the branch-computed value (`socket?.write(value)`).
     * 协作入口 / Collaborators: `socket?.write`.
     */
    write: (value) => socket?.write(value),
    /**
     * 中文功能：关闭本夹具拥有的进程、流或管道；具体等待期限和强制终止条件以本函数分支为准。
     * English: Close processes, streams or pipes owned by this fixture; its branches define wait deadlines and forced-termination conditions.
     * 输入 / Inputs: 无 / none。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 协作入口 / Collaborators: `socket?.end`, `lines?.close`, `socket?.destroy`.
     */
    close: async () => {
      socket?.end();
      lines?.close();
      socket?.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
const windres = join(
  dirname(compiler.includes('/') || compiler.includes('\\') ? compiler : 'C:/Strawberry/c/bin/g++.exe'),
  'windres.exe',
);
/**
 * 中文功能：执行本模块中下述具体协作步骤，准备或观察本轮原生验收所需材料。
 * English: Perform the concrete collaboration steps below to prepare or observe material required by this native smoke run.
 * 输入 / Inputs: target; redirect = false; dependency; imports = importLibrary。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 协作入口 / Collaborators: `writeFile`, `xml.replaceAll`, `execute`, `resolve`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
async function manifestExecutable(target, redirect = false, dependency, imports = importLibrary) {
  const xml = target + '.resource.manifest',
    rc = xml + '.rc',
    object = xml + '.o';
  await writeFile(
    xml,
    `<?xml version="1.0" encoding="UTF-8"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
<assemblyIdentity type="win32" name="Sakura.EarlyFixture" version="1.0.0.0" processorArchitecture="*"/>
${redirect ? '<file name="user32.dll"/>' : dependency || '<dependency><dependentAssembly><assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="*" publicKeyToken="6595b64144ccf1df" language="*"/></dependentAssembly></dependency>'}
</assembly>`,
  );
  await writeFile(rc, `1 24 "${xml.replaceAll('\\', '/')}"\n`);
  await execute(windres, ['-i', rc, '-o', object, '-O', 'coff'], { windowsHide: true, timeout: 10000 });
  await execute(
    compiler,
    [
      ...common,
      '-municode',
      resolve('native/windows-clipboard/fixture-early.cpp'),
      imports,
      object,
      '-o',
      target,
      '-lole32',
    ],
    { windowsHide: true, timeout: 60000 },
  );
}
/**
 * 中文功能：执行本模块中下述具体协作步骤，准备或观察本轮原生验收所需材料。
 * English: Perform the concrete collaboration steps below to prepare or observe material required by this native smoke run.
 * 输入 / Inputs: target; redirect = false。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 协作入口 / Collaborators: `join`, `writeFile`, `basename`, `xml.replaceAll`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
async function privateAssembly(target, redirect = false) {
  const name = `Sakura.EarlyPrivate.${bits}${redirect ? '.Redirect' : ''}`,
    dll = join(folder, name + '.dll'),
    imports = dll + '.a',
    xml = dll + '.manifest',
    rc = xml + '.rc',
    object = xml + '.o',
    identity = `<assemblyIdentity type="win32" name="${name}" version="1.0.0.0" processorArchitecture="${bits === 64 ? 'amd64' : 'x86'}"/>`;
  await writeFile(
    xml,
    `<?xml version="1.0" encoding="UTF-8"?><assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">${identity}<file name="${redirect ? 'user32.dll' : basename(dll)}"/></assembly>`,
  );
  await writeFile(rc, `1 24 "${xml.replaceAll('\\', '/')}"\n`);
  await execute(windres, ['-i', rc, '-o', object, '-O', 'coff'], { windowsHide: true, timeout: 10000 });
  await execute(
    compiler,
    [
      ...common,
      '-shared',
      `-Wl,--out-implib,${imports}`,
      resolve('native/windows-clipboard/fixture-early-dll.cpp'),
      object,
      '-o',
      dll,
      '-lole32',
    ],
    { windowsHide: true, timeout: 60000 },
  );
  await manifestExecutable(
    target,
    false,
    `<dependency><dependentAssembly>${identity}</dependentAssembly></dependency>`,
    imports,
  );
}
await manifestExecutable(manifestApplication);
await manifestExecutable(redirectApplication, true);
await manifestExecutable(controlRedirectApplication, false, '<file name="comctl32.dll"/>');
await privateAssembly(privateApplication);
await privateAssembly(privateRedirectApplication, true);
await copyFile(application, externalManifestApplication);
await writeFile(
  externalManifestApplication + '.manifest',
  Buffer.from(
    '\ufeff<?xml version="1.0" encoding="UTF-16"?><assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0"><assemblyIdentity type="win32" name="Sakura.EarlyExternalFixture" version="1.0.0.0" processorArchitecture="*"/><file name="user&#x33;2.dll"/></assembly>',
    'utf16le',
  ),
);
const station = await channel();
const holding = spawn(holder, ['--launch', station.pipe], {
  windowsHide: true,
  shell: false,
  stdio: 'ignore',
});
const file = join(folder, 'native.json'),
  assets = resolve('.tools/native-clipboard');
const service = new NativeClipboard({ file, assets, interval: 0 });
const run = await channel();
let launched;
const sessions = [];
/**
 * 中文功能：配置带清单应用的内容摘要并启动，核对所有早期阶段已在私有 station 上应用策略及受保护 Common Controls。
 * English: Configure a manifest application digest and launch it, checking policy and protected Common Controls on the private station at every early phase.
 * 输入 / Inputs: identity; saved; application = manifestApplication。
 * 结果：返回受控对象，公开字段包括 `process, evidence`；各分支以实际返回对象为准。
 * Result: Return a controlled object exposing fields such as `process, evidence`; the actual branch determines its shape.
 * 协作入口 / Collaborators: `channel`, `sessions.push`, `createHash('sha256') .update(await readFile(application)) .digest`, `createHash('sha256') .update`.
 * 检查边界 / Checked boundaries: `assert.equal(evidence.pid, committed.process.pid)`; `assert.equal(evidence.created, committed.process.created)`.
 * 设计思路：将控制面提交身份与应用报告的 PID/创建时间交叉核对，不能只用配置成功代替初始化前已执行策略的证据。
 * Design: Cross-check control-plane committed identity with application-reported PID/creation time instead of treating successful configuration as proof of policy before initialization.
 */
async function manifestLaunch(identity, saved, application = manifestApplication) {
  const connection = await channel();
  sessions.push(connection);
  const sha256 = createHash('sha256')
    .update(await readFile(application))
    .digest('hex');
  await service.action({
    action: 'configure',
    version: service.view().version,
    settings: {
      enabled: true,
      applications: [
        ...service.view().settings.applications,
        {
          image: application,
          sha256,
          rule: { copy: false, paste: false, files: false, sensitive: true, maxTextBytes: 1048576 },
        },
      ],
    },
  });
  const committed = await service.action({
    action: 'launch',
    version: service.view().version,
    image: application,
    sha256,
    args: [
      `--early-station=${identity.station}`,
      `--early-owner=${saved.owner}`,
      `--early-pipe=${connection.pipe}`,
    ],
  });
  const evidence = await connection.next();
  assert.equal(evidence.pid, committed.process.pid);
  assert.equal(evidence.created, committed.process.created);
  assert.equal(evidence.phases.length, 4);
  for (const phase of evidence.phases) {
    assert.equal(phase.ready, true);
    assert.equal(phase.privateStation, true);
    assert.equal(phase.copyError, 5);
    assert.equal(phase.pasteError, 5);
    assert.equal(phase.protectedCommonControls, true);
  }
  return { process: committed.process, evidence };
}
/**
 * 中文功能：分别构造清单重定向、应用私有 comctl32 和策略私有 comctl32 情景，断言在应用初始化前拒绝。
 * English: Construct manifest-redirection, application-private comctl32 and policy-private comctl32 cases and assert rejection before application initialization.
 * 输入 / Inputs: identity; saved。
 * 结果：返回受控对象，公开字段包括 `cases, applicationInitializerNeverEntered, noChildCreated`；各分支以实际返回对象为准。
 * Result: Return a controlled object exposing fields such as `cases, applicationInitializerNeverEntered, noChildCreated`; the actual branch determines its shape.
 * 协作入口 / Collaborators: `join`, `rejectWith`, `mkdir`, `copyFile`.
 * 设计思路：各拒绝用例同时核对错误原因、入口标记未产生和 managed 记录数量不变；局部服务使用独立资产和 finally 清理，避免一个拒绝情景污染其他用例。
 * Design: Check rejection reason, absent entry marker and unchanged managed-record count together. A local service uses separate assets and finally cleanup so one rejection case does not contaminate others.
 */
async function rejectedCommonControls(identity, saved) {
  const marker = join(folder, 'must-not-enter-common-controls-redirected-initializer');
  const options = [
    `--early-station=${identity.station}`,
    `--early-owner=${saved.owner}`,
    `--early-pipe=${run.pipe}`,
    `--early-marker=${marker}`,
  ];
  const cases = [];
  /**
   * 中文功能：检查本轮真实原生回执和状态，以下断言摘录给出本函数具体核对的边界。
   * English: Check real native receipts/state from this run; assertion excerpts below identify the boundaries checked by this function.
   * 输入 / Inputs: selectedService; image; expression; name。
   * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
   * Result: No explicit result value; callers observe completion, state changes or an exception.
   * 协作入口 / Collaborators: `createHash('sha256') .update(await readFile(image)) .digest`, `createHash('sha256') .update`, `createHash`, `readFile`.
   * 检查边界 / Checked boundaries: `assert.rejects( selectedService.action({ action: 'launch', version: selectedService.view().version, image, sha256, args: options, …`; `assert.equal(existsSync(marker), false)`.
   * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
   * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
   */
  async function rejectWith(selectedService, image, expression, name) {
    const sha256 = createHash('sha256')
      .update(await readFile(image))
      .digest('hex');
    await selectedService.action({
      action: 'configure',
      version: selectedService.view().version,
      settings: {
        enabled: true,
        applications: [
          ...selectedService.view().settings.applications,
          {
            image,
            sha256,
            rule: { copy: false, paste: false, files: false, sensitive: true, maxTextBytes: 1048576 },
          },
        ],
      },
    });
    const stateFile = selectedService === service ? file : join(folder, 'local-controls-assets-native.json');
    const count = JSON.parse(await readFile(stateFile, 'utf8')).managed.length;
    let refusal;
    await assert.rejects(
      selectedService.action({
        action: 'launch',
        version: selectedService.view().version,
        image,
        sha256,
        args: options,
      }),
      (error) => {
        refusal = error.message;
        return expression.test(refusal);
      },
    );
    assert.equal(existsSync(marker), false);
    assert.equal(JSON.parse(await readFile(stateFile, 'utf8')).managed.length, count);
    cases.push({ name, refusal, applicationInitializerNeverEntered: true, noChildCreated: true });
  }
  await rejectWith(
    service,
    controlRedirectApplication,
    /manifest redirects/,
    'embedded-comctl32-redirection',
  );
  const local = join(folder, 'local-controls-application');
  await mkdir(local);
  const localApplication = join(local, 'early.exe');
  await copyFile(application, localApplication);
  await copyFile(probe, join(local, basename(probe)));
  await copyFile(probe, join(local, 'comctl32.dll'));
  await rejectWith(service, localApplication, /local Common Controls/, 'application-private-comctl32');
  const localAssets = join(folder, 'local-controls-assets');
  await cp(assets, localAssets, { recursive: true });
  await copyFile(probe, join(localAssets, 'comctl32.dll'));
  const localService = new NativeClipboard({
    file: join(folder, 'local-controls-assets-native.json'),
    assets: localAssets,
    interval: 0,
  });
  try {
    await localService.init();
    await rejectWith(localService, application, /local Common Controls/, 'policy-private-comctl32');
  } finally {
    await localService.close();
  }
  return { cases, applicationInitializerNeverEntered: true, noChildCreated: true };
}
/**
 * 中文功能：验证策略依赖的嵌入/外部/私有清单及 .local 重定向会在创建应用之前拒绝。
 * English: Verify that embedded/external/private manifests and .local redirections of policy dependencies are rejected before application creation.
 * 输入 / Inputs: identity; saved。
 * 结果：返回受控对象，公开字段包括 `policyDependencySxsRedirectRejected, externalUtf16CharacterReferenceRedi…, manifestError, externalManifestError, privateAssemblyResourceRedirectReje…, privateManifestError, dotLocalRejected, noApplicationInitializer, noChildCreated`；各分支以实际返回对象为准。
 * Result: Return a controlled object exposing fields such as `policyDependencySxsRedirectRejected, externalUtf16CharacterReferenceRedi…, manifestError, externalManifestError, privateAssemblyResourceRedirectReje…, privateManifestError, dotLocalRejected, noApplicationInitializer, noChildCreated`; the actual branch determines its shape.
 * 协作入口 / Collaborators: `join`, `createHash('sha256') .update(await readFile(redirectApplication)) .digest`, `createHash('sha256') .update`, `createHash`.
 * 检查边界 / Checked boundaries: `assert.rejects(service.action({ ...request, version: service.view().version }), (error) => { manifestError = error.message; return…`; `assert.equal(existsSync(marker), false)`.
 * 设计思路：每种变体使用真实文件或清单材料，拒绝后检查入口标记与持久记录均未改变；UTF-16 与字符引用变体避免把一种文本编码的解析结果推广至所有清单。
 * Design: Use real file/manifest material for each variant and check unchanged markers/persisted records after refusal. UTF-16 and character-reference variants avoid generalizing one text encoding to every manifest.
 */
async function rejectedRedirections(identity, saved) {
  const marker = join(folder, 'must-not-enter-redirected-initializer');
  const sha256 = createHash('sha256')
    .update(await readFile(redirectApplication))
    .digest('hex');
  await service.action({
    action: 'configure',
    version: service.view().version,
    settings: {
      enabled: true,
      applications: [
        ...service.view().settings.applications,
        {
          image: redirectApplication,
          sha256,
          rule: { copy: false, paste: false, files: false, sensitive: true, maxTextBytes: 1048576 },
        },
      ],
    },
  });
  const request = {
    action: 'launch',
    image: redirectApplication,
    sha256,
    args: [
      `--early-station=${identity.station}`,
      `--early-owner=${saved.owner}`,
      `--early-pipe=${run.pipe}`,
      `--early-marker=${marker}`,
    ],
  };
  const count = JSON.parse(await readFile(file, 'utf8')).managed.length;
  let manifestError;
  await assert.rejects(service.action({ ...request, version: service.view().version }), (error) => {
    manifestError = error.message;
    return /manifest redirects/.test(error.message);
  });
  assert.equal(existsSync(marker), false);
  assert.equal(JSON.parse(await readFile(file, 'utf8')).managed.length, count);
  await writeFile(redirectApplication + '.local', 'owned redirection refusal test');
  await assert.rejects(
    service.action({ ...request, version: service.view().version }),
    /\.local redirection/,
  );
  assert.equal(existsSync(marker), false);
  assert.equal(JSON.parse(await readFile(file, 'utf8')).managed.length, count);
  const externalHash = createHash('sha256')
    .update(await readFile(externalManifestApplication))
    .digest('hex');
  await service.action({
    action: 'configure',
    version: service.view().version,
    settings: {
      enabled: true,
      applications: [
        ...service.view().settings.applications,
        {
          image: externalManifestApplication,
          sha256: externalHash,
          rule: { copy: false, paste: false, files: false, sensitive: true, maxTextBytes: 1048576 },
        },
      ],
    },
  });
  let externalManifestError;
  await assert.rejects(
    service.action({
      ...request,
      image: externalManifestApplication,
      sha256: externalHash,
      version: service.view().version,
    }),
    (error) => {
      externalManifestError = error.message;
      return /manifest redirects/.test(error.message);
    },
  );
  assert.equal(existsSync(marker), false);
  assert.equal(JSON.parse(await readFile(file, 'utf8')).managed.length, count);
  const privateHash = createHash('sha256')
    .update(await readFile(privateRedirectApplication))
    .digest('hex');
  await service.action({
    action: 'configure',
    version: service.view().version,
    settings: {
      enabled: true,
      applications: [
        ...service.view().settings.applications,
        {
          image: privateRedirectApplication,
          sha256: privateHash,
          rule: { copy: false, paste: false, files: false, sensitive: true, maxTextBytes: 1048576 },
        },
      ],
    },
  });
  let privateManifestError;
  await assert.rejects(
    service.action({
      ...request,
      image: privateRedirectApplication,
      sha256: privateHash,
      version: service.view().version,
    }),
    (error) => {
      privateManifestError = error.message;
      return /manifest redirects/.test(error.message);
    },
  );
  assert.equal(existsSync(marker), false);
  assert.equal(JSON.parse(await readFile(file, 'utf8')).managed.length, count);
  return {
    policyDependencySxsRedirectRejected: true,
    externalUtf16CharacterReferenceRedirectRejected: true,
    manifestError,
    externalManifestError,
    privateAssemblyResourceRedirectRejected: true,
    privateManifestError,
    dotLocalRejected: true,
    noApplicationInitializer: true,
    noChildCreated: true,
  };
}
/**
 * 中文功能：构建摘要可验证但内部 build 身份不匹配的策略资产，验证冷启动不能进入应用初始化。
 * English: Build policy assets with verifiable digests but mismatched internal build identity, verifying cold launch cannot enter application initialization.
 * 输入 / Inputs: identity。
 * 结果：返回受控对象，公开字段包括 `mismatchedBuildRejected, applicationInitializerNeverEntered, jobCleaned, ownershipRetainedUntilReconciliatio…, previousCommittedProcessRetained, errorMessage, process`；各分支以实际返回对象为准。
 * Result: Return a controlled object exposing fields such as `mismatchedBuildRejected, applicationInitializerNeverEntered, jobCleaned, ownershipRetainedUntilReconciliatio…, previousCommittedProcessRetained, errorMessage, process`; the actual branch determines its shape.
 * 状态影响 / State effects: `entry.size`, `entry.sha256`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
 * 协作入口 / Collaborators: `join`, `cp`, `copyFile`, `resolve`.
 * 检查边界 / Checked boundaries: `assert.rejects( failed.action({ action: 'launch', version: failed.view().version, image: failedApplication, sha256, args: [ `--ear…`; `assert.equal(retained.length, 1, 'cold failure retains its durably saved ownership until reconciliation')`.
 * 设计思路：更新复制资产的清单大小和哈希，使失败针对策略内部身份与初始化，而非简单损坏文件摘要；同时核对启动拒绝、未产生入口标记及后续可恢复状态。
 * Design: Update copied manifest sizes/hashes so failure targets internal policy identity/initialization rather than a corrupt file digest; check launch rejection, absent entry marker and subsequent recoverable state.
 */
async function rejectedColdInitialization(identity) {
  const badAssets = join(folder, 'mismatched-assets');
  await cp(assets, badAssets, { recursive: true });
  const failedApplication = join(folder, 'failure.exe');
  await copyFile(application, failedApplication);
  const source = resolve('native/windows-clipboard'),
    minhook = join(source, 'vendor/minhook/src'),
    detours = join(source, 'vendor/detours/src');
  const name = `SakuraClipboardPolicy${bits === 32 ? '-x86' : ''}.dll`;
  await execute(
    compiler,
    [
      ...common,
      '-D__CRT__NO_INLINE',
      `-DSAKURA_CLIPBOARD_BUILD="${'f'.repeat(64)}"`,
      '-shared',
      '-Wl,--kill-at',
      join(source, 'policy.cpp'),
      join(source, 'early-policy.def'),
      ...['buffer.c', 'hook.c', 'trampoline.c', `hde/hde${bits}.c`].map((file) => join(minhook, file)),
      ...['detours.cpp', 'modules.cpp', 'disasm.cpp', 'image.cpp', 'creatwth.cpp'].map((file) =>
        join(detours, file),
      ),
      '-o',
      join(badAssets, name),
      '-luser32',
      '-lcomctl32',
      '-lole32',
      '-luuid',
    ],
    { windowsHide: true, timeout: 60000 },
  );
  const manifest = JSON.parse(await readFile(join(badAssets, 'native-clipboard.json'), 'utf8'));
  const bytes = await readFile(join(badAssets, name)),
    entry = manifest.files.find((file) => file.name === name);
  entry.size = bytes.length;
  entry.sha256 = createHash('sha256').update(bytes).digest('hex');
  await writeFile(join(badAssets, 'native-clipboard.json'), JSON.stringify(manifest));
  const failureFile = join(folder, 'failure-native.json'),
    marker = join(folder, 'must-not-enter-application-initialization');
  const sha256 = createHash('sha256')
    .update(await readFile(failedApplication))
    .digest('hex');
  const failed = new NativeClipboard({ file: failureFile, assets: badAssets, interval: 0 });
  try {
    await failed.init();
    await failed.action({
      action: 'configure',
      version: failed.view().version,
      settings: {
        enabled: true,
        applications: [
          {
            image: failedApplication,
            sha256,
            rule: { copy: false, paste: false, files: false, sensitive: true, maxTextBytes: 1048576 },
          },
        ],
      },
    });
    const saved = JSON.parse(await readFile(failureFile, 'utf8'));
    let errorMessage;
    await assert.rejects(
      failed.action({
        action: 'launch',
        version: failed.view().version,
        image: failedApplication,
        sha256,
        args: [
          `--early-station=${identity.station}`,
          `--early-owner=${saved.owner}`,
          `--early-pipe=${run.pipe}`,
          `--early-marker=${marker}`,
        ],
      }),
      (error) => {
        errorMessage = error.message;
        return /初始化|initializ|modules unavailable/.test(error.message);
      },
    );
    const retained = JSON.parse(await readFile(failureFile, 'utf8')).managed;
    assert.equal(retained.length, 1, 'cold failure retains its durably saved ownership until reconciliation');
    assert.equal(
      existsSync(marker),
      false,
      'the first application DLL TLS callback must never execute after cold policy rejection',
    );
    const helper = join(badAssets, `sakura-clipboard-controller${bits === 32 ? '-x86' : ''}.exe`);
    const inventory = JSON.parse(
      (await execute(helper, ['list'], { windowsHide: true, timeout: 5000 })).stdout,
    ).processes;
    assert.equal(
      inventory.some((item) => item.pid === retained[0].pid && item.created === retained[0].created),
      false,
      'only the newly owned failed child is cleaned up',
    );
    const status = JSON.parse(
      (
        await execute(helper, ['status', saved.owner, String(retained[0].pid), retained[0].created], {
          windowsHide: true,
          timeout: 5000,
        })
      ).stdout,
    );
    assert.equal(status.present, false);
    assert.equal(
      inventory.some(
        (item) => item.pid === launched.process.pid && item.created === launched.process.created,
      ),
      true,
      'the previously committed owned fixture remains alive',
    );
    await failed.action({ action: 'refresh' });
    assert.equal(JSON.parse(await readFile(failureFile, 'utf8')).managed.length, 0);
    return {
      mismatchedBuildRejected: true,
      applicationInitializerNeverEntered: true,
      jobCleaned: true,
      ownershipRetainedUntilReconciliation: true,
      previousCommittedProcessRetained: true,
      errorMessage,
      process: retained[0],
    };
  } finally {
    await failed.close();
  }
}
try {
  const identity = await station.next();
  assert.notEqual(identity.station.toLowerCase(), 'winsta0');
  await service.init();
  // Bind the owned native executable by the same digest method as normal UI use.
  const sha256 = createHash('sha256')
    .update(await readFile(application))
    .digest('hex');
  await service.action({
    action: 'configure',
    version: service.view().version,
    settings: {
      enabled: true,
      applications: [
        {
          image: application,
          sha256,
          rule: { copy: false, paste: false, files: false, sensitive: true, maxTextBytes: 1048576 },
        },
      ],
    },
  });
  const saved = JSON.parse(await readFile(file, 'utf8'));
  const pending = service.action({
    action: 'launch',
    version: service.view().version,
    image: application,
    sha256,
    args: [`--early-station=${identity.station}`, `--early-owner=${saved.owner}`, `--early-pipe=${run.pipe}`],
  });
  launched = await pending;
  const evidence = await run.next();
  assert.equal(evidence.pid, launched.process.pid);
  assert.equal(evidence.created, launched.process.created);
  assert.equal(evidence.phases.length, 4);
  for (const [index, phase] of evidence.phases.entries()) {
    assert.equal(phase.phase, index);
    assert.equal(phase.pid, evidence.pid);
    assert.equal(phase.created, evidence.created);
    assert.equal(
      phase.ready,
      true,
      `phase ${index} must observe ready policy before its first clipboard call`,
    );
    assert.equal(phase.active, true);
    assert.equal(phase.privateStation, true);
    assert.equal(phase.systemUser32, true);
    assert.equal(phase.systemOle32, true);
    assert.equal(phase.protectedCommonControls, true);
    assert.equal(phase.flags, 8);
    assert.equal(phase.copyError, 5);
    assert.equal(phase.pasteError, 5);
    assert.equal(phase.oleCopy, 0x80070005);
    assert.equal(phase.olePaste, 0x80070005);
    assert.equal(phase.copies, (index + 1) * 2);
    assert.equal(phase.pastes, (index + 1) * 2);
  }
  assert.equal(evidence.phases[0].thread, evidence.phases[1].thread);
  assert.notEqual(
    evidence.phases[0].thread,
    evidence.phases[3].thread,
    'DLL initializers execute in the loader bootstrap before the suspended main thread resumes',
  );
  const manifest = JSON.parse(await readFile(join(assets, 'native-clipboard.json'), 'utf8'));
  const normalManifest = await manifestLaunch(identity, saved);
  for (const phase of normalManifest.evidence.phases)
    assert.match(
      phase.commonControlsPath,
      /\\WinSxS\\(?:amd64|x86)_microsoft\.windows\.common-controls_6595b64144ccf1df_/i,
    );
  const privateManifest = await manifestLaunch(identity, saved, privateApplication);
  const commonControls = await rejectedCommonControls(identity, saved);
  const redirections = await rejectedRedirections(identity, saved);
  const coldFailure = await rejectedColdInitialization(identity);
  const proof = {
    bits,
    build: manifest.build,
    nativeFiles: manifest.files,
    station: identity.station,
    process: launched.process,
    phases: ['application-dll-tls', 'application-dll-main', 'executable-tls', 'wmain'],
    evidence,
    coldFailure,
    normalManifest,
    privateManifest,
    redirections,
    commonControls,
  };
  await writeFile(join(folder, 'early-proof.json'), JSON.stringify(proof, null, 2) + '\n');
  console.log(
    `Actual ${bits}-bit first application DLL TLS/DllMain and executable TLS clipboard calls were blocked under ready policy in a private window station.`,
  );
  console.log(
    `Actual ${bits}-bit cold build mismatch failed before the first application DLL TLS callback; its Job cleaned up, ownership was retained and the prior committed fixture survived.`,
  );
  console.log(`Early initialization proof: ${join(folder, 'early-proof.json')}`);
  console.log(
    `Actual ${bits}-bit protected WinSxS v6 Common Controls and embedded private assembly manifest launches passed; private application/policy comctl32.dll, Common Controls manifest, User32 SxS, UTF-16 sidecar, private assembly resource and .local redirection were refused before child creation.`,
  );
} finally {
  run.write('exit\n');
  for (const connection of sessions) connection.write('exit\n');
  station.write('exit\n');
  await service.close();
  await Promise.all([run.close(), station.close(), ...sessions.map((connection) => connection.close())]);
  if (holding.exitCode === null)
    await new Promise((resolve) => {
      holding.once('exit', resolve);
      setTimeout(() => {
        holding.kill();
        resolve();
      }, 5000).unref();
    });
}
