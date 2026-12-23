/**
 * 模块职责：回归验证模块，围绕 `host-lifecycle` 组织输入、可观察结果与失败边界；用例标题和断言定义最终验收条件。
 * Module: Regression verification for `host-lifecycle`. Arrange inputs, observable results and failure boundaries; case titles and assertions define acceptance.
 * 阅读方式：先看本模块的情景与夹具，再沿具名辅助函数、受控接口和复杂回调阅读；测试替身与模型不构成真实资源隔离的证明。
 * Reading guide: Start with cases/fixtures, then follow named helpers, controlled interfaces and complex callbacks. Test substitutes and models do not attest real resource isolation.
 * 重点情景 / Key scenarios: failed initialization cleans partial resources in dependency order and continues after failure; transferring runtime ownership avoids double disposal, equal-priority resources close in reverse order.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter, once } from 'node:events';
import { connect, Server as TcpServer, type Socket } from 'node:net';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer } from 'node:http';
import { listenHttpServer } from '../apps/controller/src/http-listener.ts';
import { ClosePhase, ResourceScope } from '../apps/controller/src/resource-scope.ts';
import { installControllerShutdown } from '../apps/controller/src/controller-shutdown.ts';
import { HostRuntime } from '../apps/controller/src/host-runtime/governor.ts';
import { OperationTracker, requestScope } from '../apps/controller/src/operation-scope.ts';

test('draining rejects new pipelined requests, including guest and extension routes, while admitted reads finish', async t => {
  const { startApplicationHttp } = await import('../apps/controller/src/application-http.ts');
  const { PluginManager } = await import('../apps/controller/src/plugin-manager.ts');
  const { PORT } = await import('../apps/controller/src/paths.ts');
  // Use a kernel-assigned loopback port; keep the Host header expected by the real request validator.
  let listener!: TcpServer;
  const listen = TcpServer.prototype.listen;
  t.mock.method(TcpServer.prototype, 'listen', function (this: TcpServer) {
    listener = this;
    return Reflect.apply(listen, this, [0, '127.0.0.1']);
  }, { times: 1 });
  const scope = new ResourceScope({ owner: 'test:http-shutdown' }), plugins = new PluginManager();
  const events = new EventEmitter(), deadline = AbortSignal.timeout(10_000);
  const hold = once(events, 'release'), teardown = once(events, 'finish');
  const active = once(events, 'active', { signal: deadline }), drained = once(events, 'drain', { signal: deadline });
  const pipelined = once(events, 'pipelined', { signal: deadline });
  const requests = ['GET /api/vms', 'POST /api/guest/interop', 'OPTIONS /api/extension/connect'];
  let reads = 0, late = 0;
  const machines = Object.assign(new EventEmitter(), {
    live: new Map(), records: new Map(), async list() {
      if (++reads === requests.length) events.emit('active');
      await hold;
      return [];
    },
  });
  const services = { machines, plugins, features: { enabled: new Set() }, engine: {}, token: 'test-token',
    access: { enabled: false }, session: { requireUnlocked() {} }, connectionHooks: {}, onSessionChange() {}, acceptRequests() {} };
  scope.defer('running-service', () => { events.emit('drain'); return teardown; }, ClosePhase.services);
  const sockets: Socket[] = [];
  try {
    await startApplicationHttp(services as unknown as Parameters<typeof startApplicationHttp>[0], scope);
    const address = listener.address();
    assert.ok(address && typeof address === 'object');
    listener.on('request', () => {
      if (scope.signal.aborted && ++late === requests.length) events.emit('pipelined');
    });
    const wire = (line: string, connection: string) =>
      `${line} HTTP/1.1\r\nHost: 127.0.0.1:${PORT}\r\nX-Sakura-Token: test-token\r\nContent-Length: 0\r\nConnection: ${connection}\r\n\r\n`;
    const responses = requests.map(() => '');
    for (let i = 0; i < requests.length; i++) {
      const socket = connect(address.port, '127.0.0.1');
      sockets.push(socket);
      socket.on('data', bytes => { responses[i] += bytes.toString(); });
      await once(socket, 'connect', { signal: deadline });
      socket.write(wire('GET /api/vms', 'keep-alive'));
    }
    await active;
    const closing = scope.close();
    await drained;
    sockets.forEach((socket, i) => socket.write(wire(requests[i], 'close')));
    await pipelined;
    const ended = Promise.all(sockets.map(socket => once(socket, 'end', { signal: deadline })));
    events.emit('release');
    await ended;
    assert.equal(reads, requests.length);
    for (const response of responses) {
      assert.deepEqual([...response.matchAll(/HTTP\/1\.1 (\d+)/g)].map(match => match[1]), ['200', '503']);
      assert.match(response, /"code":"SERVICE_NOT_READY"/);
    }
    events.emit('finish');
    await closing;
  } finally {
    events.emit('release');
    events.emit('finish');
    for (const socket of sockets) socket.destroy();
    await scope.close();
    await plugins.system.close();
  }
});

test('WebSocket upgrades refuse shutdown before and during admission, preserving live authentication order', async () => {
  const { attachApplicationWebSocket } = await import('../apps/controller/src/application-websocket.ts');
  const server = new EventEmitter(), events = new EventEmitter(), closing = new AbortController();
  const started = once(events, 'preparing'), release = once(events, 'release');
  let locked = true, authorized = false, sameOrigin = true, hold = false, checks = 0, opened = 0;
  const context = {
    server, shutdown: closing.signal, allowedRequest: () => sameOrigin,
    session: { requireUnlocked() { if (locked) throw Error('locked'); } },
    gateway: {
      async prepare() {
        checks++;
        if (!authorized) throw Error('forbidden');
        if (hold) { events.emit('preparing'); await release; }
        return { declaration: { socketChannel: 'events' } };
      },
      resolve: () => ({ parameters: {} }),
    },
    socketAuthorization: () => ({ role: 'owner' }),
    ws: { handleUpgrade(_request: unknown, socket: { end(text: string): void }) { opened++; socket.end('accepted'); } },
  };
  attachApplicationWebSocket(context as unknown as Parameters<typeof attachApplicationWebSocket>[0]);
  const upgrade = () => new Promise<string>(done => {
    const socket = { destroyed: false, end: done, write: done, destroy() { this.destroyed = true; } };
    server.emit('upgrade', { url: '/ws/events?token=fixture' }, socket, Buffer.alloc(0));
  });
  assert.match(await upgrade(), /423 Locked/);
  assert.equal(checks, 0);
  locked = false;
  assert.match(await upgrade(), /403 Forbidden/);
  authorized = true; sameOrigin = false;
  assert.match(await upgrade(), /403 Forbidden/);
  sameOrigin = true;
  assert.equal(await upgrade(), 'accepted');
  hold = true;
  const pending = upgrade();
  await started;
  closing.abort();
  events.emit('release');
  assert.match(await pending, /403 Forbidden/);
  const before = checks;
  assert.match(await upgrade(), /403 Forbidden/);
  assert.equal(checks, before);
  assert.equal(opened, 1);
});

test('process exit attempts guest shutdown once and retains failed plugin and machine receipts', async () => {
  for (const refuses of [false, true]) {
    const runtime = new HostRuntime({ budgets: {} });
    const scope = new ResourceScope({ registry: runtime, owner: 'test:shutdown' });
    const events: string[] = [];
    let recovered = false;
    scope.defer('features', () => {
      events.push('features');
      if (!recovered) throw new Error('plugin cleanup unconfirmed');
    }, ClosePhase.plugins, ['machines', 'network']);
    scope.defer('machines', () => {
      events.push('machines');
      if (refuses && !recovered) throw new Error('guest stop unconfirmed');
    }, ClosePhase.machines, ['network']);
    scope.defer('recovery-directory', () => events.push('record'), ClosePhase.audit - 1);
    scope.defer('network', () => events.push('network'), ClosePhase.transport);
    await assert.rejects(scope.close({ requiredAtProcessExit: 'machines' }), (error: AggregateError) => {
      assert.deepEqual(error.errors.map(failure => failure.cause.message),
        refuses ? ['plugin cleanup unconfirmed', 'guest stop unconfirmed'] : ['plugin cleanup unconfirmed']);
      return true;
    });
    assert.deepEqual(events, ['features', 'machines', 'record']);
    assert.deepEqual(runtime.snapshot().resources.map(resource => resource.label).sort(),
      refuses ? ['features', 'machines', 'network'] : ['features', 'network']);
    recovered = true;
    await scope.retryCleanup();
    assert.deepEqual(events.slice(3), refuses ? ['features', 'machines', 'network'] : ['features', 'network']);
    runtime.close();
  }
});

test('ordinary in-process cleanup retains the original machine provider for plugin retry', async () => {
  const runtime = new HostRuntime({ budgets: {} }), scope = new ResourceScope({ registry: runtime });
  const events: string[] = [];
  let recovered = false;
  scope.defer('features', () => {
    events.push('features');
    if (!recovered) throw new Error('plugin cleanup unconfirmed');
  }, ClosePhase.plugins, ['machines']);
  scope.defer('machines', () => events.push('machines'), ClosePhase.machines);
  await assert.rejects(scope.close(), AggregateError);
  assert.deepEqual(events, ['features']);
  recovered = true;
  await scope.retryCleanup();
  assert.deepEqual(events, ['features', 'features', 'machines']);
  runtime.close();
});

test('private IPC validates shutdown messages and waits for the same close after signals or parent loss', async t => {
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});
  for (const mode of ['command', 'disconnect', 'already-disconnected', 'unmanaged'] as const) {
    const events = new EventEmitter(), replies: unknown[] = [], exits: number[] = [];
    const control = Object.assign(events, {
      env: mode === 'unmanaged' ? {} : { SAKURA_LAUNCHER_IPC: '1' },
      connected: mode !== 'already-disconnected',
      send(message: { type: 'sakura:control-ready'; version: 1 }, delivered: (error: Error | null) => void) {
        assert.ok(events.listenerCount('SIGTERM') && events.listenerCount('message') && events.listenerCount('disconnect'));
        replies.push(message);
        delivered(null);
        return true;
      },
      exit(code: number) { exits.push(code); },
    });
    let finish!: () => void, calls = 0;
    const work = new Promise<void>(resolve => { finish = resolve; });
    const shutdown = installControllerShutdown(async () => {
      ++calls;
      await work;
      if (mode === 'disconnect') throw new Error('plugin cleanup unconfirmed');
    }, control);
    if (mode === 'unmanaged') {
      events.emit('message', { type: 'sakura:shutdown', version: 1 });
      events.emit('disconnect');
      assert.equal(shutdown.requested, false);
      assert.deepEqual(replies, []);
      events.emit('SIGINT');
    } else if (mode === 'already-disconnected') {
      assert.deepEqual(replies, []);
      assert.equal(shutdown.requested, true);
    } else {
      assert.deepEqual(replies, [{ type: 'sakura:control-ready', version: 1 }]);
      for (const invalid of [null, { type: 'sakura:shutdown', version: '1' },
        { type: 'sakura:shutdown', version: 2 }, { type: 'sakura:shutdown', version: 1, extra: true }])
        events.emit('message', invalid);
      assert.equal(shutdown.requested, false);
      if (mode === 'command') events.emit('message', { type: 'sakura:shutdown', version: 1 });
      else events.emit('disconnect');
    }
    assert.equal(shutdown.requested, true);
    events.emit('SIGTERM');
    const closing = shutdown.request();
    assert.equal(shutdown.request(), closing);
    await Promise.resolve();
    assert.equal(calls, 1);
    assert.deepEqual(exits, []);
    finish();
    await closing;
    assert.deepEqual(exits, [mode === 'disconnect' ? 1 : 0]);
    shutdown.detach();
    assert.equal(events.eventNames().length, 0);
  }
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: 无 / none。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: failed initialization cleans partial resources in dependency order and continues after failure
 * 协作入口 / Collaborators: `scope.own`, `assert.rejects`, `partial.init`, `scope.close`.
 * 检查边界 / Checked boundaries: `assert.rejects(partial.init(), /start/)`; `assert.equal(scope.close(), closing)`.
 */
test('failed initialization cleans partial resources in dependency order and continues after failure', async () => {
  const scope = new ResourceScope(),
    events: string[] = [];
  scope.own(
    'runtime',
    {
      /**
       * 中文功能：执行夹具或受控资源的关闭、释放或收尾步骤，供清理断言及退出路径复用。
       * English: Close, release or finalize fixture-controlled resources for cleanup assertions and exit paths.
       * 输入 / Inputs: 无 / none。
       * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
       * Result: No explicit result value; callers observe completion, state changes or an exception.
       * 验证场景 / Scenario: failed initialization cleans partial resources in dependency order and continues after failure
       * 协作入口 / Collaborators: `events.push`.
       */
      close() {
        events.push('runtime');
      },
    },
    30,
  );
  scope.own(
    'plugins',
    {
      /**
       * 中文功能：执行夹具或受控资源的关闭、释放或收尾步骤，供清理断言及退出路径复用。
       * English: Close, release or finalize fixture-controlled resources for cleanup assertions and exit paths.
       * 输入 / Inputs: 无 / none。
       * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
       * Result: No explicit result value; callers observe completion, state changes or an exception.
       * 验证场景 / Scenario: failed initialization cleans partial resources in dependency order and continues after failure
       * 失败 / Failure: `new Error('cleanup')`；异常由调用者或用例断言接收 / The caller or test assertions observe the exception.
       * 协作入口 / Collaborators: `events.push`.
       */
      close() {
        events.push('plugins');
        throw new Error('cleanup');
      },
    },
    20,
  );
  const partial = scope.own(
    'listener',
    {
      /**
       * 中文功能：提供可控的失败路径，使调用者的拒绝、保留或恢复行为能够被断言。
       * English: Provide a controlled failure path so caller rejection, retention or recovery can be asserted.
       * 输入 / Inputs: 无 / none。
       * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
       * Result: No explicit result value; callers observe completion, state changes or an exception.
       * 验证场景 / Scenario: failed initialization cleans partial resources in dependency order and continues after failure
       * 失败 / Failure: `new Error('start')`；异常由调用者或用例断言接收 / The caller or test assertions observe the exception.
       * 协作入口 / Collaborators: `events.push`.
       */
      async init() {
        events.push('partial-init');
        throw new Error('start');
      },
      /**
       * 中文功能：执行夹具或受控资源的关闭、释放或收尾步骤，供清理断言及退出路径复用。
       * English: Close, release or finalize fixture-controlled resources for cleanup assertions and exit paths.
       * 输入 / Inputs: 无 / none。
       * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
       * Result: No explicit result value; callers observe completion, state changes or an exception.
       * 验证场景 / Scenario: failed initialization cleans partial resources in dependency order and continues after failure
       * 协作入口 / Collaborators: `events.push`.
       */
      close() {
        events.push('listener');
      },
    },
    10,
  );
  await assert.rejects(partial.init(), /start/);
  const closing = scope.close();
  assert.equal(scope.close(), closing);
  await assert.rejects(closing, (error: AggregateError) => {
    assert.equal(error.errors.length, 1);
    assert.match(error.errors[0].message, /plugins/);
    assert.match(error.errors[0].cause.message, /cleanup/);
    return true;
  });
  assert.deepEqual(events, ['partial-init', 'listener', 'plugins', 'runtime']);
  assert.throws(() => scope.defer('late', () => {}), /closing/);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: 无 / none。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: transferring runtime ownership avoids double disposal, equal-priority resources close in reverse order
 * 协作入口 / Collaborators: `scope.defer`, `disown`, `scope.close`, `assert.deepEqual`.
 * 检查边界 / Checked boundaries: `assert.deepEqual(events, ['transport', 'machines'])`.
 */
test('transferring runtime ownership avoids double disposal, equal-priority resources close in reverse order', async () => {
  const scope = new ResourceScope(),
    events: string[] = [];
  const disown = scope.defer('runtime', () => events.push('old-owner'));
  scope.defer('machines', () => events.push('machines'));
  disown();
  scope.defer('transport', () => events.push('transport'));
  await scope.close();
  await scope.close();
  assert.deepEqual(events, ['transport', 'machines']);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: 无 / none。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: operation accounting survives failure, nested work and repeated release
 * 协作入口 / Collaborators: `tracker.enter`, `assert.rejects`, `tracker.run`, `assert.equal`.
 * 检查边界 / Checked boundaries: `assert.rejects( tracker.run(async () => { assert.equal(tracker.active, 2); throw new Error('operation failed'); }), /operation fai…`; `assert.equal(tracker.active, 1)`.
 */
test('operation accounting survives failure, nested work and repeated release', async () => {
  const tracker = new OperationTracker(),
    release = tracker.enter();
  await assert.rejects(
    tracker.run(async () => {
      assert.equal(tracker.active, 2);
      throw new Error('operation failed');
    }),
    /operation failed/,
  );
  assert.equal(tracker.active, 1);
  release();
  release();
  assert.equal(tracker.active, 0);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: 无 / none。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: request disconnect cancels work and releasing the scope removes both listeners
 * 协作入口 / Collaborators: `Object.assign`, `requestScope`, `res.emit`, `assert.equal`.
 * 检查边界 / Checked boundaries: `assert.equal(scope.signal.aborted, true)`; `assert.equal(req.listenerCount('aborted'), 0)`.
 */
test('request disconnect cancels work and releasing the scope removes both listeners', () => {
  const req = Object.assign(new EventEmitter(), { aborted: false }) as unknown as IncomingMessage;
  const res = Object.assign(new EventEmitter(), {
    destroyed: false,
    writableFinished: false,
  }) as unknown as ServerResponse;
  const scope = requestScope(req, res);
  res.emit('close');
  assert.equal(scope.signal.aborted, true);
  scope.dispose();
  scope.dispose();
  assert.equal(req.listenerCount('aborted'), 0);
  assert.equal(res.listenerCount('close'), 0);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: 无 / none。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: a failed HTTP bind rejects startup and releases temporary event listeners
 * 协作入口 / Collaborators: `createServer`, `candidate.listeners`, `listenHttpServer`, `occupied.address`.
 * 检查边界 / Checked boundaries: `assert.rejects(listenHttpServer(candidate, port, '127.0.0.1'), { code: 'EADDRINUSE' })`; `assert.equal(candidate.listenerCount('error'), 0)`.
 * 设计思路：将结果验证与 `finally` 收尾分离，正常完成和失败都经过相同收尾入口。
 * Design: Separate result verification from finally-based finalization so success and failure share the same finalization entry.
 */
test('a failed HTTP bind rejects startup and releases temporary event listeners', async () => {
  const occupied = createServer(),
    candidate = createServer();
  const initialListening = candidate.listeners('listening');
  try {
    await listenHttpServer(occupied, 0, '127.0.0.1');
    const port = (occupied.address() as { port: number }).port;
    await assert.rejects(listenHttpServer(candidate, port, '127.0.0.1'), { code: 'EADDRINUSE' });
    assert.equal(candidate.listenerCount('error'), 0);
    assert.deepEqual(candidate.listeners('listening'), initialListening);
    assert.equal(candidate.listening, false);
  } finally {
    await new Promise<void>((resolve) => occupied.close(() => resolve()));
    candidate.close();
  }
});
