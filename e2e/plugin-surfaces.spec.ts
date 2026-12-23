/**
 * 模块职责：浏览器回归模块，围绕 `plugin-surfaces` 组织输入、可观察结果与失败边界；用例标题和断言定义最终验收条件。
 * Module: Browser regression for `plugin-surfaces`. Arrange inputs, observable results and failure boundaries; case titles and assertions define acceptance.
 * 阅读方式：先看本模块的情景与夹具，再沿具名辅助函数、受控接口和复杂回调阅读；测试替身与模型不构成真实资源隔离的证明。
 * Reading guide: Start with cases/fixtures, then follow named helpers, controlled interfaces and complex callbacks. Test substitutes and models do not attest real resource isolation.
 * 重点情景 / Key scenarios: backup file recovery selects encrypted backups, clears passwords, downloads verified files and cancels on mobile; read-only rescue runs reviewed commands, retains downloadable artifacts, refreshes history and cancels on mobile.
 */
import { expect, test, type Page } from '@playwright/test';
import { readFile, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { SessionLock } from '../apps/controller/src/session-lock';
import { Webhooks } from '../apps/controller/src/webhooks';
import { AutomationRules } from '../apps/controller/src/automation-rules';
import { FeatureRollouts } from '../apps/controller/src/feature-rollouts';
import { HostPeers } from '../apps/controller/src/host-peers';
import { createServer as createTcpServer } from 'node:net';
import { LocalAssistant, assistantRequest } from '../apps/controller/src/local-assistant';
import { capabilityViews } from '../apps/controller/src/capability-definitions';
import { PLUGINS, PLUGIN_PACKS, emptySelection } from '../packages/contracts/src/plugins.ts';
import { apiBrowserPage, apiDocument } from '../apps/controller/src/openapi.ts';
import { generateSdk } from '../apps/controller/src/sdk.ts';
import { graphqlInfo, GraphApi, querySnapshot } from '../apps/controller/src/graphql-api.ts';
import type { Machines } from '../apps/controller/src/machines.ts';
import { NativeIntegration } from '../apps/controller/src/native-integration.ts';
import { NativeClipboard } from '../apps/controller/src/native-clipboard.ts';
import { WebSocketServer, type WebSocket as NodeWebSocket } from 'ws';
import { GoldenImages } from '../apps/controller/src/golden-images.ts';
import { Jobs } from '../apps/controller/src/jobs.ts';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createHash, randomUUID } from 'node:crypto';
import { Rescue } from '../apps/controller/src/rescue';
import { setTimeout as delay } from 'node:timers/promises';
import { EventEmitter } from 'node:events';
import { BackupRecovery } from '../apps/controller/src/backup-recovery';
import { SignedBundles } from '../apps/controller/src/signed-bundles';
import { ingressAlias } from '../packages/contracts/src/http-ingress.ts';
import { defaultClipboardPolicies } from '../packages/contracts/src/clipboard-policy.ts';

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: backup file recovery selects encrypted backups, clears passwords, downloads verified files and cancels on mobile
 * 状态影响 / State effects: `hold`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
 * 协作入口 / Collaborators: `mkdtemp`, `join`, `tmpdir`, `expect(resolve(directory).startsWith(resolve(tmpdir()) + sep)).toBe`.
 * 设计思路：将结果验证与 `finally` 收尾分离，正常完成和失败都经过相同收尾入口。
 * Design: Separate result verification from finally-based finalization so success and failure share the same finalization entry.
 */
test('backup file recovery selects encrypted backups, clears passwords, downloads verified files and cancels on mobile', async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), 'sakura-recovery-browser-'));
  expect(resolve(directory).startsWith(resolve(tmpdir()) + sep)).toBe(true);
  const file = join(directory, 'backup.sakura');
  await writeFile(file, 'fixture');
  const backupId = randomUUID(),
    artifactId = randomUUID();
  const item = {
    id: backupId,
    createdAt: new Date().toISOString(),
    bytes: 123,
    checksum: 'a'.repeat(64),
    encrypted: true,
  };
  let hold = false,
    cleaned = 0;
  const machines = Object.assign(new EventEmitter(), {
    /**
     * 中文功能：读取或解析本组夹具的可观察状态，供业务调用或后续断言使用。
     * English: Read or resolve observable fixture state for business calls or subsequent assertions.
     * 输入 / Inputs: 无 / none。
     * 结果：返回分支计算值（`vm`）。
     * Result: Return the branch-computed value (`vm`).
     * 验证场景 / Scenario: backup file recovery selects encrypted backups, clears passwords, downloads verified files and cancels on mobile
     */
    get: () => vm,
    /**
     * 中文功能：核对测试输入、权威证据或输出条件；具体判定、断言或拒绝方式由函数体规定。
     * English: Check test inputs, authority evidence or output conditions; the body defines its decision, assertion or rejection behavior.
     * 输入 / Inputs: 无 / none。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 验证场景 / Scenario: backup file recovery selects encrypted backups, clears passwords, downloads verified files and cancels on mobile
     */
    requireUnlocked: () => {},
    /**
     * 中文功能：核对测试输入、权威证据或输出条件；具体判定、断言或拒绝方式由函数体规定。
     * English: Check test inputs, authority evidence or output conditions; the body defines its decision, assertion or rejection behavior.
     * 输入 / Inputs: 无 / none。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 验证场景 / Scenario: backup file recovery selects encrypted backups, clears passwords, downloads verified files and cancels on mobile
     */
    requireStopped: () => {},
    /**
     * 中文功能：计算或提供本组用例需要的受控结果，供调用者继续执行或进行断言。
     * English: Compute or supply the controlled result required by this suite for subsequent execution or assertions.
     * 输入 / Inputs: _id: string; signal: AbortSignal; phase: (value: string) => void; run: (id: string, signal: AbortSignal) => Promise<void>。
     * 结果：返回分支计算值（`await run('temporary', signal)`），以 Promise 交付。
     * Result: Return the branch-computed value (`await run('temporary', signal)`) through a Promise.
     * 验证场景 / Scenario: backup file recovery selects encrypted backups, clears passwords, downloads verified files and cancels on mobile
     * 协作入口 / Collaborators: `phase`, `delay`, `run`.
     */
    withRescue: async (
      _id: string,
      signal: AbortSignal,
      phase: /**
       * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
       * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
       * 输入 / Inputs: value: string。
       * 结果：由声明的返回类型规定结果；实现责任由测试提供者承担。
       * Result: The declared return type defines the result; its test provider supplies the implementation.
       */
      (value: string) => void,
      run: /**
       * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
       * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
       * 输入 / Inputs: id: string; signal: AbortSignal。
       * 结果：由声明的返回类型规定结果；实现责任由测试提供者承担。
       * Result: The declared return type defines the result; its test provider supplies the implementation.
       */
      (id: string, signal: AbortSignal) => Promise<void>,
    ) => {
      phase('只读连接备份磁盘');
      try {
        if (hold) await delay(60000, undefined, { signal });
        return await run('temporary', signal);
      } finally {
        cleaned++;
      }
    },
    /**
     * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
     * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
     * 输入 / Inputs: 无 / none。
     * 结果：返回分支计算值（`({ code: 0, stdout: '', stderr: '' })`），以 Promise 交付。
     * Result: Return the branch-computed value (`({ code: 0, stdout: '', stderr: '' })`) through a Promise.
     * 验证场景 / Scenario: backup file recovery selects encrypted backups, clears passwords, downloads verified files and cancels on mobile
     */
    exec: async () => ({ code: 0, stdout: '', stderr: '' }),
  }) as unknown as Machines;
  const service = new BackupRecovery(
    machines,
    {
      /**
       * 中文功能：提供可控的失败路径，使调用者的拒绝、保留或恢复行为能够被断言。
       * English: Provide a controlled failure path so caller rejection, retention or recovery can be asserted.
       * 输入 / Inputs: _id: string; backup: string; password: string; _signal: AbortSignal; work: (file: string) => Promise<void>。
       * 结果：返回分支计算值（`work(file)`），以 Promise 交付。
       * Result: Return the branch-computed value (`work(file)`) through a Promise.
       * 验证场景 / Scenario: backup file recovery selects encrypted backups, clears passwords, downloads verified files and cancels on mobile
       * 失败 / Failure: `new Error('备份解密密码不正确')`；异常由调用者或用例断言接收 / The caller or test assertions observe the exception.
       * 协作入口 / Collaborators: `expect(backup).toBe`, `expect`, `work`.
       */
      withVerifiedFile: async (
        _id: string,
        backup: string,
        password: string,
        _signal: AbortSignal,
        work: /**
         * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
         * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
         * 输入 / Inputs: file: string。
         * 结果：由声明的返回类型规定结果；实现责任由测试提供者承担。
         * Result: The declared return type defines the result; its test provider supplies the implementation.
         */
        (file: string) => Promise<void>,
      ) => {
        expect(backup).toBe(backupId);
        if (password !== 'browser-password') throw new Error('备份解密密码不正确');
        return work(file);
      },
    } as any,
    {
      /**
       * 中文功能：计算或提供本组用例需要的受控结果，供调用者继续执行或进行断言。
       * English: Compute or supply the controlled result required by this suite for subsequent execution or assertions.
       * 输入 / Inputs: input: Readable; _signal: AbortSignal; work: (disk: string) => Promise<void>。
       * 结果：返回分支计算值（`work('temporary-disk')`），以 Promise 交付。
       * Result: Return the branch-computed value (`work('temporary-disk')`) through a Promise.
       * 验证场景 / Scenario: backup file recovery selects encrypted backups, clears passwords, downloads verified files and cancels on mobile
       * 协作入口 / Collaborators: `work`.
       */
      withDisk: async (input: Readable, _signal: AbortSignal, work: /**
       * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
       * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
       * 输入 / Inputs: disk: string。
       * 结果：由声明的返回类型规定结果；实现责任由测试提供者承担。
       * Result: The declared return type defines the result; its test provider supplies the implementation.
       */
      (disk: string) => Promise<void>) => {
        for await (const _chunk of input) {
        }
        return work('temporary-disk');
      },
    } as any,
    new Jobs(),
    {
      /**
       * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
       * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
       * 输入 / Inputs: 无 / none。
       * 结果：返回列表形式的受控数据，供调用者遍历或比较。
       * Result: Return controlled data as a list for iteration or comparison.
       * 验证场景 / Scenario: backup file recovery selects encrypted backups, clears passwords, downloads verified files and cancels on mobile
       */
      storagePaths: () => [directory],
      /**
       * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
       * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
       * 输入 / Inputs: 无 / none。
       * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
       * Result: No explicit result value; callers observe completion, state changes or an exception.
       * 验证场景 / Scenario: backup file recovery selects encrypted backups, clears passwords, downloads verified files and cancels on mobile
       */
      prune: async () => {},
      /**
       * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
       * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
       * 输入 / Inputs: _id: string; _run: string; cwd: string; paths: string[]; save: (value: unknown) => void。
       * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
       * Result: No explicit result value; callers observe completion, state changes or an exception.
       * 验证场景 / Scenario: backup file recovery selects encrypted backups, clears passwords, downloads verified files and cancels on mobile
       * 协作入口 / Collaborators: `expect(cwd).toBe`, `expect`, `save`, `'a'.repeat`.
       */
      collect: async (
        _id: string,
        _run: string,
        cwd: string,
        paths: string[],
        save: /**
         * 中文功能：改变测试状态或保存受控输入，为后续调用和故障分支安排条件。
         * English: Change test state or save controlled input to arrange conditions for later calls and fault branches.
         * 输入 / Inputs: value: unknown。
         * 结果：由声明的返回类型规定结果；实现责任由测试提供者承担。
         * Result: The declared return type defines the result; its test provider supplies the implementation.
         */
        (value: unknown) => void,
      ) => {
        expect(cwd).toBe('/mnt/source');
        for (const path of paths)
          save({ id: artifactId, name: 'readme.txt', path, bytes: 8, sha256: 'a'.repeat(64) });
      },
      /**
       * 中文功能：读取或解析本组夹具的可观察状态，供业务调用或后续断言使用。
       * English: Read or resolve observable fixture state for business calls or subsequent assertions.
       * 输入 / Inputs: 无 / none。
       * 结果：返回分支计算值（`({ id: artifactId, name: 'readme.txt', path: 'workspace/readme.txt', bytes: 8, s…`），以 Promise 交付。
       * Result: Return the branch-computed value (`({ id: artifactId, name: 'readme.txt', path: 'workspace/readme.txt', bytes: 8, s…`) through a Promise.
       * 验证场景 / Scenario: backup file recovery selects encrypted backups, clears passwords, downloads verified files and cancels on mobile
       * 协作入口 / Collaborators: `'a'.repeat`, `Buffer.from('restored').toString`, `Buffer.from`.
       */
      download: async () => ({
        id: artifactId,
        name: 'readme.txt',
        path: 'workspace/readme.txt',
        bytes: 8,
        sha256: 'a'.repeat(64),
        base64: Buffer.from('restored').toString('base64'),
      }),
    } as any,
  );
  try {
    await app(page, ['snapshots', 'transfers', 'backups', 'secrets'], true);
    await page.route('**/api/vms/*/backups', (route) =>
      route.fulfill({
        json: {
          policy: { enabled: false, intervalHours: 24, keep: 7, maxGiB: 32 },
          items: [item],
          bytes: 123,
          job: null,
          waitingForShutdown: false,
        },
      }),
    );
    await page.route('**/api/vms/*/backup-recovery**', async (route) => {
      const url = new URL(route.request().url());
      const json = url.pathname.endsWith('/artifact')
        ? await service.artifact(vm.id, url.searchParams.get('run')!, url.searchParams.get('artifact')!)
        : route.request().method() === 'GET'
          ? service.view(vm.id)
          : service.run(vm.id, route.request().postDataJSON());
      await route.fulfill({ json });
    });
    await page.route('**/api/jobs/*/cancel', async (route) => {
      service.jobs.cancel(vm.id);
      await service.jobs.wait(vm.id);
      await route.fulfill({ json: { ok: true } });
    });
    await page.getByRole('tab', { name: '快照', exact: true }).click();
    const panel = page.getByRole('region', { name: '备份文件恢复', exact: true });
    await panel.getByRole('combobox', { name: '恢复来源备份', exact: true }).selectOption(backupId);
    await panel
      .getByRole('textbox', { name: '要恢复的文件（每行一个相对根目录的路径）', exact: true })
      .fill('workspace/readme.txt');
    await panel.getByLabel('文件恢复解密密码', { exact: true }).fill('wrong-password');
    await panel.getByRole('button', { name: '提取备份文件', exact: true }).click();
    await expect(panel.getByText('备份解密密码不正确', { exact: true })).toBeVisible();
    await expect(panel.getByLabel('文件恢复解密密码', { exact: true })).toHaveValue('');
    await panel.getByLabel('文件恢复解密密码', { exact: true }).fill('browser-password');
    await panel.getByRole('button', { name: '提取备份文件', exact: true }).click();
    await expect(panel.getByText('已完成', { exact: true })).toBeVisible();
    expect(JSON.stringify(service.view(vm.id))).not.toContain('browser-password');
    const download = page.waitForEvent('download');
    await panel.getByRole('button', { name: /下载恢复文件 workspace\/readme.txt/ }).click();
    const saved = await download;
    expect((await readFile((await saved.path())!)).toString()).toBe('restored');
    await page.reload();
    await expect(panel.getByText('已完成', { exact: true })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    hold = true;
    await panel.getByRole('combobox', { name: '恢复来源备份', exact: true }).selectOption(backupId);
    await panel
      .getByRole('textbox', { name: '要恢复的文件（每行一个相对根目录的路径）', exact: true })
      .fill('workspace/' + 'long-name-'.repeat(25) + '.txt');
    await panel.getByLabel('文件恢复解密密码', { exact: true }).fill('browser-password');
    await panel.getByRole('button', { name: '提取备份文件', exact: true }).click();
    await expect(panel.getByRole('button', { name: '取消文件恢复', exact: true })).toBeVisible();
    await panel.getByRole('button', { name: '取消文件恢复', exact: true }).click();
    await expect(panel.getByText('已取消', { exact: true })).toBeVisible();
    expect(cleaned).toBe(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await service.close();
    await rm(directory, { recursive: true, force: true });
  }
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: read-only rescue runs reviewed commands, retains downloadable artifacts, refreshes history and cancels on mobile
 * 状态影响 / State effects: `hold`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
 * 协作入口 / Collaborators: `randomUUID`, `app`, `page.route`, `page.getByRole('tab', { name: '快照', exact: true }).click`.
 * 设计思路：将结果验证与 `finally` 收尾分离，正常完成和失败都经过相同收尾入口。
 * Design: Separate result verification from finally-based finalization so success and failure share the same finalization entry.
 */
test('read-only rescue runs reviewed commands, retains downloadable artifacts, refreshes history and cancels on mobile', async ({
  page,
}) => {
  let hold = false,
    cleaned = 0;
  const commands: string[] = [];
  const machines = {
    /**
     * 中文功能：读取或解析本组夹具的可观察状态，供业务调用或后续断言使用。
     * English: Read or resolve observable fixture state for business calls or subsequent assertions.
     * 输入 / Inputs: 无 / none。
     * 结果：返回分支计算值（`vm`）。
     * Result: Return the branch-computed value (`vm`).
     * 验证场景 / Scenario: read-only rescue runs reviewed commands, retains downloadable artifacts, refreshes history and cancels on mobile
     */
    get: () => vm,
    /**
     * 中文功能：核对测试输入、权威证据或输出条件；具体判定、断言或拒绝方式由函数体规定。
     * English: Check test inputs, authority evidence or output conditions; the body defines its decision, assertion or rejection behavior.
     * 输入 / Inputs: 无 / none。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 验证场景 / Scenario: read-only rescue runs reviewed commands, retains downloadable artifacts, refreshes history and cancels on mobile
     */
    requireUnlocked: () => {},
    /**
     * 中文功能：核对测试输入、权威证据或输出条件；具体判定、断言或拒绝方式由函数体规定。
     * English: Check test inputs, authority evidence or output conditions; the body defines its decision, assertion or rejection behavior.
     * 输入 / Inputs: 无 / none。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 验证场景 / Scenario: read-only rescue runs reviewed commands, retains downloadable artifacts, refreshes history and cancels on mobile
     */
    requireStopped: () => {},
    /**
     * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
     * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
     * 输入 / Inputs: 无 / none。
     * 结果：返回布尔判定，供用例选择路径或核对受控条件。
     * Result: Return a boolean decision for path selection or controlled-condition assertions.
     * 验证场景 / Scenario: read-only rescue runs reviewed commands, retains downloadable artifacts, refreshes history and cancels on mobile
     */
    isBusy: () => false,
    /**
     * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
     * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
     * 输入 / Inputs: _id: string; signal: AbortSignal; phase: (text: string) => void; run: (id: string, signal: AbortSignal) => Promise<void>。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 验证场景 / Scenario: read-only rescue runs reviewed commands, retains downloadable artifacts, refreshes history and cancels on mobile
     * 协作入口 / Collaborators: `phase`, `run`.
     */
    withRescue: async (
      _id: string,
      signal: AbortSignal,
      phase: /**
       * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
       * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
       * 输入 / Inputs: text: string。
       * 结果：由声明的返回类型规定结果；实现责任由测试提供者承担。
       * Result: The declared return type defines the result; its test provider supplies the implementation.
       */
      (text: string) => void,
      run: /**
       * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
       * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
       * 输入 / Inputs: id: string; signal: AbortSignal。
       * 结果：由声明的返回类型规定结果；实现责任由测试提供者承担。
       * Result: The declared return type defines the result; its test provider supplies the implementation.
       */
      (id: string, signal: AbortSignal) => Promise<void>,
    ) => {
      phase('启动临时救援系统');
      try {
        await run('rescue-test', signal);
      } finally {
        cleaned++;
      }
    },
    /**
     * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
     * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
     * 输入 / Inputs: _id: string; command: string; _timeout: number; signal: AbortSignal; log: (text: string) => void。
     * 结果：返回受控对象，公开字段包括 `code, stdout, stderr`；各分支以实际返回对象为准。
     * Result: Return a controlled object exposing fields such as `code, stdout, stderr`; the actual branch determines its shape.
     * 验证场景 / Scenario: read-only rescue runs reviewed commands, retains downloadable artifacts, refreshes history and cancels on mobile
     * 协作入口 / Collaborators: `command.startsWith`, `commands.push`, `log`, `delay`.
     */
    exec: async (
      _id: string,
      command: string,
      _timeout: number,
      signal: AbortSignal,
      log: /**
       * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
       * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
       * 输入 / Inputs: text: string。
       * 结果：由声明的返回类型规定结果；实现责任由测试提供者承担。
       * Result: The declared return type defines the result; its test provider supplies the implementation.
       */
      (text: string) => void,
    ) => {
      if (command.startsWith('cd /workspace')) {
        commands.push(command);
        log('救援诊断已执行\n');
        if (hold) await delay(60000, undefined, { signal });
      }
      return { code: 0, stdout: '', stderr: '' };
    },
  } as unknown as Machines;
  const artifactId = randomUUID();
  const service = new Rescue(machines, new Jobs(), {
    /**
     * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
     * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
     * 输入 / Inputs: 无 / none。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 验证场景 / Scenario: read-only rescue runs reviewed commands, retains downloadable artifacts, refreshes history and cancels on mobile
     */
    prune: async () => {},
    /**
     * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
     * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
     * 输入 / Inputs: _id: string; _run: string; _cwd: string; paths: string[]; saved: (item: unknown) => void。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 验证场景 / Scenario: read-only rescue runs reviewed commands, retains downloadable artifacts, refreshes history and cancels on mobile
     * 协作入口 / Collaborators: `saved`, `'a'.repeat`.
     */
    collect: async (
      _id: string,
      _run: string,
      _cwd: string,
      paths: string[],
      saved: /**
       * 中文功能：改变测试状态或保存受控输入，为后续调用和故障分支安排条件。
       * English: Change test state or save controlled input to arrange conditions for later calls and fault branches.
       * 输入 / Inputs: item: unknown。
       * 结果：由声明的返回类型规定结果；实现责任由测试提供者承担。
       * Result: The declared return type defines the result; its test provider supplies the implementation.
       */
      (item: unknown) => void,
    ) => {
      for (const path of paths) saved({ id: artifactId, name: path, path, bytes: 9, sha256: 'a'.repeat(64) });
    },
    /**
     * 中文功能：读取或解析本组夹具的可观察状态，供业务调用或后续断言使用。
     * English: Read or resolve observable fixture state for business calls or subsequent assertions.
     * 输入 / Inputs: 无 / none。
     * 结果：返回分支计算值（`({ id: artifactId, name: 'report.txt', path: 'report.txt', bytes: 9, sha256: 'a'…`），以 Promise 交付。
     * Result: Return the branch-computed value (`({ id: artifactId, name: 'report.txt', path: 'report.txt', bytes: 9, sha256: 'a'…`) through a Promise.
     * 验证场景 / Scenario: read-only rescue runs reviewed commands, retains downloadable artifacts, refreshes history and cancels on mobile
     * 协作入口 / Collaborators: `'a'.repeat`, `Buffer.from('recovered').toString`, `Buffer.from`.
     */
    download: async () => ({
      id: artifactId,
      name: 'report.txt',
      path: 'report.txt',
      bytes: 9,
      sha256: 'a'.repeat(64),
      base64: Buffer.from('recovered').toString('base64'),
    }),
  } as any);
  try {
    await app(page, ['snapshots', 'transfers'], true);
    await page.route('**/api/vms/*/rescue**', /**
     * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
     * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
     * 输入 / Inputs: route。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 验证场景 / Scenario: read-only rescue runs reviewed commands, retains downloadable artifacts, refreshes history and cancels on mobile
     * 协作入口 / Collaborators: `route.request().url`, `route.request`, `url.pathname.endsWith`, `service.artifact`.
     * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
     * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
     */
    async (route) => {
      const url = new URL(route.request().url());
      try {
        const json = url.pathname.endsWith('/artifact')
          ? await service.artifact(vm.id, url.searchParams.get('run')!, url.searchParams.get('artifact')!)
          : route.request().method() === 'GET'
            ? service.view(vm.id)
            : service.run(vm.id, route.request().postDataJSON());
        await route.fulfill({ json });
      } catch (error) {
        await route.fulfill({ status: 400, json: { error: (error as Error).message } });
      }
    });
    await page.route('**/api/jobs/*/cancel', async (route) => {
      service.jobs.cancel(vm.id);
      await service.jobs.wait(vm.id);
      await route.fulfill({ json: { ok: true } });
    });
    await page.getByRole('tab', { name: '快照', exact: true }).click();
    const panel = page.getByRole('region', { name: '只读救援', exact: true });
    await panel
      .getByRole('textbox', { name: '检查命令', exact: true })
      .fill('cp /mnt/source/etc/os-release /workspace/report.txt');
    await panel.getByLabel('保存产物（每行一个相对路径）', { exact: true }).fill('report.txt');
    await panel.getByRole('button', { name: '启动只读救援', exact: true }).click();
    await expect(panel.getByText('已完成', { exact: true })).toBeVisible();
    expect(commands[0]).toContain('cp /mnt/source/etc/os-release /workspace/report.txt');
    const downloaded = page.waitForEvent('download');
    await panel.getByRole('button', { name: /下载 report.txt/ }).click();
    const file = await downloaded;
    expect(file.suggestedFilename()).toBe('report.txt');
    expect((await readFile((await file.path())!)).toString()).toBe('recovered');
    await page.reload();
    await expect(panel.getByText('已完成', { exact: true })).toBeVisible();
    hold = true;
    await page.setViewportSize({ width: 390, height: 844 });
    await panel.getByLabel('自动只读挂载源文件系统', { exact: true }).uncheck();
    await panel.getByRole('textbox', { name: '检查命令', exact: true }).fill('sleep 600');
    await panel.getByRole('button', { name: '启动只读救援', exact: true }).click();
    await expect(panel.getByRole('button', { name: '取消救援', exact: true })).toBeVisible();
    await panel.getByRole('button', { name: '取消救援', exact: true }).click();
    await expect(panel.getByText('已取消', { exact: true })).toBeVisible();
    expect(cleaned).toBe(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await service.close();
  }
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: snapshot comparison selects historical and current states, shows file changes and downloads the report
 * 协作入口 / Collaborators: `app`, `randomUUID`, `'a'.repeat`, `'b'.repeat`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('snapshot comparison selects historical and current states, shows file changes and downloads the report', async ({
  page,
}) => {
  await app(page, ['snapshots', 'transfers'], true);
  const snapshotId = randomUUID(),
    jobId = randomUUID();
  const result = {
    from: snapshotId,
    to: 'current',
    partition: 0,
    path: '/workspace',
    diskChanged: true,
    counts: { before: 2, after: 2, added: 1, removed: 1, modified: 1 },
    added: [{ path: '/workspace/new.txt', type: 'file', bytes: 3, sha256: 'a'.repeat(64) }],
    removed: [{ path: '/workspace/old.txt', type: 'file', bytes: 3, sha256: 'b'.repeat(64) }],
    modified: [
      {
        path: '/workspace/change.txt',
        before: { path: '/workspace/change.txt', type: 'file', bytes: 3, sha256: 'c'.repeat(64) },
        after: { path: '/workspace/change.txt', type: 'file', bytes: 4, sha256: 'd'.repeat(64) },
      },
    ],
    checkedAt: new Date().toISOString(),
  };
  let submitted: any;
  await page.route('**/api/vms', (route) =>
    route.fulfill({
      json: [
        { ...vm, snapshots: [{ id: snapshotId, name: 'baseline', createdAt: new Date().toISOString() }] },
      ],
    }),
  );
  await page.route('**/api/vms/*/snapshot-diff', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: route.request().method() === 'POST' ? { id: jobId, status:…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: route.request().method() === 'POST' ? { id: jobId, status:…`).
   * 验证场景 / Scenario: snapshot comparison selects historical and current states, shows file changes and downloads the report
   * 状态影响 / State effects: `submitted`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.request().postDataJSON`, `route.fulfill`.
   */
  (route) => {
    if (route.request().method() === 'POST') submitted = route.request().postDataJSON();
    return route.fulfill({
      json:
        route.request().method() === 'POST'
          ? { id: jobId, status: 'running', startedAt: new Date().toISOString() }
          : {
              runs: submitted
                ? [
                    {
                      id: jobId,
                      status: 'done',
                      log: '比较完成',
                      startedAt: new Date().toISOString(),
                      result: { bytes: 100, sha256: 'a'.repeat(64) },
                    },
                  ]
                : [],
            },
    });
  });
  await page.route('**/api/jobs/*/result', (route) => route.fulfill({ json: result }));
  await page.reload();
  await page.getByRole('tab', { name: '快照', exact: true }).click();
  const panel = page.getByRole('region', { name: '快照差异' });
  await expect(panel.getByLabel('起点快照')).toHaveValue(snapshotId);
  await panel.getByRole('button', { name: '比较快照', exact: true }).click();
  await expect
    .poll(() => submitted)
    .toEqual({ from: snapshotId, to: 'current', path: '/workspace', partition: 0 });
  await expect(panel.getByText(/磁盘内容：不同/)).toBeVisible();
  await panel.getByText('修改文件（1）').click();
  await expect(panel.getByText('/workspace/change.txt')).toBeVisible();
  const download = page.waitForEvent('download');
  await panel.getByRole('button', { name: '下载完整差异 JSON' }).click();
  const file = await download;
  expect(JSON.parse((await readFile((await file.path())!)).toString()).counts.modified).toBe(1);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: snapshot branch merge submits a reviewed three-way merge into a new instance
 * 协作入口 / Collaborators: `app`, `randomUUID`, `page.route`, `page.reload`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('snapshot branch merge submits a reviewed three-way merge into a new instance', async ({ page }) => {
  await app(page, ['snapshots', 'transfers'], true);
  const sourceVmId = randomUUID(), snapshotId = randomUUID(), jobId = randomUUID();
  let submitted: any;
  await page.route('**/api/vms', (route) => route.fulfill({ json: [{ ...vm,
    branchOrigin: { sourceVmId, snapshotId, createdAt: new Date().toISOString() },
  }] }));
  await page.route(`**/api/vms/${vm.id}`, (route) => route.fulfill({ json: { ...vm,
    branchOrigin: { sourceVmId, snapshotId, createdAt: new Date().toISOString() },
  } }));
  await page.route('**/api/vms/*/snapshot-merge', (route) => {
    if (route.request().method() === 'POST') submitted = route.request().postDataJSON();
    return route.fulfill({ json: route.request().method() === 'POST'
      ? { id: jobId, status: 'running', startedAt: new Date().toISOString() }
      : { branchOrigin: { sourceVmId, snapshotId, createdAt: new Date().toISOString() },
        sourceName: 'original', runs: submitted ? [{ id: jobId, status: 'done', log: '合并完成',
          startedAt: new Date().toISOString(), result: { bytes: 100, sha256: 'a'.repeat(64) } }] : [] } });
  });
  await page.route('**/api/jobs/*/result', (route) => route.fulfill({ json: {
    mode: 'apply', branchVmId: vm.id, targetVmId: sourceVmId, snapshotId,
    path: '/workspace', applied: ['/workspace/new.txt'], conflicts: [], already: [],
    mergedVmId: randomUUID(), checkedAt: new Date().toISOString(),
  } }));
  await page.reload();
  await page.getByRole('tab', { name: '快照', exact: true }).click();
  const panel = page.getByRole('region', { name: '快照分支合并' });
  await expect(panel.getByText(/此实例从 original 的快照克隆/)).toBeVisible();
  await panel.getByLabel('合并实例名称').fill('merged-copy');
  await panel.getByRole('button', { name: '合并到新实例' }).click();
  await expect.poll(() => submitted).toEqual({ mode: 'apply', name: 'merged-copy',
    path: '/workspace', partition: 0 });
  await expect(panel.getByText(/新实例 ID/)).toBeVisible();
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: running instance creates a filesystem-consistent online snapshot from the snapshot tab
 * 协作入口 / Collaborators: `app`, `randomUUID`, `page.route`, `page.reload`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('running instance creates a filesystem-consistent online snapshot from the snapshot tab', async ({ page }) => {
  await app(page, ['snapshots'], true);
  const id = randomUUID();
  let submitted: any;
  await page.route('**/api/vms', (route) => route.fulfill({ json: [{ ...vm,
    status: 'running', poweredOn: true,
    snapshots: submitted ? [{ id, name: submitted.name, createdAt: new Date().toISOString(),
      consistency: 'filesystem' }] : [],
  }] }));
  await page.route('**/api/vms/*/snapshots', (route) => {
    submitted = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: { id, name: submitted.name,
      consistency: 'filesystem', createdAt: new Date().toISOString() } });
  });
  await page.reload();
  await page.getByRole('tab', { name: '快照', exact: true }).click();
  await expect(page.getByLabel(/包含 RAM 与运行中进程/)).toBeDisabled();
  await page.getByLabel('新快照名称').fill('before-upgrade');
  await page.getByRole('button', { name: '创建在线快照' }).click();
  await expect.poll(() => submitted).toEqual({ name: 'before-upgrade', online: true });
  await expect(page.getByText('文件系统一致性')).toBeVisible();
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: TCG instance saves and restores a RAM and process snapshot
 * 协作入口 / Collaborators: `app`, `randomUUID`, `page.route`, `page.reload`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('TCG instance saves and restores a RAM and process snapshot', async ({ page }) => {
  await app(page, ['snapshots'], true);
  const id = randomUUID();
  let submitted: any;
  let restored: any;
  await page.route('**/api/vms', (route) => route.fulfill({ json: [{ ...vm,
    status: 'running', poweredOn: true, activeAccelerator: 'tcg',
    snapshots: submitted ? [{ id, name: submitted.name, createdAt: new Date().toISOString(),
      consistency: 'vmstate', stateFingerprint: 'abc' }] : [],
  }] }));
  await page.route('**/api/vms/*/snapshots', (route) => {
    submitted = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: { id, name: submitted.name,
      consistency: 'vmstate', createdAt: new Date().toISOString() } });
  });
  await page.route('**/api/vms/*/snapshots/*/restore', (route) => {
    restored = route.request().postDataJSON();
    return route.fulfill({ json: { ...vm, status: 'running', poweredOn: true } });
  });
  await page.reload();
  await page.getByRole('tab', { name: '快照', exact: true }).click();
  await page.getByLabel(/包含 RAM 与运行中进程/).check();
  await page.getByLabel('新快照名称').fill('working-process');
  await page.getByRole('button', { name: '保存整机状态' }).click();
  await expect.poll(() => submitted).toEqual({ name: 'working-process', online: true, memory: true });
  await expect(page.getByText(/整机状态（RAM 与进程）/)).toBeVisible();
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: '恢复整机状态' }).click();
  await expect.poll(() => restored).toEqual({ backup: true, memory: true });
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: golden image library saves templates, verifies, restores after refresh, creates instances and removes safely on mobile
 * 协作入口 / Collaborators: `mkdtemp`, `join`, `tmpdir`, `expect(resolve(directory).startsWith(resolve(tmpdir()) + sep)).toBe`.
 * 设计思路：将结果验证与 `finally` 收尾分离，正常完成和失败都经过相同收尾入口。
 * Design: Separate result verification from finally-based finalization so success and failure share the same finalization entry.
 */
test('golden image library saves templates, verifies, restores after refresh, creates instances and removes safely on mobile', async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), 'sakura-golden-browser-'));
  expect(resolve(directory).startsWith(resolve(tmpdir()) + sep)).toBe(true);
  // A sparse template reserves its measured output, not its virtual capacity.
  const sourceVm = { ...vm, diskGiB: 128 };
  const derived: any[] = [];
  const machines = {
    records: new Map([[sourceVm.id, sourceVm]]),
    /**
     * 中文功能：读取或解析本组夹具的可观察状态，供业务调用或后续断言使用。
     * English: Read or resolve observable fixture state for business calls or subsequent assertions.
     * 输入 / Inputs: 无 / none。
     * 结果：返回分支计算值（`sourceVm`）。
     * Result: Return the branch-computed value (`sourceVm`).
     * 验证场景 / Scenario: golden image library saves templates, verifies, restores after refresh, creates instances and removes safely on mobile
     */
    get: () => sourceVm,
    /**
     * 中文功能：核对测试输入、权威证据或输出条件；具体判定、断言或拒绝方式由函数体规定。
     * English: Check test inputs, authority evidence or output conditions; the body defines its decision, assertion or rejection behavior.
     * 输入 / Inputs: 无 / none。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 验证场景 / Scenario: golden image library saves templates, verifies, restores after refresh, creates instances and removes safely on mobile
     */
    requireUnlocked: () => {},
    /**
     * 中文功能：核对测试输入、权威证据或输出条件；具体判定、断言或拒绝方式由函数体规定。
     * English: Check test inputs, authority evidence or output conditions; the body defines its decision, assertion or rejection behavior.
     * 输入 / Inputs: 无 / none。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 验证场景 / Scenario: golden image library saves templates, verifies, restores after refresh, creates instances and removes safely on mobile
     */
    requireStopped: () => {},
  } as unknown as Machines;
  const library = new GoldenImages(
    machines,
    {
      /**
       * 中文功能：读取或解析本组夹具的可观察状态，供业务调用或后续断言使用。
       * English: Read or resolve observable fixture state for business calls or subsequent assertions.
       * 输入 / Inputs: _id: string; signal: AbortSignal; work: (...args: any[]) => Promise<unknown>。
       * 结果：返回分支计算值（`work(Buffer.byteLength('golden-browser-content'), async (target: any, headers: (…`），以 Promise 交付。
       * Result: Return the branch-computed value (`work(Buffer.byteLength('golden-browser-content'), async (target: any, headers: (…`) through a Promise.
       * 验证场景 / Scenario: golden image library saves templates, verifies, restores after refresh, creates instances and removes safely on mobile
       * 协作入口 / Collaborators: `work`, `Buffer.byteLength`.
       */
      withExportBudget: async (_id: string, signal: AbortSignal, work: /**
       * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
       * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
       * 输入 / Inputs: args: any[]。
       * 结果：由声明的返回类型规定结果；实现责任由测试提供者承担。
       * Result: The declared return type defines the result; its test provider supplies the implementation.
       */
      (...args: any[]) => Promise<unknown>) =>
        work(Buffer.byteLength('golden-browser-content'), async (target: any, headers: /**
         * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
         * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
         * 输入 / Inputs: 无 / none。
         * 结果：由声明的返回类型规定结果；实现责任由测试提供者承担。
         * Result: The declared return type defines the result; its test provider supplies the implementation.
         */
        () => void) => {
          headers();
          await pipeline(Readable.from(['golden-browser-content']), target, { signal });
        }),
      /**
       * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
       * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
       * 输入 / Inputs: _id: string; target: any; headers: () => void; signal: AbortSignal。
       * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
       * Result: No explicit result value; callers observe completion, state changes or an exception.
       * 验证场景 / Scenario: golden image library saves templates, verifies, restores after refresh, creates instances and removes safely on mobile
       * 协作入口 / Collaborators: `headers`, `pipeline`, `Readable.from`.
       */
      export: async (_id: string, target: any, headers: /**
       * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
       * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
       * 输入 / Inputs: 无 / none。
       * 结果：由声明的返回类型规定结果；实现责任由测试提供者承担。
       * Result: The declared return type defines the result; its test provider supplies the implementation.
       */
      () => void, signal: AbortSignal) => {
        headers();
        await pipeline(Readable.from(['golden-browser-content']), target, { signal });
      },
      /**
       * 中文功能：生成或核对本组验证所需的摘要与身份材料。
       * English: Generate or verify digest and identity material required by this suite.
       * 输入 / Inputs: name: string; source: any; _signal: AbortSignal; beforeAdopt: () => void。
       * 结果：返回分支计算值（`created`），以 Promise 交付。
       * Result: Return the branch-computed value (`created`) through a Promise.
       * 验证场景 / Scenario: golden image library saves templates, verifies, restores after refresh, creates instances and removes safely on mobile
       * 状态影响 / State effects: `bytes`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
       * 协作入口 / Collaborators: `expect(bytes).toBe`, `expect`, `beforeAdopt`, `randomUUID`.
       */
      import: async (name: string, source: any, _signal: AbortSignal, beforeAdopt: /**
       * 中文功能：读取或解析本组夹具的可观察状态，供业务调用或后续断言使用。
       * English: Read or resolve observable fixture state for business calls or subsequent assertions.
       * 输入 / Inputs: 无 / none。
       * 结果：由声明的返回类型规定结果；实现责任由测试提供者承担。
       * Result: The declared return type defines the result; its test provider supplies the implementation.
       */
      () => void) => {
        let bytes = '';
        for await (const chunk of source) bytes += chunk;
        expect(bytes).toBe('golden-browser-content');
        beforeAdopt();
        const created = { ...sourceVm, id: randomUUID(), name };
        derived.push(created);
        return created;
      },
    } as any,
    directory,
    new Jobs(),
  );
  try {
    await app(page, ['snapshots', 'transfers', 'images'], true);
    await page.route('**/api/images', (route) => route.fulfill({ json: [] }));
    await page.route('**/api/vms', (route) => route.fulfill({ json: [sourceVm, ...derived] }));
    await page.route('**/api/golden-images', async (route) => {
      try {
        await route.fulfill({
          json:
            route.request().method() === 'GET'
              ? await library.view()
              : await library.action(route.request().postDataJSON()),
        });
      } catch (error) {
        await route.fulfill({ status: 400, json: { error: (error as Error).message } });
      }
    });
    await page.getByRole('tab', { name: '快照', exact: true }).click();
    const panel = page.getByRole('region', { name: '黄金镜像库', exact: true });
    await panel.getByLabel('模板名称', { exact: true }).fill('浏览器模板');
    await panel.getByLabel('模板备注', { exact: true }).fill('准备好的开发环境');
    await expect(panel.getByRole('button', { name: '保存黄金镜像', exact: true })).toBeDisabled();
    await panel.getByLabel('已检查源实例内容，确认可复制为模板', { exact: true }).check();
    await panel.getByRole('button', { name: '保存黄金镜像', exact: true }).click();
    await expect(panel.getByRole('heading', { name: '浏览器模板', exact: true })).toBeVisible();
    await panel.getByRole('button', { name: '校验 浏览器模板' }).click();
    await expect(panel.getByRole('status')).toContainText('SHA-256 校验通过');
    await page.reload();
    await expect(panel.getByText('准备好的开发环境', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '镜像库', exact: true }).click();
    await expect(panel.getByRole('heading', { name: '浏览器模板', exact: true })).toBeVisible();
    await panel.getByLabel('从模板创建的实例名称').fill('from-template');
    await panel.getByRole('button', { name: '从 浏览器模板 创建实例' }).click();
    await expect(panel.getByRole('status')).toContainText('from-template 已创建');
    expect(derived).toHaveLength(1);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    page.once('dialog', (dialog) => dialog.dismiss());
    await panel.getByRole('button', { name: '删除模板 浏览器模板' }).click();
    expect((await library.view()).templates).toHaveLength(1);
    page.once('dialog', (dialog) => dialog.accept());
    await panel.getByRole('button', { name: '删除模板 浏览器模板' }).click();
    await expect(panel.getByText('尚未保存黄金镜像。', { exact: true })).toBeVisible();
    expect(derived).toHaveLength(1);
  } finally {
    await library.close();
    await rm(directory, { recursive: true, force: true });
  }
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: signed bundle policy manages trusted keys on snapshot and image pages at desktop and mobile widths
 * 协作入口 / Collaborators: `mkdtemp`, `join`, `tmpdir`, `policy.init`.
 * 设计思路：将结果验证与 `finally` 收尾分离，正常完成和失败都经过相同收尾入口。
 * Design: Separate result verification from finally-based finalization so success and failure share the same finalization entry.
 */
test('signed bundle policy manages trusted keys on snapshot and image pages at desktop and mobile widths', async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), 'sakura-signed-browser-'));
  const policy = new SignedBundles(join(directory, 'policy.json'));
  const foreign = new SignedBundles(join(directory, 'foreign.json'));
  await policy.init();
  await foreign.init();
  await foreign.action({ action: 'configure', revision: 0, requireTrustedOnImport: true });
  try {
    await app(page, ['snapshots', 'transfers', 'images'], true);
    await page.route('**/api/images', (route) => route.fulfill({ json: [] }));
    await page.route('**/api/signed-bundles', async (route) => {
      try {
        const result =
          route.request().method() === 'GET'
            ? policy.view()
            : await policy.action(route.request().postDataJSON());
        await route.fulfill({ json: result });
      } catch (error) {
        await route.fulfill({ status: 400, json: { error: (error as Error).message } });
      }
    });
    await page.getByRole('tab', { name: '快照', exact: true }).click();
    const panel = page.getByRole('heading', { name: '签名实例包' }).locator('..');
    await expect(panel.getByText('允许旧格式导入')).toBeVisible();
    await panel.getByRole('button', { name: '启用严格导入' }).click();
    await expect(panel.getByText('仅允许受信任签名导入')).toBeVisible();
    await expect(panel.getByRole('textbox', { name: '本机签名公钥' })).toContainText('BEGIN PUBLIC KEY');
    await panel.getByRole('textbox', { name: '受信任公钥名称' }).fill('另一台主机');
    await panel.getByRole('textbox', { name: '粘贴 Ed25519 公钥' }).fill(foreign.view().localKey!.publicKey);
    await panel.getByRole('button', { name: '信任公钥' }).click();
    await expect(panel.getByText('另一台主机')).toBeVisible();
    const foreignRow = panel.locator('.snapshot-list > div').filter({ hasText: '另一台主机' });
    await foreignRow.getByRole('button', { name: '移除' }).click();
    await expect(panel.getByText('另一台主机')).toHaveCount(0);
    await page.getByRole('button', { name: '镜像库', exact: true }).click();
    await expect(page.getByRole('heading', { name: '签名实例包' })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: image library uploads a selected disk format with provisioning choices and shows integrity result
 * 协作入口 / Collaborators: `app`, `page.route`, `page.getByRole('button', { name: '镜像库', exact: true }).click`, `page.getByRole`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('image library uploads a selected disk format with provisioning choices and shows integrity result', async ({
  page,
}) => {
  await app(page, ['images']);
  await page.route('**/api/images', (route) => route.fulfill({ json: [] }));
  let submitted: URL | undefined;
  await page.route('**/api/image-import*', (route) => {
    submitted = new URL(route.request().url());
    expect(route.request().postDataBuffer()?.length).toBe(1024);
    expect(route.request().headers()['x-sakura-token']).toBe('test-token');
    return route.fulfill({
      status: 201,
      json: {
        vm: { id: randomUUID(), name: 'from-vmdk' },
        source: { format: 'vmdk', bytes: 1024, sha256: 'a'.repeat(64), virtualBytes: 2 * 1024 ** 3 },
      },
    });
  });
  await page.getByRole('button', { name: '镜像库', exact: true }).click();
  const panel = page.getByRole('heading', { name: '导入其他镜像' }).locator('..');
  await panel.getByLabel('镜像导入实例名称').fill('from-vmdk');
  await panel.getByLabel('镜像文件格式').selectOption('vmdk');
  await panel.getByLabel('镜像源发行版').selectOption('debian');
  await panel.getByLabel('导入实例固件').selectOption('uefi');
  await panel.getByLabel('导入实例内存').fill('2048');
  await panel.getByLabel('导入镜像 SHA-256').fill('bad');
  await panel
    .locator('input[type=file]')
    .setInputFiles({ name: 'disk.vmdk', mimeType: 'application/octet-stream', buffer: Buffer.alloc(1024) });
  await expect(page.getByRole('alert')).toContainText('SHA-256 必须为 64 位十六进制');
  expect(submitted).toBeUndefined();
  await panel.getByLabel('导入镜像 SHA-256').fill('a'.repeat(64));
  await panel
    .locator('input[type=file]')
    .setInputFiles({ name: 'disk.vmdk', mimeType: 'application/octet-stream', buffer: Buffer.alloc(1024) });
  await expect(page.getByRole('status')).toContainText('镜像已导入');
  expect(submitted?.searchParams.get('format')).toBe('vmdk');
  expect(submitted?.searchParams.get('distro')).toBe('debian');
  expect(submitted?.searchParams.get('firmware')).toBe('uefi');
  expect(submitted?.searchParams.get('memoryMiB')).toBe('2048');
  expect(submitted?.searchParams.get('sha256')).toBe('a'.repeat(64));
  await expect(panel).toContainText('a'.repeat(64));
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: new Linux instance submits UEFI firmware selection with its resource configuration
 * 协作入口 / Collaborators: `app`, `page.route`, `page.getByRole('button', { name: '创建发行版', exact: true }).click`, `page.getByRole`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('new Linux instance submits UEFI firmware selection with its resource configuration', async ({
  page,
}) => {
  await app(page);
  let created: any;
  await page.route('**/api/vms', (route) => {
    if (route.request().method() !== 'POST') return route.fulfill({ json: [] });
    created = route.request().postDataJSON();
    return route.fulfill({
      status: 201,
      json: { ...vm, ...created, id: randomUUID(), status: 'stopped', poweredOn: false, snapshots: [] },
    });
  });
  await page.getByRole('button', { name: '创建发行版', exact: true }).click();
  await page.getByLabel('启动固件').selectOption('uefi');
  await page.getByLabel('创建后立即启动').uncheck();
  await page.getByRole('button', { name: '创建发行版', exact: true }).last().click();
  await expect.poll(() => created?.firmware).toBe('uefi');
  await expect(page.getByLabel('启动固件')).toHaveCount(0);
  expect(created.firmware).toBe('uefi');
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: new ARM64 instance selects the matching Debian image, UEFI and TCG
 * 协作入口 / Collaborators: `app`, `page.route`, `page.getByRole('button', { name: '创建发行版', exact: true }).click`, `page.getByRole`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('new ARM64 instance selects the matching Debian image, UEFI and TCG', async ({ page }) => {
  await app(page, ['images']);
  await page.route('**/api/images', (route) => route.fulfill({ json: [
    { id: 'alpine', name: 'Alpine 3.23', ready: true, minimumMemory: 256, minimumDisk: 2 },
    { id: 'debian-arm64', name: 'Debian 12 ARM64', ready: true,
      minimumMemory: 1024, minimumDisk: 4 },
  ] }));
  let created: any;
  await page.route('**/api/vms', (route) => {
    if (route.request().method() !== 'POST') return route.fulfill({ json: [] });
    created = route.request().postDataJSON();
    return route.fulfill({ status: 201,
      json: { ...vm, ...created, id: randomUUID(), status: 'stopped',
        poweredOn: false, snapshots: [] } });
  });
  await page.getByRole('button', { name: '创建发行版', exact: true }).click();
  await page.getByRole('combobox', { name: '发行版', exact: true })
    .selectOption('debian-arm64');
  await expect(page.getByLabel('执行模式').locator('option[value=whpx]')).toHaveCount(0);
  await expect(page.getByLabel('启动固件').locator('option[value=bios]')).toHaveCount(0);
  await page.getByLabel('创建后立即启动').uncheck();
  await page.getByRole('button', { name: '创建发行版', exact: true }).last().click();
  await expect.poll(() => created?.architecture).toBe('aarch64');
  expect(created.distro).toBe('debian');
  expect(created.firmware).toBe('uefi');
  expect(created.accelerator).toBe('tcg');
  expect(created.memoryMiB).toBeGreaterThanOrEqual(1024);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: clipboard policy remains enforced in memory when browser persistence is unavailable
 * 协作入口 / Collaborators: `page.addInitScript`, `app`, `page.getByRole('button', { name: '系统设置', exact: true }).click`, `page.getByRole`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('clipboard policy remains enforced in memory when browser persistence is unavailable', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = /**
     * 中文功能：提供可控的失败路径，使调用者的拒绝、保留或恢复行为能够被断言。
     * English: Provide a controlled failure path so caller rejection, retention or recovery can be asserted.
     * 输入 / Inputs: key; value。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 验证场景 / Scenario: clipboard policy remains enforced in memory when browser persistence is unavailable
     * 失败 / Failure: `new DOMException('Unavailable', 'QuotaExceededError')`；异常由调用者或用例断言接收 / The caller or test assertions observe the exception.
     * 协作入口 / Collaborators: `original.call`.
     */
    function (key, value) {
      if (key === 'sakura-clipboard-policies') throw new DOMException('Unavailable', 'QuotaExceededError');
      original.call(this, key, value);
    };
  });
  await app(page, [], true);
  await page.getByRole('button', { name: '系统设置', exact: true }).click();
  const panel = page.locator('.clipboard-policies');
  await panel.locator('summary').click();
  await panel.getByLabel('允许从宿主粘贴', { exact: true }).uncheck();
  await expect(panel.getByRole('status').filter({ hasText: '浏览器无法保存策略' })).toContainText('当前标签页仍生效');
  await page.getByRole('button', { name: '工作空间', exact: true }).click();
  expect(
    await page.locator('.terminal-wrap').evaluate((element) => {
      const data = new DataTransfer();
      data.setData('text/plain', 'not sent');
      const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
      element.dispatchEvent(event);
      return event.defaultPrevented;
    }),
  ).toBe(true);
  expect(await page.evaluate(() => localStorage.getItem('sakura-clipboard-policies'))).toBeNull();
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: clipboard policies enforce per-app directions and instance overrides before terminal input, persist and reject corrupt state
 * 协作入口 / Collaborators: `page.routeWebSocket`, `app`, `page.route`, `page.reload`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('clipboard policies enforce per-app directions and instance overrides before terminal input, persist and reject corrupt state', async ({
  page,
}) => {
  const input: string[] = [];
  await page.routeWebSocket(/\/ws\/[^/]+\/terminal\?/, (socket) => {
    socket.send(JSON.stringify({ type: 'ready', data: true }));
    socket.onMessage((raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.type === 'input') input.push(msg.data);
    });
  });
  await app(page, [], true);
  await page.route('**/api/vms', (route) =>
    route.fulfill({ json: [{ ...vm, status: 'running', poweredOn: true }] }),
  );
  await page.reload();
  await page.getByRole('button', { name: '系统设置', exact: true }).click();
  const panel = page.locator('.clipboard-policies');
  await panel.locator('summary').click();
  await panel.getByLabel('允许从宿主粘贴', { exact: true }).uncheck();
  await panel.getByLabel('允许复制与剪切到宿主').uncheck();
  await page.getByRole('button', { name: '工作空间', exact: true }).click();
  const terminal = page.locator('.xterm-helper-textarea');
  /**
   * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
   * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
   * 输入 / Inputs: 无 / none。
   * 结果：返回分支计算值（`terminal.evaluate((element) => { const data = new DataTransfer(); data.setData('…`）。
   * Result: Return the branch-computed value (`terminal.evaluate((element) => { const data = new DataTransfer(); data.setData('…`).
   * 验证场景 / Scenario: clipboard policies enforce per-app directions and instance overrides before terminal input, persist and reject corrupt state
   * 协作入口 / Collaborators: `terminal.evaluate`.
   */
  const paste = () =>
    terminal.evaluate((element) => {
      const data = new DataTransfer();
      data.setData('text/plain', 'CLIPBOARD_FIXTURE');
      const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
      element.dispatchEvent(event);
      return event.defaultPrevented;
    });
  await expect(terminal).toBeAttached();
  expect(await paste()).toBe(true);
  expect(input.join('')).not.toContain('CLIPBOARD_FIXTURE');
  await terminal.focus();
  await page.keyboard.type('typed');
  await expect.poll(() => input.join('')).toContain('typed');
  await page.getByRole('button', { name: '系统设置', exact: true }).click();
  await panel.locator('summary').click();
  await panel.getByLabel('策略范围').selectOption(vm.id);
  await panel.getByLabel('为此实例单独设置').check();
  await panel.getByLabel('允许从宿主粘贴', { exact: true }).check();
  await panel.getByLabel('此应用始终检查敏感文本').check();
  await page.reload();
  await page.locator('.clipboard-policies summary').click();
  await panel.getByLabel('策略范围').selectOption(vm.id);
  await expect(panel.getByLabel('为此实例单独设置')).toBeChecked();
  await expect(panel.getByLabel('允许从宿主粘贴', { exact: true })).toBeChecked();
  await page.getByRole('button', { name: '工作空间', exact: true }).click();
  await paste();
  await expect.poll(() => input.join('')).toContain('CLIPBOARD_FIXTURE');
  const secret = 'ghp_' + 'z'.repeat(36);
  const blocked = await terminal.evaluate((element, secret) => {
    const data = new DataTransfer();
    data.setData('text/plain', secret);
    const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  }, secret);
  expect(blocked).toBe(true);
  expect(input.join('')).not.toContain(secret);
  expect(await page.evaluate(() => localStorage.getItem('sakura-clipboard-policies'))).not.toContain(secret);
  await page.evaluate(() => localStorage.setItem('sakura-clipboard-policies', '{invalid'));
  await page.reload();
  expect(await paste()).toBe(true);
  await page.getByRole('button', { name: '系统设置', exact: true }).click();
  await page.locator('.clipboard-policies summary').click();
  await expect(panel.getByRole('alert')).toContainText('策略损坏');
  await panel.getByRole('button', { name: '恢复全部剪贴板默认策略' }).click();
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, context, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: real noVNC obeys clipboard policy and records, decodes, exports and persists desktop video
 * 失败 / Failure: `new Error('Expected local port')`；异常由调用者或用例断言接收 / The caller or test assertions observe the exception.
 * 协作入口 / Collaborators: `server.address`, `page.addInitScript`, `server.on`, `app`.
 * 设计思路：将结果验证与 `finally` 收尾分离，正常完成和失败都经过相同收尾入口。
 * Design: Separate result verification from finally-based finalization so success and failure share the same finalization entry.
 */
test('real noVNC obeys clipboard policy and records, decodes, exports and persists desktop video', async ({
  page,
  context,
}) => {
  const sockets: NodeWebSocket[] = [],
    sent: string[] = [];
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await new Promise<void>((done) => server.once('listening', done));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected local port');
  await page.addInitScript((port) => {
    const Native = window.WebSocket;
    /**
     * 中文功能：计算或提供本组用例需要的受控结果，供调用者继续执行或进行断言。
     * English: Compute or supply the controlled result required by this suite for subsequent execution or assertions.
     * 输入 / Inputs: url: string | URL; protocols: string | string[]。
     * 结果：返回分支计算值（`new Native(String(url).includes('/desktop?') ? `ws://127.0.0.1:${port}` : url, p…`）。
     * Result: Return the branch-computed value (`new Native(String(url).includes('/desktop?') ? `ws://127.0.0.1:${port}` : url, p…`).
     * 验证场景 / Scenario: real noVNC obeys clipboard policy and records, decodes, exports and persists desktop video
     * 协作入口 / Collaborators: `String(url).includes`, `String`.
     */
    const Redirect = function (url: string | URL, protocols?: string | string[]) {
      return new Native(String(url).includes('/desktop?') ? `ws://127.0.0.1:${port}` : url, protocols);
    };
    Object.setPrototypeOf(Redirect, Native);
    Redirect.prototype = Native.prototype;
    window.WebSocket = Redirect as unknown as typeof WebSocket;
  }, address.port);
  server.on('connection', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: socket。
   * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
   * Result: No explicit result value; callers observe completion, state changes or an exception.
   * 验证场景 / Scenario: real noVNC obeys clipboard policy and records, decodes, exports and persists desktop video
   * 协作入口 / Collaborators: `sockets.push`, `socket.on`, `socket.send`, `Buffer.from`.
   */
  (socket) => {
    sockets.push(socket);
    let stage = 0;
    socket.on('message', /**
     * 中文功能：改变测试状态或保存受控输入，为后续调用和故障分支安排条件。
     * English: Change test state or save controlled input to arrange conditions for later calls and fault branches.
     * 输入 / Inputs: raw。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 验证场景 / Scenario: real noVNC obeys clipboard policy and records, decodes, exports and persists desktop video
     * 状态影响 / State effects: `offset`, `frame[offset]`, `frame[offset + 1]`, `frame[offset + 2]`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
     * 协作入口 / Collaborators: `Buffer.isBuffer`, `Buffer.from`, `socket.send`, `Buffer.alloc`.
     */
    (raw) => {
      const bytes = Buffer.isBuffer(raw) ? raw : Buffer.from(raw as ArrayBuffer);
      if (stage === 0) {
        stage++;
        socket.send(Buffer.from([1, 1]));
      } else if (stage === 1) {
        stage++;
        socket.send(Buffer.alloc(4));
      } else if (stage === 2) {
        stage++;
        const init = Buffer.alloc(24);
        init.writeUInt16BE(64, 0);
        init.writeUInt16BE(64, 2);
        Buffer.from([32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0]).copy(init, 4);
        socket.send(init);
        const frame = Buffer.alloc(16 + 64 * 64 * 4);
        frame.writeUInt16BE(1, 2);
        frame.writeUInt16BE(64, 8);
        frame.writeUInt16BE(64, 10);
        for (let offset = 16; offset < frame.length; offset += 4) {
          frame[offset] = 40;
          frame[offset + 1] = 100;
          frame[offset + 2] = 180;
        }
        socket.send(frame);
      } else if (bytes[0] === 6 && bytes.length >= 8) sent.push(bytes.subarray(8).toString());
    });
    socket.send(Buffer.from('RFB 003.008\n'));
  });
  try {
    await app(page, ['desktop'], true);
    await page.route('**/api/vms', (route) =>
      route.fulfill({ json: [{ ...vm, status: 'running', poweredOn: true }] }),
    );
    await page.route('**/api/vms/*/desktop*', (route) =>
      route.fulfill({ json: { status: 'ready', log: '' } }),
    );
    await page.route('**/api/vms/*/ime*', (route) => route.fulfill({ json: null }));
    await page.reload();
    await page.getByRole('tab', { name: '桌面', exact: true }).click();
    await page.getByRole('button', { name: '剪贴板', exact: true }).click();
    await expect(page.getByRole('button', { name: '发送', exact: true })).toBeEnabled();
    const incoming = page.getByRole('textbox', { name: 'Linux 剪贴板文本' });
    /**
     * 中文功能：改变测试状态或保存受控输入，为后续调用和故障分支安排条件。
     * English: Change test state or save controlled input to arrange conditions for later calls and fault branches.
     * 输入 / Inputs: text: string。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 验证场景 / Scenario: real noVNC obeys clipboard policy and records, decodes, exports and persists desktop video
     * 状态影响 / State effects: `header[0]`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
     * 协作入口 / Collaborators: `Buffer.from`, `Buffer.alloc`, `header.writeUInt32BE`, `sockets.at(-1)!.send`.
     */
    const serverClipboard = (text: string) => {
      const data = Buffer.from(text),
        header = Buffer.alloc(8);
      header[0] = 3;
      header.writeUInt32BE(data.length, 4);
      sockets.at(-1)!.send(Buffer.concat([header, data]));
    };
    serverClipboard('guest text');
    await expect(incoming).toHaveValue('guest text');
    await page.getByLabel('发送到 Linux 的文本').fill('host text');
    await page.getByRole('button', { name: '发送', exact: true }).click();
    await expect.poll(() => sent).toContain('host text');
    const settings = await context.newPage();
    await app(settings, [], true);
    await settings.getByRole('button', { name: '系统设置', exact: true }).click();
    const panel = settings.locator('.clipboard-policies');
    await panel.locator('summary').click();
    await panel.getByLabel('应用入口').selectOption('desktop');
    await panel.getByLabel('允许复制与剪切到宿主').uncheck();
    await expect(incoming).toHaveValue('');
    serverClipboard('must remain hidden');
    await expect(incoming).toHaveValue('');
    await panel.getByLabel('允许从宿主粘贴', { exact: true }).uncheck();
    await expect(page.getByRole('button', { name: '发送', exact: true })).toBeDisabled();
    await expect.poll(() => sockets.length).toBe(2);
    await panel.getByLabel('允许复制与剪切到宿主').check();
    await panel.getByLabel('此应用始终检查敏感文本').check();
    await expect(page.getByLabel('桌面剪贴板桥接').getByText('桌面已连接', { exact: true })).toBeVisible();
    serverClipboard('ghp_' + 'z'.repeat(36));
    await expect(page.getByRole('alert')).toContainText('疑似访问令牌');
    await expect(incoming).toHaveValue('');
    expect(sent).not.toContain('');
    await settings.close();
    await page.bringToFront();
    await page.getByRole('button', { name: '录制与回放', exact: true }).click();
    const recording = page.getByRole('region', { name: '桌面录制', exact: true });
    await recording.getByLabel('录制名称').fill('desktop-fixture');
    await recording.getByRole('button', { name: '开始录制', exact: true }).click();
    await expect(recording.getByRole('status').filter({ hasText: '正在录制' })).toBeVisible();
    await expect(recording.locator('.recording-metrics > div').filter({ hasText: '已录时长' }).locator('dd')).toHaveText('0:01');
    await recording.getByRole('button', { name: '暂停录制', exact: true }).click();
    await expect(recording.getByRole('status').filter({ hasText: '已暂停' })).toBeVisible();
    await recording.getByRole('button', { name: '继续录制', exact: true }).click();
    await recording.getByRole('button', { name: '停止录制', exact: true }).click();
    await expect(recording.getByRole('button', { name: '下载本次录制' })).toBeVisible();
    await expect
      .poll(() =>
        recording.locator('.recording-current video').evaluate((video: HTMLVideoElement) => ({
          width: video.videoWidth,
          error: video.error?.code || 0,
        })),
      )
      .toEqual({ width: 64, error: 0 });
    await recording.getByLabel('回放位置', { exact: true }).fill('0.5');
    await expect
      .poll(() =>
        recording
          .locator('.recording-current video')
          .evaluate((video: HTMLVideoElement) => video.currentTime),
      )
      .toBeGreaterThan(0.4);
    const download = page.waitForEvent('download');
    await recording.getByRole('button', { name: '下载本次录制' }).click();
    const video = await download;
    const bytes = await readFile((await video.path())!);
    expect(bytes.subarray(0, 4).toString('hex')).toBe('1a45dfa3');
    expect(video.suggestedFilename()).toBe('sakura-desktop-fixture.webm');
    // A storage failure must leave the completed, downloadable capture intact.
    await page.evaluate(() => {
      const original = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add = /**
       * 中文功能：提供可控的失败路径，使调用者的拒绝、保留或恢复行为能够被断言。
       * English: Provide a controlled failure path so caller rejection, retention or recovery can be asserted.
       * 输入 / Inputs: value; key。
       * 结果：返回分支计算值（`original.call(this, value, key)`）。
       * Result: Return the branch-computed value (`original.call(this, value, key)`).
       * 验证场景 / Scenario: real noVNC obeys clipboard policy and records, decodes, exports and persists desktop video
       * 状态影响 / State effects: `IDBObjectStore.prototype.add`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
       * 失败 / Failure: `new DOMException('quota', 'QuotaExceededError')`；异常由调用者或用例断言接收 / The caller or test assertions observe the exception.
       * 协作入口 / Collaborators: `original.call`.
       */
      function (value, key) {
        if (this.name === 'content') {
          IDBObjectStore.prototype.add = original;
          throw new DOMException('quota', 'QuotaExceededError');
        }
        return original.call(this, value, key);
      };
    });
    await recording.getByRole('button', { name: '保存到录制库', exact: true }).click();
    await expect(recording.getByRole('alert')).toContainText('浏览器空间');
    await expect(recording.getByRole('button', { name: '下载本次录制' })).toBeVisible();
    await recording.getByRole('button', { name: '保存到录制库', exact: true }).click();
    await expect(recording.getByRole('button', { name: '已保存到录制库', exact: true })).toBeDisabled();
    await page.reload();
    await page.getByRole('button', { name: '系统设置', exact: true }).click();
    await page.getByRole('button', { name: '管理录制库' }).click();
    const library = page.getByRole('region', { name: '本浏览器录制库' });
    await library.getByRole('button', { name: '回放 desktop-fixture' }).click();
    await expect
      .poll(() => library.locator('video').evaluate((video: HTMLVideoElement) => video.videoWidth))
      .toBe(64);
    const savedDownload = page.waitForEvent('download');
    await library.getByRole('button', { name: '下载 desktop-fixture' }).click();
    expect(await readFile((await (await savedDownload).path())!)).toEqual(bytes);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    page.once('dialog', (dialog) => dialog.accept());
    await library.getByRole('button', { name: '删除 desktop-fixture' }).click();
    await expect(library.getByText('尚未保存录制。')).toBeVisible();
    await expect(library.locator('video')).toHaveCount(0);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole('button', { name: '工作空间', exact: true }).click();
    await page.getByRole('button', { name: vm.name, exact: true }).click();
    await page.getByRole('tab', { name: '桌面', exact: true }).click();
    await page.getByRole('button', { name: '录制与回放', exact: true }).click();
    await recording.getByRole('button', { name: '开始录制', exact: true }).click();
    await expect(recording.getByRole('button', { name: '停止录制', exact: true })).toBeEnabled();
    page.once('dialog', (dialog) => dialog.dismiss());
    await page.getByRole('button', { name: '系统设置', exact: true }).click();
    await expect(recording.getByRole('button', { name: '停止录制', exact: true })).toBeVisible();
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: '系统设置', exact: true }).click();
    await expect(page.getByRole('heading', { name: '你的机器，你的空间。' })).toBeVisible();
    await expect(library.getByText('尚未保存录制。')).toBeVisible();
  } finally {
    for (const socket of server.clients) socket.terminate();
    await new Promise<void>((done) => server.close(() => done()));
  }
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: desktop layout saves two logical monitors and a native Wayland preference across reload
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('tab', { name: '桌面', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('desktop layout saves two logical monitors and a native Wayland preference across reload', async ({ page }) => {
  await app(page, ['desktop'], true);
  let preferences: Record<string, unknown> = {
    resolution: '1280x800', monitorLayout: 'single', scale: 100,
    theme: 'sakura', wallpaper: 'sakura', accent: '#c75b86',
    panel: 'bottom', autoHidePanel: false, animations: true,
  };
  let submitted: Record<string, unknown> | undefined;
  await page.route('**/api/vms', (route) =>
    route.fulfill({ json: [{ ...vm, status: 'running', poweredOn: true }] }));
  await page.route('**/api/vms/*/desktop*', (route) => {
    if (route.request().method() === 'POST') {
      const input = route.request().postDataJSON() as { preferences: Record<string, unknown> };
      submitted = input.preferences;
      preferences = submitted;
      return route.fulfill({ status: 202,
        json: { status: 'starting', log: '', preferences } });
    }
    return route.fulfill({ json: { status: 'stopped', log: '', preferences } });
  });
  await page.reload();
  await page.getByRole('tab', { name: '桌面', exact: true }).click();
  await page.getByRole('button', { name: '外观与布局' }).click();
  const layout = page.getByLabel('逻辑屏幕布局');
  await layout.selectOption('dual-horizontal');
  await page.getByLabel('桌面会话类型').selectOption('wayland');
  await expect(page.getByText('两个逻辑屏幕显示在同一桌面画布中')).toBeVisible();
  await page.getByRole('button', { name: '应用并重启桌面' }).click();
  await expect.poll(() => submitted?.monitorLayout).toBe('dual-horizontal');
  expect(submitted?.sessionType).toBe('wayland');
  await page.reload();
  await page.getByRole('tab', { name: '桌面', exact: true }).click();
  await page.getByRole('button', { name: '外观与布局' }).click();
  await expect(page.getByLabel('逻辑屏幕布局')).toHaveValue('dual-horizontal');
  await expect(page.getByLabel('桌面会话类型')).toHaveValue('wayland');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

for (const transport of ['x11', 'wayland'] as const) {
/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 协作入口 / Collaborators: `page.on`, `app`, `page.route`, `'a'.repeat`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test(`Linux ${transport} clipboard saves identities and rules, launches arguments, survives reload and cleans sessions on mobile`, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await app(page, ['desktop', 'projects'], true);
  await page.route('**/api/vms', route => route.fulfill({ json: [{ ...vm, distro: 'debian', status: 'running', poweredOn: true }] }));
  await page.route('**/api/vms/*/desktop*', route => route.fulfill({ json: { status: 'ready', log: '', preferences: {},
    projectId: 'default', directory: '/workspace/private', networkIsolation: 'private' } }));
  const image = '/usr/bin/konsole', sha256 = 'a'.repeat(64), id = randomUUID();
  const state: any = { version: 1, applications: [], ready: true, sessions: [], installation: null, build: 'b'.repeat(64) };
  const submitted: any[] = [];
  await page.route(`**/api/vms/*/${transport === 'wayland' ? 'x11' : 'wayland'}-clipboard*`, route =>
    route.fulfill({ json: { version: 1, applications: [], ready: true, sessions: [], installation: null } }));
  await page.route(`**/api/vms/*/${transport}-clipboard*`, /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { image, sha256 } }) / route.fulfill({ json: session })`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { image, sha256 } }) / route.fulfill({ json: session })`).
   * 状态影响 / State effects: `state.applications`, `state.sessions[0].state`, `state.sessions`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.request().postDataJSON`, `submitted.push`.
   */
  route => {
    if (route.request().method() === 'POST') {
      const input = route.request().postDataJSON(); submitted.push(input);
      if (input.action === 'identify') return route.fulfill({ json: { image, sha256 } });
      if (input.action === 'save') { state.version++; state.applications = [input.application]; }
      if (input.action === 'launch') {
        const session = { id, state: 'running', image, sha256, projectId: 'default', compatible: true, active: true,
          rule: state.applications[0].rule, blockedCopy: 7, blockedPaste: 2,
          desktopOwner: { projectId: 'default', uid: 20001, runId: id },
          applicationOwner: { uid: transport === 'wayland' ? 30001 : 20001,
            kind: transport === 'wayland' ? 'window-sandbox' : 'project-desktop' },
          processes: [{ pid: 1234, created: '42', image, loaded: true }] };
        state.sessions.push(session); return route.fulfill({ json: session });
      }
      if (input.action === 'stop') state.sessions[0].state = 'stopped';
      if (input.action === 'forget') state.sessions = [];
      if (input.action === 'remove') { state.version++; state.applications = []; }
    }
    return route.fulfill({ json: state });
  });
  await page.reload();
  await page.getByRole('tab', { name: '桌面', exact: true }).click();
  await page.getByRole('button', { name: '原生应用剪贴板', exact: true }).click();
  await page.getByLabel('剪贴板应用类型').selectOption(transport);
  const panel = page.getByRole('region', { name: `${transport === 'wayland' ? '原生 Wayland' : 'Linux X11'} 应用剪贴板策略` });
  await panel.getByRole('button', { name: '读取应用身份' }).click();
  const start = panel.getByRole('button', { name: '按已保存规则启动' });
  await expect(start).toBeDisabled();
  await panel.getByLabel('允许复制', { exact: true }).uncheck();
  await panel.getByLabel('允许文件与其他格式', { exact: true }).uncheck();
  await panel.getByLabel('检测敏感文本', { exact: true }).check();
  await panel.getByLabel('文本上限（字节）').fill('4096');
  await panel.getByRole('button', { name: '保存此应用规则' }).click();
  await expect(start).toBeEnabled();
  await panel.getByLabel('启动参数（每行一个，可留空）').fill('--title\nspace & $()');
  await start.click();
  const sessions = panel.getByLabel('Linux 受控应用');
  await expect(sessions).toContainText('拒绝复制 7 次');
  await expect(sessions).toContainText('桌面账号 UID 20001');
  await expect(sessions).toContainText(transport === 'wayland' ? '应用独立账号 UID 30001' : '应用沿用桌面项目账号');
  expect(submitted.find(value => value.action === 'launch')).toEqual({ action: 'launch', version: 2, image, args: ['--title', 'space & $()'] });
  expect(submitted.find(value => value.action === 'save').application.rule).toEqual({ copy: false, paste: true, files: false, sensitive: true, maxTextBytes: 4096 });
  await page.reload();
  await page.getByRole('tab', { name: '桌面', exact: true }).click();
  await page.getByRole('button', { name: '原生应用剪贴板', exact: true }).click();
  await page.getByLabel('剪贴板应用类型').selectOption(transport);
  await expect(panel.getByLabel('允许复制', { exact: true })).not.toBeChecked();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(sessions).toContainText('已接入策略');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await panel.screenshot({ path: resolve(`.data/linux-${transport}-clipboard-mobile.png`) });
  await sessions.getByRole('button', { name: '停止应用及子进程' }).click();
  await expect(sessions).toContainText('已停止');
  await sessions.getByRole('button', { name: '清理已停止记录' }).click();
  await expect(sessions.locator('article')).toHaveCount(0);
  await panel.getByRole('button', { name: '移除并停用此应用规则' }).click();
  await expect(panel.locator('.x11-clipboard-application')).toHaveCount(0);
  expect(errors).toEqual([]);
});
}

for (const transport of ['x11', 'wayland'] as const) {
/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('tab', { name: '桌面', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test(`Linux ${transport} clipboard refuses unsaved changes and a mismatched KDE project`, async ({ page }) => {
  await app(page, ['desktop'], true);
  await page.route('**/api/vms', route => route.fulfill({ json: [{ ...vm, distro: 'debian', status: 'running', poweredOn: true }] }));
  await page.route('**/api/vms/*/desktop*', route => route.fulfill({ json: { status: 'ready', log: '', preferences: {}, bindingMismatch: true,
    projectId: '0123456789abcdef', directory: '/workspace/other', networkIsolation: 'private' } }));
  await page.route('**/api/vms/*/x11-clipboard*', route => route.fulfill({ json: { version: 1, ready: true, installation: null, sessions: [], applications: [] } }));
  await page.route(`**/api/vms/*/${transport}-clipboard*`, route => route.fulfill({ json: { version: 2, ready: true, installation: null, sessions: [],
    applications: [{ image: '/usr/bin/konsole', sha256: 'a'.repeat(64), rule: { copy: true, paste: true, files: true, sensitive: false, maxTextBytes: 1048576 } }] } }));
  await page.reload();
  await page.getByRole('tab', { name: '桌面', exact: true }).click();
  await page.getByRole('button', { name: '原生应用剪贴板', exact: true }).click();
  await page.getByLabel('剪贴板应用类型').selectOption(transport);
  const panel = page.getByRole('region', { name: `${transport === 'wayland' ? '原生 Wayland' : 'Linux X11'} 应用剪贴板策略` });
  await expect(panel.getByText('启动应用前，请先启动并绑定当前项目的 KDE 桌面。')).toBeVisible();
  await expect(panel.getByRole('button', { name: '按已保存规则启动' })).toBeDisabled();
});
}

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: KDE project mismatch blocks graphics until the owner stops and rebinds the desktop
 * 协作入口 / Collaborators: `app`, `page.on`, `page.route`, `page.reload`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('KDE project mismatch blocks graphics until the owner stops and rebinds the desktop', async ({ page }) => {
  await app(page, ['desktop'], true);
  let phase = 'ready', mismatch = true;
  const submitted: Array<Record<string, unknown>> = [], connections: string[] = [];
  page.on('websocket', (socket) => connections.push(socket.url()));
  await page.route('**/api/vms', (route) =>
    route.fulfill({ json: [{ ...vm, memoryMiB: 2048, status: 'running', poweredOn: true }] }));
  await page.route('**/api/vms/*/desktop*', (route) => {
    if (route.request().method() === 'POST') {
      const input = route.request().postDataJSON(); submitted.push(input);
      if (input.action === 'stop') { phase = 'stopped'; mismatch = false; }
      return route.fulfill({ json: { stopped: true } });
    }
    return route.fulfill({ json: { status: phase, log: '', preferences: {},
      projectId: '0123456789abcdef', directory: '/workspace/other', networkIsolation: 'private',
      ...(mismatch ? { bindingMismatch: true } : {}) } });
  });
  await page.reload();
  await page.getByRole('tab', { name: '桌面', exact: true }).click();
  await expect(page.getByRole('heading', { name: '桌面正在另一个项目中运行' })).toBeVisible();
  await expect(page.locator('.desktop-screen canvas')).toHaveCount(0);
  expect(connections.filter((url) => url.includes('/desktop?'))).toHaveLength(0);
  await page.getByRole('button', { name: '停止已运行的桌面' }).click();
  await expect(page.getByRole('heading', { name: '桌面会话已停止' })).toBeVisible();
  expect(submitted).toEqual([{ action: 'stop' }]);
  await expect(page.getByRole('button', { name: '启动桌面', exact: true })).toBeVisible();
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: KDE cleanup failure keeps explicit stop retry available and blocks replacement installation
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('tab', { name: '桌面', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('KDE cleanup failure keeps explicit stop retry available and blocks replacement installation', async ({ page }) => {
  await app(page, ['desktop'], true);
  let pending = true;
  const submitted: Record<string, unknown>[] = [];
  await page.route('**/api/vms', route =>
    route.fulfill({ json: [{ ...vm, memoryMiB: 2048, status: 'running', poweredOn: true }] }));
  await page.route('**/api/vms/*/desktop*', route => {
    if (route.request().method() === 'POST') {
      submitted.push(route.request().postDataJSON()); pending = false;
      return route.fulfill({ json: { stopped: true } });
    }
    return route.fulfill({ json: { status: pending ? 'error' : 'stopped', log: '', preferences: {},
      projectId: 'default', ...(pending ? { cleanupPending: true, error: '原桌面清理未确认' } : {}) } });
  });
  await page.reload();
  await page.getByRole('tab', { name: '桌面', exact: true }).click();
  await expect(page.getByText('独立主目录与项目权限')).toBeVisible();
  await expect(page.getByRole('button', { name: '重试安装与启动', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '重试停止桌面', exact: true }).click();
  await expect(page.getByRole('heading', { name: '桌面会话已停止' })).toBeVisible();
  await expect(page.getByRole('button', { name: '启动桌面', exact: true })).toBeEnabled();
  expect(submitted).toEqual([{ action: 'stop' }]);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: single-app window preserves literal args, retries original cleanup and labels legacy ownership on mobile
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('tab', { name: '桌面', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('single-app window preserves literal args, retries original cleanup and labels legacy ownership on mobile', async ({ page }) => {
  await app(page, ['desktop'], true);
  const sessions: Array<Record<string, unknown>> = [];
  let started: Record<string, unknown> | undefined;
  let stops = 0;
  await page.route('**/api/vms', (route) =>
    route.fulfill({ json: [{ ...vm, distro: 'debian', status: 'running', poweredOn: true }] }));
  await page.route('**/api/vms/*/desktop*', (route) =>
    route.fulfill({ json: { status: 'stopped', log: '', preferences: {} } }));
  await page.route('**/api/vms/*/single-app*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { sessions } }) / route.fulfill({ status: 201, json: session })`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { sessions } }) / route.fulfill({ status: 201, json: session })`).
   * 验证场景 / Scenario: single-app window preserves literal args, retries original cleanup and labels legacy ownership on mobile
   * 状态影响 / State effects: `started`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.fulfill`, `route.request().postDataJSON`.
   */
  (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { sessions } });
    const input = route.request().postDataJSON() as Record<string, unknown>;
    if (input.action === 'start') {
      started = input;
      const session = { id: 'a45e91ec-c630-414e-befc-b66e53c76730',
        program: input.program, resolution: input.resolution, clipboard: input.clipboard,
        password: 'c2FrdXJh', networkIsolation: 'private',
        dataDirectory: '/home/skapp0123456789abcdef01234567',
        projectOwner: { uid: 20005, user: 'project-fixture' },
        applicationOwner: { uid: 15002, user: 'skapp0123456789abcdef01234567' },
        status: 'running',
        startedAt: new Date().toISOString() };
      sessions.push(session);
      return route.fulfill({ status: 201, json: session });
    }
    const index = sessions.findIndex((session) => session.id === input.id);
    expect(index).toBe(0);
    if (++stops === 1) {
      Object.assign(sessions[index], { status: 'cleanup-pending', cleanupPending: true,
        lastError: '原窗口清理未确认' });
      return route.fulfill({ status: 503, json: { error: '原窗口清理未确认', code: 'SINGLE_APP_CLEANUP_UNCONFIRMED' } });
    }
    sessions.splice(index, 1);
    sessions.push({ id: '3a450211-822f-4586-a4d2-c5768d2f7846', program: 'legacy',
      resolution: '1024x768', clipboard: { copy: false, paste: false }, password: '',
      dataDirectory: '/home/skapplegacy-fixture', status: 'review-required',
      cleanupPending: false, startedAt: '',
      lastError: '旧窗口缺少原运行归属，请管理员核对' });
    return route.fulfill({ json: { stopped: true } });
  });
  await page.reload();
  await page.getByRole('tab', { name: '桌面', exact: true }).click();
  await page.getByRole('button', { name: '单应用窗口' }).click();
  const panel = page.getByRole('region', { name: '单应用 Linux 窗口' });
  await panel.getByLabel('程序名').fill('xterm');
  await panel.getByLabel('参数（每行一个）').fill('  literal space  \n\n$(not code)\n雪');
  await panel.getByLabel('允许粘贴到应用').uncheck();
  const popupPromise = page.waitForEvent('popup');
  await panel.getByRole('button', { name: '启动应用' }).click();
  const popup = await popupPromise;
  await expect(popup).toHaveTitle('xterm · Sakura');
  await expect(popup).toHaveURL(/\/single-app\.html\?nonce=/);
  expect(popup.url()).not.toContain('token=');
  expect(popup.url()).not.toContain('c2FrdXJh');
  await expect.poll(() => popup.evaluate(() => window.opener === null)).toBe(true);
  expect(started).toMatchObject({ action: 'start', program: 'xterm',
    args: ['  literal space  ', '$(not code)', '雪'],
    resolution: '1024x768', clipboard: { copy: true, paste: false } });
  await expect(panel.getByText('复制开启 · 粘贴关闭')).toBeVisible();
  const sessionDetails = panel.locator('.single-app-session-details');
  await expect(sessionDetails.locator('div').filter({ hasText: /^网络/ }).locator('dd')).toHaveText('私有网络');
  await expect(sessionDetails.locator('div').filter({ hasText: /^数据目录/ }).locator('dd')).toHaveText('/home/skapp0123456789abcdef01234567');
  await expect(sessionDetails.locator('div').filter({ hasText: /^项目账号/ }).locator('dd')).toHaveText('project-fixture（UID 20005）');
  await expect(sessionDetails.locator('div').filter({ hasText: /^应用账号/ }).locator('dd')).toHaveText('skapp0123456789abcdef01234567（UID 15002）');
  await page.evaluate(() => {
    const owned = window as Window & { _singleAppOriginalOpen?: typeof window.open };
    owned._singleAppOriginalOpen = window.open;
    window.open = /**
     * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
     * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
     * 输入 / Inputs: 无 / none。
     * 结果：返回分支计算值（`null`）。
     * Result: Return the branch-computed value (`null`).
     * 验证场景 / Scenario: single-app window preserves literal args, retries original cleanup and labels legacy ownership on mobile
     */
    () => null;
  });
  await panel.getByRole('button', { name: '打开', exact: true }).click();
  await expect(panel.getByText('浏览器阻止了应用窗口，请允许 Sakura 打开弹出窗口')).toBeVisible();
  await page.evaluate(() => {
    const owned = window as Window & { _singleAppOriginalOpen?: typeof window.open };
    window.open = owned._singleAppOriginalOpen!;
    delete owned._singleAppOriginalOpen;
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await panel.getByRole('button', { name: '停止' }).click();
  await expect(panel.getByText('清理未确认，请重试停止', { exact: false })).toBeVisible();
  await expect(panel.getByRole('button', { name: '打开', exact: true })).toBeDisabled();
  await expect(panel.getByRole('button', { name: '重试停止' })).toBeEnabled();
  expect(sessions[0].id).toBe('a45e91ec-c630-414e-befc-b66e53c76730');
  await panel.getByRole('button', { name: '重试停止' }).click();
  await expect(panel.locator('.single-app-session-state').filter({ hasText: '运行中' })).toHaveCount(0);
  await expect.poll(() => stops).toBe(2);
  await expect(sessionDetails.locator('div').filter({ hasText: /^网络/ }).locator('dd')).toHaveText('网络归属未核实');
  await expect(sessionDetails.locator('div').filter({ hasText: /^数据目录/ }).locator('dd')).toHaveText('/home/skapplegacy-fixture');
  await expect(panel.getByText('旧窗口缺少原运行归属，请管理员核对')).toBeVisible();
  await expect(panel.getByRole('button', { name: '归属待核对' })).toBeDisabled();
  await expect(panel.getByRole('button', { name: '打开', exact: true })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.close();
  await expect(popup).toHaveTitle('xterm · Sakura');
  await popup.close();
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: closed popup retains failed stop and retries the same single-app session
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('tab', { name: '桌面', exact: true }).click`.
 * 设计思路：将结果验证与 `finally` 收尾分离，正常完成和失败都经过相同收尾入口。
 * Design: Separate result verification from finally-based finalization so success and failure share the same finalization entry.
 */
test('closed popup retains failed stop and retries the same single-app session', async ({ page }) => {
  await app(page, ['desktop'], true);
  const sessions: Array<Record<string, unknown>> = [];
  const identifier = '145de481-0423-45eb-b17b-65d852a07459';
  let releaseStart!: /**
   * 中文功能：执行夹具或受控资源的关闭、释放或收尾步骤，供清理断言及退出路径复用。
   * English: Close, release or finalize fixture-controlled resources for cleanup assertions and exit paths.
   * 输入 / Inputs: 无 / none。
   * 结果：由声明的返回类型规定结果；实现责任由测试提供者承担。
   * Result: The declared return type defines the result; its test provider supplies the implementation.
   */
  () => void;
  const responseAllowed = new Promise<void>(resolve => { releaseStart = resolve; });
  let starts = 0, stops = 0;
  await page.route('**/api/vms', route => route.fulfill({ json: [{ ...vm, distro: 'debian', status: 'running', poweredOn: true }] }));
  await page.route('**/api/vms/*/desktop*', route => route.fulfill({ json: { status: 'stopped', log: '', preferences: {} } }));
  await page.route('**/api/vms/*/single-app*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { sessions } }) / route.fulfill({ status: 201, json: session })`），以 Promise 交付。
   * Result: Return the branch-computed value (`route.fulfill({ json: { sessions } }) / route.fulfill({ status: 201, json: session })`) through a Promise.
   * 验证场景 / Scenario: closed popup retains failed stop and retries the same single-app session
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.fulfill`, `route.request().postDataJSON`.
   */
  async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { sessions } });
    const input = route.request().postDataJSON() as Record<string, unknown>;
    if (input.action === 'start') {
      starts++;
      await responseAllowed;
      const session = { id: identifier, program: input.program, resolution: input.resolution,
        password: 'c2FrdXJh', networkIsolation: 'private', dataDirectory: '/home/owned-popup-fixture',
        status: 'running', clipboard: input.clipboard, startedAt: new Date().toISOString() };
      sessions.push(session);
      return route.fulfill({ status: 201, json: session });
    }
    expect(input).toMatchObject({ action: 'stop', id: identifier });
    if (++stops === 1) {
      Object.assign(sessions[0], { status: 'cleanup-pending', cleanupPending: true, lastError: '原窗口清理未确认' });
      return route.fulfill({ status: 503, json: { error: '原窗口清理未确认', code: 'SINGLE_APP_CLEANUP_UNCONFIRMED' } });
    }
    sessions.splice(0);
    return route.fulfill({ json: { stopped: true } });
  });
  try {
    await page.reload();
    await page.getByRole('tab', { name: '桌面', exact: true }).click();
    await page.getByRole('button', { name: '单应用窗口' }).click();
    const panel = page.getByRole('region', { name: '单应用 Linux 窗口' });
    const popupPromise = page.waitForEvent('popup');
    await panel.getByRole('button', { name: '启动应用' }).click();
    const popup = await popupPromise;
    await expect.poll(() => starts).toBe(1);
    await popup.close();
    releaseStart();
    await expect(panel.getByText('应用窗口已关闭；停止未确认：原窗口清理未确认。请在原窗口记录中重试停止。')).toBeVisible();
    await expect(panel.getByRole('button', { name: '打开', exact: true })).toBeDisabled();
    await panel.getByRole('button', { name: '重试停止' }).click();
    await expect.poll(() => sessions.length).toBe(0);
    expect(starts).toBe(1); expect(stops).toBe(2);
  } finally { releaseStart(); }
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, context }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: single-app window applies desktop clipboard policy to its RFB bridge
 * 状态影响 / State effects: `policy.defaults.desktop.copy`, `policy.defaults.desktop.paste`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
 * 失败 / Failure: `new Error('Expected local port')`；异常由调用者或用例断言接收 / The caller or test assertions observe the exception.
 * 协作入口 / Collaborators: `server.address`, `context.addInitScript`, `server.on`, `app`.
 * 设计思路：将结果验证与 `finally` 收尾分离，正常完成和失败都经过相同收尾入口。
 * Design: Separate result verification from finally-based finalization so success and failure share the same finalization entry.
 */
test('single-app window applies desktop clipboard policy to its RFB bridge', async ({ page, context }) => {
  const sockets: NodeWebSocket[] = [], sent: string[] = [];
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await new Promise<void>((done) => server.once('listening', done));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected local port');
  await context.addInitScript((port) => {
    const Native = window.WebSocket;
    /**
     * 中文功能：计算或提供本组用例需要的受控结果，供调用者继续执行或进行断言。
     * English: Compute or supply the controlled result required by this suite for subsequent execution or assertions.
     * 输入 / Inputs: url: string | URL; protocols: string | string[]。
     * 结果：返回分支计算值（`new Native(String(url).includes('/desktop?') ? `ws://127.0.0.1:${port}` : url, p…`）。
     * Result: Return the branch-computed value (`new Native(String(url).includes('/desktop?') ? `ws://127.0.0.1:${port}` : url, p…`).
     * 验证场景 / Scenario: single-app window applies desktop clipboard policy to its RFB bridge
     * 协作入口 / Collaborators: `String(url).includes`, `String`.
     */
    const Redirect = function (url: string | URL, protocols?: string | string[]) {
      return new Native(String(url).includes('/desktop?') ? `ws://127.0.0.1:${port}` : url, protocols);
    };
    Object.setPrototypeOf(Redirect, Native);
    Redirect.prototype = Native.prototype;
    window.WebSocket = Redirect as unknown as typeof WebSocket;
  }, address.port);
  server.on('connection', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: socket。
   * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
   * Result: No explicit result value; callers observe completion, state changes or an exception.
   * 验证场景 / Scenario: single-app window applies desktop clipboard policy to its RFB bridge
   * 协作入口 / Collaborators: `sockets.push`, `socket.on`, `socket.send`, `Buffer.from`.
   */
  (socket) => {
    sockets.push(socket);
    let stage = 0;
    socket.on('message', /**
     * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
     * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
     * 输入 / Inputs: raw。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 验证场景 / Scenario: single-app window applies desktop clipboard policy to its RFB bridge
     * 协作入口 / Collaborators: `Buffer.isBuffer`, `Buffer.from`, `socket.send`, `Buffer.alloc`.
     */
    (raw) => {
      const bytes = Buffer.isBuffer(raw) ? raw : Buffer.from(raw as ArrayBuffer);
      if (stage === 0) { stage++; socket.send(Buffer.from([1, 1])); }
      else if (stage === 1) { stage++; socket.send(Buffer.alloc(4)); }
      else if (stage === 2) {
        stage++;
        const init = Buffer.alloc(24);
        init.writeUInt16BE(64, 0);
        init.writeUInt16BE(64, 2);
        Buffer.from([32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0]).copy(init, 4);
        socket.send(init);
      } else if (bytes[0] === 6 && bytes.length >= 8) sent.push(bytes.subarray(8).toString());
    });
    socket.send(Buffer.from('RFB 003.008\n'));
  });
  try {
    await app(page, ['desktop'], true);
    await page.route('**/api/vms', (route) =>
      route.fulfill({ json: [{ ...vm, distro: 'debian', status: 'running', poweredOn: true }] }));
    await page.route('**/api/vms/*/desktop*', (route) =>
      route.fulfill({ json: { status: 'stopped', log: '', preferences: {} } }));
    await page.route('**/api/vms/*/single-app*', (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: { sessions: [] } });
      return route.fulfill({ status: 201, json: {
        id: 'a45e91ec-c630-414e-befc-b66e53c76730', program: 'xterm',
        password: 'c2FrdXJh', networkIsolation: 'host', dataDirectory: '/home/single-app-fixture',
        resolution: '1024x768', status: 'running', startedAt: new Date().toISOString(),
      } });
    });
    await page.reload();
    await page.getByRole('tab', { name: '桌面', exact: true }).click();
    await page.getByRole('button', { name: '单应用窗口' }).click();
    const popupPromise = page.waitForEvent('popup');
    await page.getByRole('button', { name: '启动应用' }).click();
    const popup = await popupPromise;
    await expect(popup).toHaveTitle('xterm · Sakura');
    await popup.getByRole('button', { name: '剪贴板' }).click();
    const panel = popup.getByRole('region', { name: '单应用窗口剪贴板' });
    const incoming = panel.getByRole('textbox', { name: 'Linux 剪贴板文本' });
    const outgoing = panel.getByRole('textbox', { name: '发送到 Linux 的文本' });
    await expect(panel.getByRole('button', { name: '发送', exact: true })).toBeEnabled();
    /**
     * 中文功能：改变测试状态或保存受控输入，为后续调用和故障分支安排条件。
     * English: Change test state or save controlled input to arrange conditions for later calls and fault branches.
     * 输入 / Inputs: value: string。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 验证场景 / Scenario: single-app window applies desktop clipboard policy to its RFB bridge
     * 状态影响 / State effects: `header[0]`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
     * 协作入口 / Collaborators: `Buffer.from`, `Buffer.alloc`, `header.writeUInt32BE`, `sockets.at(-1)!.send`.
     */
    const serverClipboard = (value: string) => {
      const data = Buffer.from(value), header = Buffer.alloc(8);
      header[0] = 3;
      header.writeUInt32BE(data.length, 4);
      sockets.at(-1)!.send(Buffer.concat([header, data]));
    };
    serverClipboard('guest text');
    await expect(incoming).toHaveValue('guest text');
    await outgoing.fill('host text');
    await panel.getByRole('button', { name: '发送', exact: true }).click();
    await expect.poll(() => sent).toContain('host text');
    const policy = defaultClipboardPolicies();
    policy.defaults.desktop.copy = false;
    policy.defaults.desktop.paste = false;
    await page.evaluate((value) => localStorage.setItem('sakura-clipboard-policies', value),
      JSON.stringify(policy));
    await expect(incoming).toHaveValue('');
    await expect(outgoing).toHaveValue('');
    await expect(panel.getByRole('button', { name: '发送', exact: true })).toBeDisabled();
    await expect.poll(() => sockets.length).toBe(2);
    serverClipboard('must remain hidden');
    await expect(incoming).toHaveValue('');
    await popup.close();
  } finally {
    for (const socket of sockets) socket.terminate();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: Windows integration settings save and remove real registration plans without replacing defaults, and fit mobile
 * 协作入口 / Collaborators: `app`, `mkdtemp`, `join`, `tmpdir`.
 * 设计思路：将结果验证与 `finally` 收尾分离，正常完成和失败都经过相同收尾入口。
 * Design: Separate result verification from finally-based finalization so success and failure share the same finalization entry.
 */
// Both cases use a test registry and launcher; select the Windows adapter contract explicitly.
const windowsIntegrationRuntime = { supported: true, node: process.execPath, helper: resolve('scripts/native-open.mjs'), port: 7337 };

test('Windows integration settings save and remove real registration plans without replacing defaults, and fit mobile', async ({
  page,
}) => {
  await app(page);
  const directory = await mkdtemp(join(tmpdir(), 'sakura-native-browser-'));
  expect(resolve(directory).startsWith(resolve(tmpdir()) + sep)).toBe(true);
  const registrations: any[] = [];
  const native = new NativeIntegration(
    async () => [
      { vmId: vm.id, projectId: 'default', name: 'demo / 默认项目', host: directory, guest: '/workspace' },
    ],
    join(directory, 'native.json'),
    async (previous, next) => {
      registrations.push({ previous, next });
    },
    undefined,
    windowsIntegrationRuntime,
  );
  await native.init();
  await page.route('**/api/native-integration*', async (route) => {
    try {
      await route.fulfill({
        json:
          route.request().method() === 'GET'
            ? await native.view()
            : await native.action(route.request().postDataJSON()),
      });
    } catch (e: any) {
      await route.fulfill({ status: e.status || 400, json: { error: e.message } });
    }
  });
  try {
    await page.getByRole('button', { name: '系统设置', exact: true }).click();
    await page.getByRole('button', { name: '管理 Windows 集成', exact: true }).click();
    const panel = page.getByRole('region', { name: 'Windows 工作区集成' });
    await panel.getByLabel('添加“在 Sakura 工作区中打开”右键菜单').check();
    await panel.getByLabel('关联工作区').selectOption(`${vm.id}:default`);
    await panel.getByRole('button', { name: '添加扩展名关联' }).click();
    await panel.getByRole('button', { name: '保存 Windows 集成' }).click();
    await expect(panel.getByRole('status')).toHaveText('Windows 集成设置已保存');
    expect(registrations[0].next.some((entry: any) => entry.path === '.txt\\OpenWithProgids')).toBe(true);
    expect(registrations[0].next.some((entry: any) => entry.path === '.txt')).toBe(false);
    await page.reload();
    await page.getByRole('button', { name: '管理 Windows 集成', exact: true }).click();
    await expect(panel.getByLabel('添加“在 Sakura 工作区中打开”右键菜单')).toBeChecked();
    await expect(panel.getByRole('button', { name: '移除 .txt 关联' })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.screenshot({ path: 'artifacts/native-integration-mobile.png', fullPage: true });
    await panel.getByRole('button', { name: '移除菜单与文件关联' }).click();
    await expect(panel.getByLabel('添加“在 Sakura 工作区中打开”右键菜单')).not.toBeChecked();
    await expect(panel.getByRole('button', { name: '移除 .txt 关联' })).toHaveCount(0);
    expect(registrations.at(-1).next).toEqual([]);
  } finally {
    await native.close();
    await rm(directory, { recursive: true, force: true });
  }
});

for (const bits of [64, 32] as const) {
  /**
   * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
   * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
   * 输入 / Inputs: { page, }。
   * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
   * Result: No explicit result value; callers observe completion, state changes or an exception.
   * 状态影响 / State effects: `launchFailure`, `fail`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `page.on`, `app`, `mkdtemp`, `join`.
   * 设计思路：将结果验证与 `finally` 收尾分离，正常完成和失败都经过相同收尾入口。
   * Design: Separate result verification from finally-based finalization so success and failure share the same finalization entry.
   */
  test(`Windows native clipboard settings bind and launch ${bits}-bit executable rules, show failures, disable owned processes and fit mobile`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await app(page);
    const directory = await mkdtemp(join(tmpdir(), 'sakura-native-clipboard-browser-'));
    expect(resolve(directory).startsWith(resolve(tmpdir()) + sep)).toBe(true);
    const assets = join(directory, 'assets');
    await mkdir(assets);
    const files = [];
    const names = ['SakuraClipboardPolicy.dll', 'sakura-clipboard-controller.exe', 'MinHook-LICENSE.txt',
      'SakuraClipboardPolicy-x86.dll', 'sakura-clipboard-controller-x86.exe', 'Detours-LICENSE.md'];
    for (const name of names) {
      const bytes = Buffer.from(name);
      await writeFile(join(assets, name), bytes);
      files.push({
        name,
        size: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      });
    }
    await writeFile(
      join(assets, 'native-clipboard.json'),
      JSON.stringify({
        version: 3,
        architecture: 'x64',
        build: 'b'.repeat(64),
        files,
      }),
    );
    const image = 'D:\\Programs\\很长的应用程序目录和包含空格的文件名\\clipboard editor.exe';
    const identity = { pid: 10001, created: '134000000000000001', image, bits };
    const enabledHelpers: string[] = [];
    const launches: { file: string; args: string[] }[] = [];
    const child = { ...identity, pid: 10002, created: '134000000000000002' };
    let launched = false,
      launchFailure = false;
    let policy: any = { present: false },
      fail = false;
    const native = new NativeClipboard({
      file: join(directory, 'native.json'),
      assets,
      interval: 0,
      supported: true,
      /**
       * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
       * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
       * 输入 / Inputs: 无 / none。
       * 结果：返回分支计算值（`'a'.repeat(64)`），以 Promise 交付。
       * Result: Return the branch-computed value (`'a'.repeat(64)`) through a Promise.
       * 协作入口 / Collaborators: `'a'.repeat`.
       */
      hashImage: async () => 'a'.repeat(64),
      /**
       * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
       * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
       * 输入 / Inputs: 无 / none。
       * 结果：返回分支计算值（`bits`），以 Promise 交付。
       * Result: Return the branch-computed value (`bits`) through a Promise.
       */
      imageBits: async () => bits,
      /**
       * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
       * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
       * 输入 / Inputs: file; args; hooks; signal。
       * 结果：返回分支计算值（`child`），以 Promise 交付。
       * Result: Return the branch-computed value (`child`) through a Promise.
       * 状态影响 / State effects: `policy`, `launched`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
       * 失败 / Failure: `new Error('controlled startup refused before resume')`；异常由调用者或用例断言接收 / The caller or test assertions observe the exception.
       * 协作入口 / Collaborators: `launches.push`, `hooks.prepared`, `JSON.parse`, `readFile`.
       * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
       * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
       */
      launch: async (file, args, hooks, signal) => {
        launches.push({ file, args });
        if (launchFailure) throw new Error('controlled startup refused before resume');
        await hooks.prepared(child);
        const journal = JSON.parse(await readFile(join(directory, 'native.json'), 'utf8'));
        expect(journal.managed.some((item: any) => item.pid === child.pid)).toBe(true);
        policy = {
          present: true,
          ready: true,
          compatible: true,
          active: true,
          flags: Number(args[5]),
          maximum: Number(args[6]),
          blockedCopy: 5,
          blockedPaste: 2,
        };
        await hooks.attached(child, policy);
        expect(signal.aborted).toBe(false);
        launched = true;
        return child;
      },
      /**
       * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
       * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
       * 输入 / Inputs: file; args。
       * 结果：返回受控对象，公开字段包括 `processes`；各分支以实际返回对象为准。
       * Result: Return a controlled object exposing fields such as `processes`; the actual branch determines its shape.
       * 状态影响 / State effects: `policy`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
       * 失败 / Failure: `new Error('process rejects native attachment')`；异常由调用者或用例断言接收 / The caller or test assertions observe the exception.
       * 协作入口 / Collaborators: `enabledHelpers.push`, `Number`.
       * 设计思路：根据受控条件分别注入拒绝或结果，保持分支证据可观察，供调用者失败恢复用例复用。
       * Design: Inject rejection or results under controlled conditions while keeping branch evidence observable for caller recovery tests.
       */
      run: async (file, args) => {
        if (args[0] === 'list') return { processes: launched ? [identity, child] : [identity] };
        if (args[0] === 'status') return policy;
        if (args[8] === '1') enabledHelpers.push(file);
        if (fail) throw new Error('process rejects native attachment');
        policy = {
          present: true,
          ready: true,
          compatible: true,
          active: args[8] === '1',
          flags: Number(args[6]),
          maximum: Number(args[7]),
          blockedCopy: 5,
          blockedPaste: 2,
        };
        return policy;
      },
    });
    await native.init();
    await page.route('**/api/native-clipboard*', async (route) => {
      try {
        await route.fulfill({
          json:
            route.request().method() === 'GET'
              ? native.view()
              : await native.action(route.request().postDataJSON()),
        });
      } catch (error: any) {
        await route.fulfill({ status: error.status || 400, json: { error: error.message } });
      }
    });
    try {
      await page.getByRole('button', { name: '系统设置', exact: true }).click();
      await page.getByRole('button', { name: '管理 Windows 剪贴板策略', exact: true }).click();
      const panel = page.getByRole('region', { name: 'Windows 应用剪贴板策略' });
      await expect(panel.getByRole('option').filter({ hasText: image })).toContainText(`${bits} 位`);
      await panel.getByLabel('正在运行的应用').selectOption(`${identity.pid}:${identity.created}`);
      await panel.getByRole('button', { name: '添加或重新绑定应用' }).click();
      const controlled = panel.getByRole('button', { name: '受控启动此应用', exact: true });
      await expect(controlled).toBeDisabled();
      await expect(panel.getByLabel('允许复制与剪切', { exact: true })).toBeChecked();
      await panel.getByLabel('允许复制与剪切', { exact: true }).uncheck();
      await panel.getByLabel('阻止疑似敏感文本').check();
      await panel.getByLabel('文本上限').selectOption('4096');
      await panel.getByLabel('启用 Windows 应用策略').check();
      await panel.getByRole('button', { name: '保存 Windows 剪贴板策略', exact: true }).click();
      await expect(panel.getByRole('status')).toHaveText('Windows 剪贴板配置已保存；请查看各进程的应用状态');
      await expect(panel.getByText('已接入 Win32/OLE · 拒绝复制 5 · 拒绝粘贴 2')).toBeVisible();
      expect(policy.flags).toBe(14);
      expect(enabledHelpers.length).toBeGreaterThan(0);
      expect(
        enabledHelpers.every((file) =>
          file.endsWith(
            bits === 32 ? 'sakura-clipboard-controller-x86.exe' : 'sakura-clipboard-controller.exe',
          ),
        ),
      ).toBe(true);
      await expect(controlled).toBeEnabled();
      const argumentsInput = panel.getByLabel('启动参数（JSON 字符串数组）');
      await argumentsInput.fill('not JSON');
      await controlled.click();
      await expect(
        panel.getByRole('alert').filter({ hasText: '启动参数需填写 JSON 字符串数组' }),
      ).toBeVisible();
      await argumentsInput.fill('[1]');
      await controlled.click();
      await expect(
        panel.getByRole('alert').filter({ hasText: '启动参数需为最多 64 项的字符串数组' }),
      ).toBeVisible();
      expect(launches).toHaveLength(0);
      const literalArgs = ['', 'D:\\文件目录\\待编辑 文件.txt', 'a"b', 'trailing\\', '& $() %PATH% ; >'];
      await argumentsInput.fill(JSON.stringify(literalArgs));
      await controlled.click();
      await expect(panel.getByRole('status')).toHaveText('已按已保存规则启动应用');
      await expect(panel.getByText('受管进程状态（2）')).toBeVisible();
      expect(launches).toHaveLength(1);
      expect(
        launches[0].file.endsWith(
          bits === 32 ? 'sakura-clipboard-controller-x86.exe' : 'sakura-clipboard-controller.exe',
        ),
      ).toBe(true);
      expect(
        launches[0].args[4].endsWith(
          bits === 32 ? 'SakuraClipboardPolicy-x86.dll' : 'SakuraClipboardPolicy.dll',
        ),
      ).toBe(true);
      expect(launches[0].args.slice(8)).toEqual(literalArgs);
      expect(policy.flags).toBe(14);
      expect(policy.maximum).toBe(4096);
      await native.action({
        action: 'configure',
        version: native.view().version,
        settings: native.view().settings,
      });
      await controlled.click();
      await expect(panel.getByRole('alert').filter({ hasText: '剪贴板配置已改变' })).toBeVisible();
      expect(launches).toHaveLength(1);
      launchFailure = true;
      await expect(controlled).toBeEnabled();
      await controlled.click();
      await expect(
        panel.getByRole('alert').filter({ hasText: 'controlled startup refused before resume' }),
      ).toBeVisible();
      expect(launches).toHaveLength(2);
      await page.reload();
      await page.getByRole('button', { name: '管理 Windows 剪贴板策略', exact: true }).click();
      await expect(panel.getByLabel('允许复制与剪切', { exact: true })).not.toBeChecked();
      await panel.getByLabel('允许粘贴', { exact: true }).uncheck();
      await expect(controlled).toBeDisabled();
      fail = true;
      await panel.getByRole('button', { name: '保存 Windows 剪贴板策略', exact: true }).click();
      await expect(
        panel.getByRole('alert').filter({ hasText: 'process rejects native attachment' }).first(),
      ).toBeVisible();
      await expect(panel.getByText('未应用当前规则 · 拒绝复制 5 · 拒绝粘贴 2').first()).toBeVisible();
      await page.setViewportSize({ width: 390, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      const suffix = bits === 32 ? '-x86' : '';
      await page.screenshot({
        path: `artifacts/native-clipboard-mobile${suffix}.png`,
        fullPage: true,
      });
      await panel.screenshot({ path: `artifacts/native-clipboard-panel-mobile${suffix}.png` });
      fail = false;
      await panel.getByRole('button', { name: '停用 Windows 应用策略' }).click();
      await expect(panel.getByLabel('启用 Windows 应用策略')).not.toBeChecked();
      await expect(panel.getByText('已停用 · 拒绝复制 5 · 拒绝粘贴 2').first()).toBeVisible();
      await expect(controlled).toBeDisabled();
      expect(policy.active).toBe(false);
      expect(errors).toEqual([]);
    } finally {
      await native.close();
      await rm(directory, { recursive: true, force: true });
    }
  });
}

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: Explorer handoffs preserve explicit project selection, open directories and files, and launch mapped host copies
 * 协作入口 / Collaborators: `app`, `mkdtemp`, `join`, `tmpdir`.
 * 设计思路：将结果验证与 `finally` 收尾分离，正常完成和失败都经过相同收尾入口。
 * Design: Separate result verification from finally-based finalization so success and failure share the same finalization entry.
 */
test('Explorer handoffs preserve explicit project selection, open directories and files, and launch mapped host copies', async ({
  page,
}) => {
  await app(page, ['projects', 'files', 'sync'], true);
  const directory = await mkdtemp(join(tmpdir(), 'sakura-native-handoff-'));
  expect(resolve(directory).startsWith(resolve(tmpdir()) + sep)).toBe(true);
  const file = join(directory, 'hello.txt');
  await writeFile(file, 'hello from Linux');
  const projectId = 'aaaaaaaaaaaaaaaa',
    launches: any[] = [],
    reads: string[] = [];
  const native = new NativeIntegration(
    async () => [{ vmId: vm.id, projectId, name: '第二项目', host: directory, guest: '/workspace/second' }],
    join(directory, 'native.json'),
    async () => {},
    async (file, args) => {
      launches.push({ file, args });
    },
    windowsIntegrationRuntime,
  );
  await native.init();
  await native.action({
    action: 'configure',
    version: 1,
    settings: { contextMenu: true, editor: 'notepad', associations: [] },
  });
  await page.route('**/api/native-integration*', async (route) => {
    try {
      await route.fulfill({
        json:
          route.request().method() === 'GET'
            ? await native.view()
            : await native.action(route.request().postDataJSON()),
      });
    } catch (e: any) {
      await route.fulfill({ status: e.status || 400, json: { error: e.message } });
    }
  });
  await page.route('**/api/vms', (route) =>
    route.fulfill({ json: [{ ...vm, status: 'running', poweredOn: true }] }),
  );
  await page.route('**/api/vms/*/projects*', (route) =>
    route.fulfill({
      json: {
        active: 'default',
        projects: [
          { id: 'default', name: '默认项目' },
          { id: projectId, name: '第二项目' },
        ],
      },
    }),
  );
  await page.route('**/api/vms/*/files?*', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/vms/*/history*', (route) => route.fulfill({ json: { items: [] } }));
  await page.route('**/api/vms/*/file?*', (route) => {
    reads.push(route.request().url());
    return route.fulfill({ json: { content: 'hello from Linux', version: 'a'.repeat(64) } });
  });
  try {
    const folder: any = await native.action({ action: 'receive', path: directory });
    await page.goto('/#native=' + folder.ticket);
    await expect(page.getByLabel('Linux 文件路径', { exact: true })).toHaveValue('/workspace/second');
    const ticket: any = await native.action({ action: 'receive', path: file });
    await page.evaluate((ticket) => {
      location.hash = 'native=' + ticket;
    }, ticket.ticket);
    await expect(page.locator('.cm-content')).toContainText('hello from Linux');
    expect(reads.some((value) => new URL(value).searchParams.get('project') === projectId)).toBe(true);
    await page.getByRole('button', { name: '用宿主编辑器打开' }).click();
    await expect.poll(() => launches.length).toBe(1);
    expect(launches[0].args).toEqual([file]);
    expect(new URL(page.url()).hash).toBe('');
    await page.evaluate(() => {
      location.hash = 'native-error=' + encodeURIComponent('<script>bad()</script>');
    });
    await expect(page.getByRole('alert').filter({ hasText: '<script>bad()</script>' })).toBeVisible();
  } finally {
    await native.close();
    await rm(directory, { recursive: true, force: true });
  }
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: local assistant requires a reviewed redacted preview, renders model text safely and exports an unexecuted command plan
 * 协作入口 / Collaborators: `app`, `mkdtemp`, `join`, `tmpdir`.
 * 设计思路：将结果验证与 `finally` 收尾分离，正常完成和失败都经过相同收尾入口。
 * Design: Separate result verification from finally-based finalization so success and failure share the same finalization entry.
 */
test('local assistant requires a reviewed redacted preview, renders model text safely and exports an unexecuted command plan', async ({
  page,
}) => {
  await app(page);
  const directory = await mkdtemp(join(tmpdir(), 'sakura-assistant-browser-'));
  expect(resolve(directory).startsWith(resolve(tmpdir()) + sep)).toBe(true);
  const chats: any[] = [];
  const assistant = new LocalAssistant(join(directory, 'assistant.json'), /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: url; init。
   * 结果：返回分支计算值（`Response.json({ models: [{ name: 'fixture:local', size: 1048576, details: { form… / Response.json({ details: { format: 'gguf' }, model_info: { 'general.architecture…`），以 Promise 交付。
   * Result: Return the branch-computed value (`Response.json({ models: [{ name: 'fixture:local', size: 1048576, details: { form… / Response.json({ details: { format: 'gguf' }, model_info: { 'general.architecture…`) through a Promise.
   * 验证场景 / Scenario: local assistant requires a reviewed redacted preview, renders model text safely and exports an unexecuted command plan
   * 协作入口 / Collaborators: `String(url).endsWith`, `String`, `Response.json`, `JSON.parse`.
   */
  async (url, init) => {
    if (String(url).endsWith('/api/tags'))
      return Response.json({
        models: [{ name: 'fixture:local', size: 1048576, details: { format: 'gguf' } }],
      });
    if (String(url).endsWith('/api/show'))
      return Response.json({
        details: { format: 'gguf' },
        model_info: { 'general.architecture': 'fixture' },
      });
    const body = JSON.parse(String(init?.body));
    chats.push(body);
    const content = body.format
      ? JSON.stringify({
          goal: '查看项目状态',
          assumptions: [],
          steps: [
            { purpose: '读取 Git 状态', command: 'git status --short', risk: 'read', verify: '检查退出状态' },
          ],
        })
      : '<script>window.MODEL_EXECUTED = true</script>\nUse an assertion.';
    return Response.json({ model: 'fixture:local', done: true, message: { role: 'assistant', content } });
  });
  await assistant.init();
  await page.route('**/api/assistant', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: assistant.view() }) / route.fulfill({ json: value })`），以 Promise 交付。
   * Result: Return the branch-computed value (`route.fulfill({ json: assistant.view() }) / route.fulfill({ json: value })`) through a Promise.
   * 验证场景 / Scenario: local assistant requires a reviewed redacted preview, renders model text safely and exports an unexecuted command plan
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.fulfill`, `assistant.view`.
   * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
   * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
   */
  async (route) => {
    try {
      if (route.request().method() === 'GET') return route.fulfill({ json: assistant.view() });
      const input = assistantRequest.parse(route.request().postDataJSON());
      const value =
        input.action === 'configure'
          ? await assistant.configure(input.version, input.settings)
          : input.action === 'models'
            ? await assistant.models()
            : input.action === 'preview'
              ? assistant.preview(input.input)
              : await assistant.generate(input.previewId);
      return route.fulfill({ json: value });
    } catch (error: any) {
      return route.fulfill({ status: error.status || 400, json: { error: error.message } });
    }
  });
  try {
    await page.getByRole('button', { name: '系统设置', exact: true }).click();
    await page.getByRole('button', { name: '打开本地助手', exact: true }).click();
    const panel = page.getByRole('region', { name: '本地 AI 编程助手' });
    await panel.getByLabel('启用本地模型连接').check();
    await panel.getByLabel('模型名称', { exact: true }).fill('fixture:local');
    await panel.getByRole('button', { name: '保存模型设置' }).click();
    await panel.getByRole('button', { name: '读取本地模型' }).click();
    await expect(panel.getByRole('status')).toContainText('1 个本地模型');
    await panel.getByLabel('助手任务').selectOption('tests');
    await panel.getByLabel('问题或目标').fill('Create a test');
    await panel
      .getByLabel('代码或上下文（可选）')
      .fill('const total = 3;\npassword = PRIVATE_BROWSER_SECRET');
    await panel.getByRole('button', { name: '预览发送内容' }).click();
    await expect(panel.getByLabel('脱敏发送内容')).toContainText('[REDACTED]');
    await expect(panel.getByLabel('脱敏发送内容')).not.toContainText('PRIVATE_BROWSER_SECRET');
    expect(chats).toHaveLength(0);
    await panel.getByLabel('问题或目标').fill('Create two tests');
    await expect(panel.getByRole('button', { name: '发送到本地模型' })).toHaveCount(0);
    await panel.getByRole('button', { name: '预览发送内容' }).click();
    await panel.getByRole('button', { name: '发送到本地模型' }).click();
    await expect(panel.getByLabel('模型返回内容')).toContainText('<script>');
    expect(await page.evaluate(() => (window as any).MODEL_EXECUTED)).toBeUndefined();
    expect(JSON.stringify(chats)).not.toContain('PRIVATE_BROWSER_SECRET');
    await panel.getByLabel('助手任务').selectOption('plan');
    await panel.getByRole('button', { name: '预览发送内容' }).click();
    await panel.getByRole('button', { name: '发送到本地模型' }).click();
    await expect(panel.getByRole('heading', { name: '命令计划 · 等待人工审阅' })).toBeVisible();
    await expect(panel.locator('.assistant-result')).toContainText('git status --short');
    const download = page.waitForEvent('download');
    await panel.getByRole('button', { name: '下载本次结果' }).click();
    const output = JSON.parse(await readFile((await (await download).path())!, 'utf8'));
    expect(output.executed).toBe(false);
    expect(output.requiresReview).toBe(true);
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain(
      'PRIVATE_BROWSER_SECRET',
    );
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.reload();
    await page.getByRole('button', { name: '系统设置', exact: true }).click();
    await page.getByRole('button', { name: '打开本地助手', exact: true }).click();
    await expect(panel.getByLabel('代码或上下文（可选）')).toHaveValue('');
    await expect(panel.locator('.assistant-result')).toHaveCount(0);
  } finally {
    await page.unrouteAll({ behavior: 'wait' });
    await assistant.close();
    await rm(directory, { recursive: true, force: true });
  }
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: webhook settings save real routes, show one-time secrets, deliver tests, preserve edits and cancel on disable
 * 协作入口 / Collaborators: `app`, `mkdtemp`, `join`, `tmpdir`.
 * 设计思路：将结果验证与 `finally` 收尾分离，正常完成和失败都经过相同收尾入口。
 * Design: Separate result verification from finally-based finalization so success and failure share the same finalization entry.
 */
test('webhook settings save real routes, show one-time secrets, deliver tests, preserve edits and cancel on disable', async ({
  page,
}) => {
  await app(page);
  const directory = await mkdtemp(join(tmpdir(), 'sakura-webhook-browser-'));
  expect(resolve(directory).startsWith(resolve(tmpdir()) + sep)).toBe(true);
  const received: string[] = [];
  const webhooks = new Webhooks(
    async () => [],
    join(directory, 'webhooks.json'),
    async (_url, init) => {
      received.push(String(init?.body));
      return new Response(null, { status: 204 });
    },
  );
  await webhooks.init(false);
  await page.route('**/api/webhooks', async (route) => {
    try {
      if (route.request().method() === 'GET') return route.fulfill({ json: webhooks.view() });
      const value = await webhooks.configure(route.request().postDataJSON());
      await webhooks.tick();
      return route.fulfill({
        json: { ...webhooks.view(), ...('secret' in value ? { secret: value.secret } : {}) },
      });
    } catch (error: any) {
      return route.fulfill({ status: error.status || 400, json: { error: error.message } });
    }
  });
  try {
    await page.getByRole('button', { name: '系统设置', exact: true }).click();
    await page.getByRole('button', { name: '管理事件通知', exact: true }).click();
    const panel = page.getByRole('region', { name: '事件与告警通知设置' });
    await panel.getByLabel('接收端名称', { exact: true }).fill('Production receiver');
    await panel.getByLabel('Webhook 接收地址').fill('https://receiver.example/events');
    await panel.getByLabel('匹配全部标签').fill('production, api');
    await panel.getByLabel('启用自动投递').check();
    await panel.getByLabel('备份', { exact: true }).check();
    await panel.getByRole('button', { name: '添加接收端', exact: true }).click();
    const receiver = panel.getByRole('article', { name: '接收端 Production receiver' });
    await expect(receiver).toContainText('production、api');
    const secret = await panel.getByLabel('本次签名密钥（仅显示一次）').inputValue();
    expect(secret).toMatch(/^[a-f0-9]{64}$/);
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain(
      secret,
    );
    await receiver.getByRole('button', { name: '测试投递' }).click();
    await expect(panel.locator('.webhook-delivery')).toContainText('已送达');
    expect(received).toHaveLength(1);
    expect(JSON.parse(received[0]).type).toBe('test');
    await receiver.getByRole('button', { name: '编辑接收端' }).click();
    await expect(panel.getByLabel('匹配全部标签')).toHaveValue('production, api');
    await panel.getByLabel('接收端名称', { exact: true }).fill('Draft survives polling');
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(panel.getByLabel('接收端名称', { exact: true })).toHaveValue('Draft survives polling');
    await panel.getByLabel('启用自动投递').uncheck();
    await panel.getByRole('button', { name: '保存接收端' }).click();
    await expect(panel.getByRole('article', { name: '接收端 Draft survives polling' })).toContainText(
      '已停用',
    );
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.reload();
    await page.getByRole('button', { name: '系统设置', exact: true }).click();
    await page.getByRole('button', { name: '管理事件通知', exact: true }).click();
    await expect(panel.getByRole('article', { name: '接收端 Draft survives polling' })).toBeVisible();
    await expect(panel.getByLabel('本次签名密钥（仅显示一次）')).toHaveCount(0);
    await panel.getByRole('button', { name: '移除接收端' }).click();
    await expect(panel.getByRole('article')).toHaveCount(0);
  } finally {
    await page.unrouteAll({ behavior: 'wait' });
    await webhooks.close();
    await rm(directory, { recursive: true, force: true });
  }
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: automation rules preview events before explicitly enabling a real VM action
 * 状态影响 / State effects: `now`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
 * 协作入口 / Collaborators: `app`, `mkdtemp`, `join`, `tmpdir`.
 * 设计思路：将结果验证与 `finally` 收尾分离，正常完成和失败都经过相同收尾入口。
 * Design: Separate result verification from finally-based finalization so success and failure share the same finalization entry.
 */
test('automation rules preview events before explicitly enabling a real VM action', async ({ page }) => {
  await app(page);
  const directory = await mkdtemp(join(tmpdir(), 'sakura-automation-browser-'));
  expect(resolve(directory).startsWith(resolve(tmpdir()) + sep)).toBe(true);
  let now = Date.now();
  const events: Array<{ id: string; type: 'job.finished'; occurredAt: string; vmId: string;
    status: 'error'; tags: string[] }> = [];
  const started: string[] = [];
  const machine = {
    /**
     * 中文功能：读取或解析本组夹具的可观察状态，供业务调用或后续断言使用。
     * English: Read or resolve observable fixture state for business calls or subsequent assertions.
     * 输入 / Inputs: 无 / none。
     * 结果：返回分支计算值（`vm`）。
     * Result: Return the branch-computed value (`vm`).
     * 验证场景 / Scenario: automation rules preview events before explicitly enabling a real VM action
     */
    get: () => vm, /**
     * 中文功能：核对测试输入、权威证据或输出条件；具体判定、断言或拒绝方式由函数体规定。
     * English: Check test inputs, authority evidence or output conditions; the body defines its decision, assertion or rejection behavior.
     * 输入 / Inputs: 无 / none。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 验证场景 / Scenario: automation rules preview events before explicitly enabling a real VM action
     */
    requireUnlocked: () => {},
    /**
     * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
     * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
     * 输入 / Inputs: id: string。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 验证场景 / Scenario: automation rules preview events before explicitly enabling a real VM action
     * 协作入口 / Collaborators: `started.push`.
     */
    start: async (id: string) => { started.push(id); },
    /**
     * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
     * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
     * 输入 / Inputs: 无 / none。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 验证场景 / Scenario: automation rules preview events before explicitly enabling a real VM action
     */
    stop: async () => {}, /**
     * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
     * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
     * 输入 / Inputs: 无 / none。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 验证场景 / Scenario: automation rules preview events before explicitly enabling a real VM action
     */
    suspend: async () => {}, /**
     * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
     * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
     * 输入 / Inputs: 无 / none。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 验证场景 / Scenario: automation rules preview events before explicitly enabling a real VM action
     */
    resume: async () => {},
  } as unknown as Machines;
  const rules = new AutomationRules(async () => events, machine,
    join(directory, 'rules.json'), () => now);
  await rules.init(false);
  await page.route('**/api/automation-rules', async (route) => {
    try {
      if (route.request().method() === 'GET') return route.fulfill({ json: rules.view() });
      return route.fulfill({ json: await rules.configure(route.request().postDataJSON()) });
    } catch (error: any) {
      return route.fulfill({ status: error.status || 400, json: { error: error.message } });
    }
  });
  try {
    await page.getByRole('button', { name: '系统设置', exact: true }).click();
    await page.getByRole('button', { name: '管理自动化规则' }).click();
    const panel = page.getByRole('region', { name: '事件自动化规则' });
    await panel.getByLabel('规则名称').fill('失败后启动');
    await panel.getByLabel('新告警').uncheck();
    await panel.getByLabel('任务完成').check();
    await panel.getByLabel('失败').check();
    await panel.getByLabel('启用规则').check();
    await panel.getByRole('button', { name: '保存规则' }).click();
    await expect(panel.locator('.automation-rule-row')).toContainText('预览中');
    now += 1000;
    events.push({ id: 'a'.repeat(64), type: 'job.finished', occurredAt: new Date(now).toISOString(),
      vmId: vm.id, status: 'error', tags: [] });
    await rules.tick();
    await panel.getByRole('button', { name: '刷新' }).click();
    await expect(panel.getByText(/仅预览/)).toBeVisible();
    expect(started).toEqual([]);
    await panel.locator('.automation-rule-row').getByRole('button', { name: '编辑' }).click();
    await panel.getByLabel(/实际执行实例操作/).check();
    await panel.getByRole('button', { name: '保存规则' }).click();
    await expect(panel.locator('.automation-rule-row')).toContainText('实际执行');
    now += 1000;
    events.push({ id: 'b'.repeat(64), type: 'job.finished', occurredAt: new Date(now).toISOString(),
      vmId: vm.id, status: 'error', tags: [] });
    await rules.tick();
    expect(started).toEqual([vm.id]);
    await panel.getByRole('button', { name: '刷新' }).click();
    await expect(panel.getByText(/启动实例.*成功/)).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  } finally {
    await page.unrouteAll({ behavior: 'wait' });
    await rules.close();
    await rm(directory, { recursive: true, force: true });
  }
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: reviewed Runbook rules expose exact steps before approval and run once for a matching alert
 * 状态影响 / State effects: `now`, `events`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
 * 协作入口 / Collaborators: `app`, `mkdtemp`, `join`, `tmpdir`.
 * 设计思路：将结果验证与 `finally` 收尾分离，正常完成和失败都经过相同收尾入口。
 * Design: Separate result verification from finally-based finalization so success and failure share the same finalization entry.
 */
test('reviewed Runbook rules expose exact steps before approval and run once for a matching alert', async ({ page }) => {
  await app(page);
  const directory = await mkdtemp(join(tmpdir(), 'sakura-runbook-browser-'));
  expect(resolve(directory).startsWith(resolve(tmpdir()) + sep)).toBe(true);
  let now = Date.now();
  let events: Array<{ id: string; type: 'alert.raised'; occurredAt: string; vmId: string;
    kind: 'service'; tags: string[] }> = [];
  const calls: string[][] = [];
  const machine = { /**
   * 中文功能：读取或解析本组夹具的可观察状态，供业务调用或后续断言使用。
   * English: Read or resolve observable fixture state for business calls or subsequent assertions.
   * 输入 / Inputs: 无 / none。
   * 结果：返回分支计算值（`vm`）。
   * Result: Return the branch-computed value (`vm`).
   * 验证场景 / Scenario: reviewed Runbook rules expose exact steps before approval and run once for a matching alert
   */
  get: () => vm, /**
   * 中文功能：核对测试输入、权威证据或输出条件；具体判定、断言或拒绝方式由函数体规定。
   * English: Check test inputs, authority evidence or output conditions; the body defines its decision, assertion or rejection behavior.
   * 输入 / Inputs: 无 / none。
   * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
   * Result: No explicit result value; callers observe completion, state changes or an exception.
   * 验证场景 / Scenario: reviewed Runbook rules expose exact steps before approval and run once for a matching alert
   */
  requireUnlocked: () => {}, /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: 无 / none。
   * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
   * Result: No explicit result value; callers observe completion, state changes or an exception.
   * 验证场景 / Scenario: reviewed Runbook rules expose exact steps before approval and run once for a matching alert
   */
  start: async () => {},
    /**
     * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
     * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
     * 输入 / Inputs: 无 / none。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 验证场景 / Scenario: reviewed Runbook rules expose exact steps before approval and run once for a matching alert
     */
    stop: async () => {}, /**
     * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
     * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
     * 输入 / Inputs: 无 / none。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 验证场景 / Scenario: reviewed Runbook rules expose exact steps before approval and run once for a matching alert
     */
    suspend: async () => {}, /**
     * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
     * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
     * 输入 / Inputs: 无 / none。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 验证场景 / Scenario: reviewed Runbook rules expose exact steps before approval and run once for a matching alert
     */
    resume: async () => {} } as unknown as Machines;
  const rules = new AutomationRules(async () => events, machine,
    join(directory, 'rules.json'), () => now, () => false, () => {}, async (_id, steps) => {
      calls.push(steps.map((step) => step.command));
      return { code: 0, results: steps.map(() => ({ code: 0 })) };
    });
  await rules.init(false);
  await page.route('**/api/automation-rules', async (route) => {
    try {
      if (route.request().method() === 'GET') return route.fulfill({ json: rules.view() });
      return route.fulfill({ json: await rules.configure(route.request().postDataJSON()) });
    } catch (error: any) {
      return route.fulfill({ status: error.status || 400, json: { error: error.message } });
    }
  });
  try {
    await page.getByRole('button', { name: '系统设置', exact: true }).click();
    await page.getByRole('button', { name: '管理自动化规则' }).click();
    const panel = page.getByRole('region', { name: '事件自动化规则' });
    await panel.getByLabel('规则名称').fill('修复服务');
    await panel.getByRole('combobox', { name: /实例操作/ }).selectOption('runbook');
    await panel.getByRole('button', { name: '添加步骤' }).click();
    await panel.getByLabel('步骤名称').fill('重建标记');
    await panel.getByLabel('Shell 命令').fill('touch /workspace/repaired');
    await panel.getByLabel('启用规则').check();
    await panel.getByRole('button', { name: '保存规则' }).click();
    await expect(panel.locator('.automation-rule-row')).toContainText('预览中');
    await panel.locator('.automation-rule-row').getByRole('button', { name: '预览最近事件' }).click();
    await expect(panel.getByText('touch /workspace/repaired')).toBeVisible();
    await panel.getByRole('button', { name: '批准并启用自动修复' }).click();
    await expect(panel.locator('.automation-rule-row')).toContainText('实际执行');
    now += 1000;
    events = [{ id: 'f'.repeat(64), type: 'alert.raised', kind: 'service',
      occurredAt: new Date(now).toISOString(), vmId: vm.id, tags: [] }];
    await rules.tick();
    await rules.tick();
    expect(calls).toEqual([['touch /workspace/repaired']]);
    await panel.getByRole('button', { name: '刷新' }).click();
    await expect(panel.getByText(/重建标记\(0\)/)).toBeVisible();
  } finally {
    await page.unrouteAll({ behavior: 'wait' });
    await rules.close();
    await rm(directory, { recursive: true, force: true });
  }
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: plugin rollout previews a host cohort, persists a policy and explains next startup
 * 协作入口 / Collaborators: `app`, `mkdtemp`, `join`, `tmpdir`.
 * 设计思路：将结果验证与 `finally` 收尾分离，正常完成和失败都经过相同收尾入口。
 * Design: Separate result verification from finally-based finalization so success and failure share the same finalization entry.
 */
test('plugin rollout previews a host cohort, persists a policy and explains next startup', async ({ page }) => {
  await app(page);
  const directory = await mkdtemp(join(tmpdir(), 'sakura-rollout-browser-'));
  expect(resolve(directory).startsWith(resolve(tmpdir()) + sep)).toBe(true);
  const rollouts = new FeatureRollouts(join(directory, 'rollouts.json'));
  await rollouts.init();
  await page.route('**/api/feature-rollouts', async (route) => {
    try {
      if (route.request().method() === 'GET') return route.fulfill({ json: {
        ...rollouts.view(), selected: ['metrics'], active: ['metrics'],
      } });
      return route.fulfill({ json: await rollouts.configure(route.request().postDataJSON()) });
    } catch (error: any) {
      return route.fulfill({ status: error.status || 400, json: { error: error.message } });
    }
  });
  try {
    await page.getByRole('button', { name: '系统设置', exact: true }).click();
    await page.getByRole('button', { name: '管理插件灰度' }).click();
    const panel = page.getByRole('region', { name: '插件功能灰度' });
    await panel.getByLabel('插件', { exact: true }).selectOption('metrics');
    await panel.getByLabel(/放行比例/).fill('0');
    await panel.getByRole('button', { name: '预览当前主机' }).click();
    await expect(panel.getByRole('region', { name: '当前草稿预览', exact: true })).toContainText('将跳过');
    await panel.getByRole('button', { name: '保存灰度策略' }).click();
    await expect(panel.locator('.rollout-state-grid')).toContainText('下次启动分桶：未命中');
    expect(rollouts.decision('metrics').allowed).toBe(false);
    await panel.getByRole('button', { name: '刷新' }).click();
    await expect(panel.getByLabel(/放行比例/)).toHaveValue('0');
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  } finally {
    await page.unrouteAll({ behavior: 'wait' });
    await rollouts.close();
    await rm(directory, { recursive: true, force: true });
  }
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: host pairing connects over pinned TLS and shows remote resources and revocation
 * 失败 / Failure: `new Error('No test port')`; `new Error('Pairing code was not issued')`；异常由调用者或用例断言接收 / The caller or test assertions observe the exception.
 * 协作入口 / Collaborators: `app`, `mkdtemp`, `join`, `tmpdir`.
 * 设计思路：将结果验证与 `finally` 收尾分离，正常完成和失败都经过相同收尾入口。
 * Design: Separate result verification from finally-based finalization so success and failure share the same finalization entry.
 */
test('host pairing connects over pinned TLS and shows remote resources and revocation', async ({ page }) => {
  await app(page);
  const directory = await mkdtemp(join(tmpdir(), 'sakura-peers-browser-'));
  expect(resolve(directory).startsWith(resolve(tmpdir()) + sep)).toBe(true);
  const probe = createTcpServer();
  await new Promise<void>((done) => probe.listen(0, '127.0.0.1', done));
  const address = probe.address();
  if (!address || typeof address === 'string') throw new Error('No test port');
  const port = address.port;
  await new Promise<void>((done) => probe.close(() => done()));
  /**
   * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
   * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
   * 输入 / Inputs: 无 / none。
   * 结果：返回分支计算值（`({ platform: 'win32', arch: 'x64', cpus: 8, memoryTotal: 16 * 1024 ** 3, memoryF…`），以 Promise 交付。
   * Result: Return the branch-computed value (`({ platform: 'win32', arch: 'x64', cpus: 8, memoryTotal: 16 * 1024 ** 3, memoryF…`) through a Promise.
   * 验证场景 / Scenario: host pairing connects over pinned TLS and shows remote resources and revocation
   */
  const sample = async () => ({ platform: 'win32', arch: 'x64', cpus: 8,
    memoryTotal: 16 * 1024 ** 3, memoryFree: 8 * 1024 ** 3,
    load: [0.1, 0.2, 0.3], vmCount: 3, runningVms: 2 });
  /**
   * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
   * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
   * 输入 / Inputs: 无 / none。
   * 结果：返回分支计算值（`({ ...await sample(), cpus: 16, memoryFree: 32 * 1024 ** 3, load: [0, 0, 0] })`），以 Promise 交付。
   * Result: Return the branch-computed value (`({ ...await sample(), cpus: 16, memoryFree: 32 * 1024 ** 3, load: [0, 0, 0] })`) through a Promise.
   * 验证场景 / Scenario: host pairing connects over pinned TLS and shows remote resources and revocation
   * 协作入口 / Collaborators: `sample`.
   */
  const remoteSample = async () => ({ ...await sample(), cpus: 16,
    memoryFree: 32 * 1024 ** 3, load: [0, 0, 0] });
  const targetFile = join(directory, 'target.json');
  const setup = new HostPeers(remoteSample, targetFile, 'Remote');
  await setup.init(false);
  await setup.configure({ operation: 'listener', listener: {
    enabled: true, host: '127.0.0.1', port,
  } });
  await setup.close();
  const target = new HostPeers(remoteSample, targetFile, 'Remote');
  await target.init(true);
  const pairing = await target.configure({ operation: 'create-code' });
  expect('pairing' in pairing).toBe(true);
  if (!('pairing' in pairing)) throw new Error('Pairing code was not issued');
  const local = new HostPeers(sample, join(directory, 'local.json'), 'Local');
  await local.init(false);
  await page.route('**/api/host-peers', async (route) => {
    try {
      if (route.request().method() === 'GET') return route.fulfill({ json: {
        ...local.view(), local: await local.status(),
      } });
      return route.fulfill({ json: await local.configure(route.request().postDataJSON()) });
    } catch (error: any) {
      return route.fulfill({ status: error.status || 400, json: { error: error.message } });
    }
  });
  await page.route('**/api/cold-migrations', (route) => route.fulfill({ json: {
    enabled: true, entries: [{ vmId: '00000000-0000-4000-8000-000000000001',
      transferId: '00000000-0000-4000-8000-000000000002',
      peerId: '00000000-0000-4000-8000-000000000003',
      targetName: 'migrated', status: 'copied',
      remoteVmId: '00000000-0000-4000-8000-000000000004',
      updatedAt: new Date().toISOString() }],
  } }));
  await page.route('**/api/snapshot-replications', (route) => route.fulfill({ json: {
    enabled: true, entries: [{ vmId: '00000000-0000-4000-8000-000000000001',
      snapshotId: '00000000-0000-4000-8000-000000000005',
      transferId: '00000000-0000-4000-8000-000000000006',
      peerId: '00000000-0000-4000-8000-000000000003',
      targetName: 'historical-copy', status: 'replicated',
      remoteVmId: '00000000-0000-4000-8000-000000000007', sha256: 'a'.repeat(64),
      updatedAt: new Date().toISOString() }],
  } }));
  try {
    await page.getByRole('button', { name: '系统设置', exact: true }).click();
    await page.getByRole('button', { name: '管理主机配对' }).click();
    const panel = page.getByRole('region', { name: '主机配对与多主机状态' });
    await panel.getByLabel(/HTTPS 地址/).fill(`https://127.0.0.1:${port}/`);
    await panel.getByLabel('远端 TLS 指纹').fill(target.view().fingerprint);
    await panel.getByLabel('远端一次性配对码').fill(pairing.pairing!.value);
    await panel.getByRole('button', { name: '连接并配对' }).click();
    await expect(panel.locator('.host-peer-resource')).toHaveCount(2);
    await expect(panel.locator('.host-peer-resource').last().locator('.peers-metrics > div')
      .filter({ hasText: /^实例/ }).locator('dd')).toHaveText('2 运行 / 3 总数');
    await panel.getByRole('button', { name: '计算主机评分' }).click();
    const ranking = panel.getByLabel('主机评分结果');
    await expect(ranking.locator('.host-peer-row').first()).toContainText('Remote');
    await expect(ranking.locator('.host-peer-row').first()).toContainText('评分');
    await expect(panel.getByText(/migrated.*目标已导入，源仍保留/)).toBeVisible();
    await expect(panel.getByText(/historical-copy.*已校验并导入/)).toBeVisible();
    await expect(panel.getByText(/迁移目标 ID/)).toBeVisible();
    await expect(panel.getByText(/主机维护排空/)).toBeVisible();
    await target.configure({ operation: 'revoke-inbound', id: target.view().incoming[0].id });
    await panel.getByRole('button', { name: '检查全部主机' }).click();
    await expect(panel.getByText(/连接失败：远端返回 HTTP 401/)).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  } finally {
    await page.unrouteAll({ behavior: 'wait' });
    await local.close();
    await target.close();
    await rm(directory, { recursive: true, force: true });
  }
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: session locking removes private UI, idle polling does not renew access, and passwords stay out of browser storage
 * 状态影响 / State effects: `now`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
 * 协作入口 / Collaborators: `app`, `mkdtemp`, `join`, `tmpdir`.
 * 设计思路：将结果验证与 `finally` 收尾分离，正常完成和失败都经过相同收尾入口。
 * Design: Separate result verification from finally-based finalization so success and failure share the same finalization entry.
 */
test('session locking removes private UI, idle polling does not renew access, and passwords stay out of browser storage', async ({
  page,
}) => {
  await app(page, [], true);
  const directory = await mkdtemp(join(tmpdir(), 'sakura-lock-browser-'));
  expect(resolve(directory).startsWith(resolve(tmpdir()) + sep)).toBe(true);
  let now = Date.now(),
    activities = 0;
  const lock = new SessionLock(undefined, join(directory, 'session.json'), () => now);
  await lock.init(false);
  await page.route('**/api/**', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { enabled: false, session: lock.view() } }) / route.fulfill({ json: lock.view() })`），以 Promise 交付。
   * Result: Return the branch-computed value (`route.fulfill({ json: { enabled: false, session: lock.view() } }) / route.fulfill({ json: lock.view() })`) through a Promise.
   * 验证场景 / Scenario: session locking removes private UI, idle polling does not renew access, and passwords stay out of browser storage
   * 协作入口 / Collaborators: `route.request().url`, `route.request`, `route.fulfill`, `lock.view`.
   */
  async (route) => {
    const path = new URL(route.request().url()).pathname;
    try {
      if (path === '/api/access/status') return route.fulfill({ json: { enabled: false,
        session: lock.view() } });
      if (path === '/api/session') return route.fulfill({ json: lock.view() });
      if (path === '/api/session/unlock')
        return route.fulfill({ json: await lock.unlock(route.request().postDataJSON()) });
      lock.requireUnlocked();
      if (path === '/api/session/settings')
        return route.fulfill({
          json:
            route.request().method() === 'GET'
              ? lock.view()
              : await lock.configure(route.request().postDataJSON()),
        });
      if (path === '/api/session/lock') return route.fulfill({ json: lock.lock() });
      if (path === '/api/session/activity') {
        activities++;
        return route.fulfill({ json: lock.activity() });
      }
      return route.fallback();
    } catch (error: any) {
      return route.fulfill({
        status: error.status || 400,
        json: { error: error.message, session: lock.view() },
      });
    }
  });
  const password = 'Browser test passphrase';
  try {
    await page.getByRole('button', { name: '系统设置', exact: true }).click();
    await page.getByRole('button', { name: '管理会话锁定', exact: true }).click();
    const settings = page.getByRole('region', { name: '会话自动锁定设置' });
    await settings.getByLabel('启用空闲自动锁定').check();
    await settings.getByLabel('空闲分钟数').fill('1');
    await settings.getByLabel('设置解锁密码', { exact: true }).fill(password);
    await settings.getByLabel('确认新解锁密码').fill(password);
    await settings.getByRole('button', { name: '保存锁定策略' }).click();
    await expect(settings.getByText('会话锁定策略已保存')).toBeVisible();
    await expect(settings.getByLabel('当前解锁密码')).toHaveValue('');
    await page.mouse.move(20, 20);
    await expect.poll(() => activities).toBeGreaterThan(0);
    const expiry = lock.view().expiresAt;
    await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' })));
    now += 61000;
    await expect(page.getByRole('heading', { name: 'Sakura 已锁定' })).toBeVisible();
    expect(expiry).toBeDefined();
    await expect(page.getByRole('navigation', { name: '主导航' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: '会话自动锁定设置' })).toHaveCount(0);
    await page.getByLabel('解锁密码', { exact: true }).fill('incorrect');
    await page.getByRole('button', { name: '解锁控制面' }).click();
    await expect(page.getByRole('alert')).toContainText('不正确');
    await expect(page.getByLabel('解锁密码', { exact: true })).toHaveValue('');
    await page.getByLabel('解锁密码', { exact: true }).fill(password);
    await page.getByRole('button', { name: '解锁控制面' }).click();
    await expect(page.getByRole('navigation', { name: '主导航' })).toBeVisible();
    await page.getByRole('button', { name: '立即锁定控制面' }).click();
    await expect(page.getByRole('heading', { name: 'Sakura 已锁定' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Sakura 已锁定' })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain(
      password,
    );
    expect(page.url()).not.toContain(password);
  } finally {
    await page.unrouteAll({ behavior: 'wait' });
    await lock.close();
    await rm(directory, { recursive: true, force: true });
  }
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: GraphQL workbench executes real typed queries, reports validation errors and exports its schema
 * 协作入口 / Collaborators: `app`, `page.route`, `page.getByRole('button', { name: '系统设置', exact: true }).click`, `page.getByRole`.
 * 设计思路：将结果验证与 `finally` 收尾分离，正常完成和失败都经过相同收尾入口。
 * Design: Separate result verification from finally-based finalization so success and failure share the same finalization entry.
 */
test('GraphQL workbench executes real typed queries, reports validation errors and exports its schema', async ({
  page,
}) => {
  await app(page, ['metrics'], true);
  const graph = new GraphApi(async () =>
    querySnapshot(
      { records: new Map([[vm.id, vm]]), /**
       * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
       * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
       * 输入 / Inputs: 无 / none。
       * 结果：返回分支计算值（`'running'`）。
       * Result: Return the branch-computed value (`'running'`).
       * 验证场景 / Scenario: GraphQL workbench executes real typed queries, reports validation errors and exports its schema
       */
      state: () => 'running' } as unknown as Machines,
      [],
      ['metrics'],
    ),
  );
  await page.route('**/api/graphql-schema', (route) => route.fulfill({ json: graphqlInfo() }));
  let requests = 0;
  await page.route('**/api/graphql', async (route) => {
    requests++;
    const result = await graph.query(route.request().postDataJSON());
    return route.fulfill({
      status: result.status,
      contentType: 'application/graphql-response+json',
      body: JSON.stringify(result.body),
    });
  });
  try {
    await page.getByRole('button', { name: '系统设置', exact: true }).click();
    await page.getByRole('button', { name: '打开 GraphQL 查询', exact: true }).click();
    const panel = page.getByRole('region', { name: 'GraphQL 查询面板' });
    await panel
      .getByLabel('GraphQL 查询文本')
      .fill('query Read($state:String!){ selected: vms(status:$state){ name status } }');
    await panel.getByLabel('GraphQL 查询变量').fill('{"state":"running"}');
    await panel.getByRole('button', { name: '执行 GraphQL 查询', exact: true }).click();
    await expect(panel.getByLabel('GraphQL 查询结果')).toContainText(vm.name);
    await panel.getByLabel('GraphQL 查询变量').fill('invalid');
    await panel.getByRole('button', { name: '执行 GraphQL 查询', exact: true }).click();
    await expect(panel.getByRole('alert')).toContainText('有效 JSON');
    expect(requests).toBe(1);
    await panel.getByLabel('GraphQL 查询变量').fill('{}');
    await panel.getByLabel('GraphQL 查询文本').fill('{ unknownField }');
    await panel.getByRole('button', { name: '执行 GraphQL 查询', exact: true }).click();
    await expect(panel.getByRole('alert')).toContainText('unknownField');
    await panel.getByLabel('GraphQL 查询文本').fill('query A { apiVersion } query B { host { totalVms } }');
    await panel.getByLabel('GraphQL 操作名称').fill('B');
    await panel.getByRole('button', { name: '执行 GraphQL 查询', exact: true }).click();
    await expect(panel.getByLabel('GraphQL 查询结果')).toContainText('"totalVms": 1');
    const download = page.waitForEvent('download');
    await panel.getByRole('button', { name: '下载 GraphQL Schema' }).click();
    expect(await readFile((await (await download).path())!, 'utf8')).toContain('type VirtualMachine');
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.reload();
    await page.getByRole('button', { name: '系统设置', exact: true }).click();
    await page.getByRole('button', { name: '打开 GraphQL 查询', exact: true }).click();
    await expect(panel.getByLabel('GraphQL 查询文本')).toContainText('query Overview');
  } finally {
    await graph.close();
  }
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: log retention requires a fresh preview, preserves drafts and displays durable cleanup feedback
 * 协作入口 / Collaborators: `app`, `page.route`, `page.getByRole('button', { name: '系统设置', exact: true }).click`, `page.getByRole`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('log retention requires a fresh preview, preserves drafts and displays durable cleanup feedback', async ({
  page,
}) => {
  await app(page);
  const summary = {
    stores: 2,
    completedLogs: 3,
    completedBytes: 1500000,
    protectedLogs: 1,
    protectedBytes: 100,
    removeLogs: 0,
    removeBytes: 0,
    expiredLogs: 0,
    capacityLogs: 0,
    remainingBytes: 1500000,
  };
  let saved: any = { policy: { enabled: false, days: 30, maxMiB: 64 }, summary };
  const requests: any[] = [];
  let stale = true;
  await page.route('**/api/log-retention', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: saved }) / route.fulfill({ json: { ...summary, removeLogs: input.policy.enabled ? 2 : 0, re…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: saved }) / route.fulfill({ json: { ...summary, removeLogs: input.policy.enabled ? 2 : 0, re…`).
   * 验证场景 / Scenario: log retention requires a fresh preview, preserves drafts and displays durable cleanup feedback
   * 状态影响 / State effects: `stale`, `saved`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.fulfill`, `route.request().postDataJSON`.
   */
  (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: saved });
    const input = route.request().postDataJSON();
    requests.push(input);
    if (input.action === 'preview')
      return route.fulfill({
        json: {
          ...summary,
          removeLogs: input.policy.enabled ? 2 : 0,
          removeBytes: 900000,
          remainingBytes: 600000,
          expiredLogs: 1,
          capacityLogs: 1,
          token: 'a'.repeat(64),
        },
      });
    if (stale) {
      stale = false;
      return route.fulfill({ status: 409, json: { error: '任务日志或策略已变化，请重新预览后保存' } });
    }
    saved = {
      policy: input.policy,
      summary: { ...summary, completedLogs: 1, completedBytes: 600000 },
      lastRun: { at: new Date().toISOString(), removedLogs: 2, removedBytes: 900000 },
    };
    return route.fulfill({ json: saved });
  });
  await page.getByRole('button', { name: '系统设置', exact: true }).click();
  await page.getByRole('button', { name: '管理任务日志', exact: true }).click();
  const panel = page.getByRole('region', { name: '任务日志保留设置' });
  await panel.getByLabel('自动清理任务日志').check();
  await panel.getByLabel('日志保留天数').fill('7');
  await panel.getByLabel('任务日志容量（MiB）').fill('1');
  const save = panel.getByRole('button', { name: '保存策略并清理' });
  await expect(save).toBeDisabled();
  await panel.getByRole('button', { name: '预览日志清理' }).click();
  await expect(panel.getByRole('status')).toContainText('将清理 2 份日志');
  await panel.getByLabel('日志保留天数').fill('8');
  await expect(save).toBeDisabled();
  await panel.getByRole('button', { name: '预览日志清理' }).click();
  await save.click();
  await expect(panel.getByRole('alert')).toContainText('重新预览');
  await expect(panel.getByLabel('日志保留天数')).toHaveValue('8');
  await expect(save).toBeDisabled();
  await panel.getByRole('button', { name: '预览日志清理' }).click();
  await save.click();
  await expect(panel.getByRole('status')).toContainText('策略已保存并应用');
  expect(requests.at(-1)).toEqual({
    action: 'save',
    policy: { enabled: true, days: 8, maxMiB: 1 },
    token: 'a'.repeat(64),
  });
  await page.reload();
  await page.getByRole('button', { name: '系统设置', exact: true }).click();
  await page.getByRole('button', { name: '管理任务日志', exact: true }).click();
  await expect(panel.getByLabel('日志保留天数')).toHaveValue('8');
  await panel.getByLabel('自动清理任务日志').uncheck();
  await panel.getByRole('button', { name: '预览日志清理' }).click();
  await panel.getByRole('button', { name: '保存停用策略' }).click();
  await expect(panel.getByRole('status')).toContainText('自动清理已停用');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: API explorer filters declared operations, sends safe reads and downloads a usable specification and SDK
 * 协作入口 / Collaborators: `app`, `apiDocument`, `page.route`, `page.getByRole('button', { name: '系统设置', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('API explorer filters declared operations, sends safe reads and downloads a usable specification and SDK', async ({
  page,
}) => {
  let notifyPluginChange: (() => void) | undefined;
  await page.routeWebSocket(/\/ws\/events\?/, socket => {
    notifyPluginChange = () => socket.send(JSON.stringify({ type: 'change', data: null }));
  });
  await app(page, ['metrics'], true);
  const specification = apiDocument(['metrics'], 7337);
  let exports = 0;
  let enabled = ['metrics'];
  const browserRequests: URLSearchParams[] = [];
  const partReads = (part: string) => browserRequests.filter(query => query.get('part') === part).length;
  await page.route('**/api/openapi', (route) => { exports++; return route.fulfill({ json: specification }); });
  await page.route('**/api/operation-browser?*', route => {
    const query = new URL(route.request().url()).searchParams;
    browserRequests.push(query);
    return route.fulfill({ json: apiBrowserPage(enabled, query) });
  });
  await page.route('**/api/sdk', (route) =>
    route.fulfill({
      json: { filename: 'sakura-client.mjs', mime: 'text/javascript', content: generateSdk(specification) },
    }),
  );
  let reads = 0;
  await page.route('**/api/monitor', (route) => {
    reads++;
    return route.fulfill({ json: { host: 'API_READ_OK' } });
  });
  await page.getByRole('button', { name: '系统设置', exact: true }).click();
  await page.getByRole('button', { name: '打开 API 浏览器', exact: true }).click();
  const explorer = page.getByRole('region', { name: 'API 浏览器', exact: true });
  await expect(explorer.getByLabel('API 操作')).toHaveValue('core.monitor');
  expect(exports).toBe(0);
  await expect(explorer.getByLabel('API 操作').locator('option')).toHaveCount(51);
  await expect(explorer.getByRole('button', { name: '执行只读查询' })).toBeEnabled();
  const schema = explorer.getByLabel('API 参数及响应 Schema');
  await expect(schema).toHaveCount(0);
  await explorer.getByText('参数及响应 Schema', { exact: true }).click();
  await expect(schema).toContainText('core.monitor');
  await explorer.getByText('参数及响应 Schema', { exact: true }).click();
  expect(partReads('prefixes')).toBe(0);
  await explorer.getByText('插件路由前缀（不等于具体端点）').click();
  const metricPrefix = explorer.getByRole('listitem').filter({ hasText: /^metrics · / }).first();
  await expect(metricPrefix).toContainText('已启用');
  const selectedReads = partReads('selected'), prefixReads = partReads('prefixes');
  await explorer.getByRole('button', { name: '下一页' }).click();
  await expect(explorer.getByRole('button', { name: '上一页' })).toBeEnabled();
  await explorer.getByRole('button', { name: '执行只读查询' }).click();
  await expect(explorer.getByLabel('API 查询结果')).toContainText('API_READ_OK');
  expect(reads).toBe(1);
  await explorer.getByLabel('搜索 API 接口').fill('no-matching-operation');
  await expect(explorer.getByText('没有匹配的接口，请调整关键词或清空搜索。')).toBeVisible();
  await expect(explorer.getByLabel('API 查询结果')).toContainText('API_READ_OK');
  await explorer.getByRole('button', { name: '清空接口搜索' }).click();
  await expect(explorer.getByLabel('API 操作')).toHaveValue('core.monitor');
  expect(partReads('selected')).toBe(selectedReads);
  expect(partReads('prefixes')).toBe(prefixReads);
  expect(browserRequests.filter(query => !query.has('part')).every(query => !query.has('selected') && !query.has('prefixes'))).toBe(true);
  await explorer.getByLabel('搜索 API 接口').fill('vms.start');
  await explorer.getByLabel('API 操作').selectOption('core.vms.start');
  await explorer.getByLabel('API vmId').fill(vm.id);
  await expect(explorer.getByRole('button', { name: '执行只读查询' })).toBeDisabled();
  await explorer.getByLabel('搜索 API 接口').fill('metrics.sample');
  await explorer.getByLabel('API 操作').selectOption('metrics.sample');
  await explorer.getByLabel('API vmId').fill('../escape');
  await explorer.getByRole('button', { name: '执行只读查询' }).click();
  await expect(explorer.getByRole('alert')).toContainText('路径参数 vmId 无效');
  enabled = [];
  await expect.poll(() => typeof notifyPluginChange).toBe('function');
  notifyPluginChange!();
  await expect(metricPrefix).toContainText('未启用');
  await expect(explorer.getByLabel('API 操作').locator('option:checked')).toContainText('插件未启用');
  await expect(explorer.getByRole('button', { name: '执行只读查询' })).toBeDisabled();
  enabled = ['metrics'];
  await explorer.getByRole('button', { name: '刷新接口列表' }).click();
  await expect(metricPrefix).toContainText('已启用');
  await expect(explorer.getByRole('button', { name: '执行只读查询' })).toBeEnabled();
  const openapi = page.waitForEvent('download');
  await explorer.getByRole('button', { name: '下载 OpenAPI', exact: true }).click();
  const specFile = await openapi;
  expect(JSON.parse(await readFile((await specFile.path())!, 'utf8')).openapi).toBe('3.1.1');
  const client = page.waitForEvent('download');
  await explorer.getByRole('button', { name: '下载 JavaScript SDK' }).click();
  const sdkFile = await client;
  expect(sdkFile.suggestedFilename()).toBe('sakura-client.mjs');
  expect(await readFile((await sdkFile.path())!, 'utf8')).toContain('export class SakuraClient');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, context, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: offline monitor reopens without a network, excludes credentials and clears only its own cache
 * 状态影响 / State effects: `sample.vms[0].status`, `sample.capturedAt`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
 * 协作入口 / Collaborators: `app`, `new Date().toISOString`, `page.route`, `page.goto`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('offline monitor reopens without a network, excludes credentials and clears only its own cache', async ({
  page,
  context,
}) => {
  await app(page);
  const sample = {
    version: 1,
    capturedAt: new Date().toISOString(),
    host: 'monitor-test-host',
    totalVms: 1,
    totalJobs: 1,
    vms: [
      {
        id: 'test-vm',
        name: 'offline-linux',
        status: 'running',
        cpus: 2,
        memoryMiB: 512,
        privateKey: 'MUST_NOT_CACHE_VM_KEY',
      },
    ],
    jobs: [
      {
        id: 'job',
        vmId: 'test-vm',
        scope: 'backups',
        action: 'create',
        status: 'done',
        startedAt: new Date().toISOString(),
        log: 'MUST_NOT_CACHE_JOB_LOG',
      },
    ],
  };
  await page.route('**/api/monitor', (route) => route.fulfill({ json: sample }));
  await page.goto('/monitor/index.html');
  await expect(page.locator('#vms')).toContainText('offline-linux');
  await expect(page.locator('#jobs')).toContainText('backups / create');
  expect(await page.evaluate(() => caches.keys())).toEqual([]);
  await page.getByRole('button', { name: '启用离线缓存' }).click();
  await expect(page.locator('#cache-state')).toContainText('离线缓存已启用');
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const response = await (
          await caches.open('sakura-monitor-snapshots-v1')
        ).match(new URL('./snapshot.json', location.href).href);
        return response?.text();
      }),
    )
    .toContain('offline-linux');
  const contents = await page.evaluate(async () => {
    const values = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        if (new URL(request.url).pathname.startsWith('/api/')) throw new Error('API response was cached');
        const response = await cache.match(request);
        if (response) values.push(await response.text());
      }
    }
    return values.join('\n') + JSON.stringify(localStorage);
  });
  expect(contents).not.toContain('test-token');
  expect(contents).not.toContain('MUST_NOT_CACHE_VM_KEY');
  expect(contents).not.toContain('MUST_NOT_CACHE_JOB_LOG');
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.unroute('**/api/monitor');
  await page.unroute('**/api/**');
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#connection')).toContainText('缓存快照');
  await expect(page.locator('#vms')).toContainText('offline-linux');
  await expect(page.locator('#sample-time')).toContainText('采样于');
  sample.vms[0].status = 'stopped';
  sample.capturedAt = new Date().toISOString();
  await page.route('**/api/bootstrap', (route) => route.fulfill({ json: { token: 'fresh-private-token' } }));
  await page.route('**/api/monitor', (route) => route.fulfill({ json: sample }));
  await context.setOffline(false);
  await page.getByRole('button', { name: '立即刷新' }).click();
  await expect(page.locator('#vms')).toContainText('已停止');
  await page.evaluate(() => caches.open('unrelated-cache'));
  await page.getByRole('button', { name: '清除离线数据' }).click();
  await expect(page.locator('#cache-state')).toHaveText('离线缓存未启用');
  await expect.poll(() => page.evaluate(() => caches.keys())).toEqual(['unrelated-cache']);
  await expect
    .poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length))
    .toBe(0);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: monitor cache failure rolls back consent and registration instead of claiming offline readiness
 * 协作入口 / Collaborators: `app`, `page.route`, `page.goto`, `expect(page.locator('#connection')).toContainText`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('monitor cache failure rolls back consent and registration instead of claiming offline readiness', async ({
  page,
}) => {
  await app(page);
  await page.route('**/api/monitor', (route) =>
    route.fulfill({
      json: {
        version: 1,
        capturedAt: new Date().toISOString(),
        host: 'test',
        totalVms: 0,
        totalJobs: 0,
        vms: [],
        jobs: [],
      },
    }),
  );
  await page.goto('/monitor/index.html');
  await expect(page.locator('#connection')).toContainText('已连接');
  await page.evaluate(() => {
    Cache.prototype.put = /**
     * 中文功能：提供可控的失败路径，使调用者的拒绝、保留或恢复行为能够被断言。
     * English: Provide a controlled failure path so caller rejection, retention or recovery can be asserted.
     * 输入 / Inputs: 无 / none。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 验证场景 / Scenario: monitor cache failure rolls back consent and registration instead of claiming offline readiness
     * 失败 / Failure: `new DOMException('storage denied', 'QuotaExceededError')`；异常由调用者或用例断言接收 / The caller or test assertions observe the exception.
     */
    async () => {
      throw new DOMException('storage denied', 'QuotaExceededError');
    };
  });
  await page.getByRole('button', { name: '启用离线缓存' }).click();
  await expect(page.getByRole('alert')).toContainText('storage denied');
  await expect(page.locator('#cache-state')).toHaveText('离线缓存未启用');
  expect(await page.evaluate(() => caches.keys())).toEqual([]);
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: accessibility mode audits actual DOM, locates failures and exports no HTML or input values
 * 协作入口 / Collaborators: `app`, `page.evaluate`, `page.getByRole('button', { name: '无障碍检查模式', exact: true }).click`, `page.getByRole`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('accessibility mode audits actual DOM, locates failures and exports no HTML or input values', async ({
  page,
}) => {
  await app(page);
  await page.evaluate(() => {
    const fixture = document.createElement('section');
    fixture.id = 'audit-fixture';
    fixture.setAttribute('aria-label', 'Audit fixture');
    fixture.style.cssText =
      'position:fixed;top:90px;left:10px;width:140px;background:white;padding:12px;z-index:60';
    fixture.innerHTML =
      '<button id="audit-broken-button" style="width:80px;height:32px"></button><p style="color:#eeeeee;background:white;font-size:16px">Contrast sample</p><img style="width:20px;height:20px" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E"><input type="password" value="do-not-export-this-value">';
    document.body.append(fixture);
  });
  await page.getByRole('button', { name: '无障碍检查模式', exact: true }).click();
  const panel = page.getByRole('region', { name: '无障碍检查面板', exact: true });
  await panel.getByRole('button', { name: '检查当前页面', exact: true }).click();
  await expect(panel.getByRole('status')).toContainText('检查完成');
  await expect(panel.locator('[data-audit-rule="color-contrast"]').first()).toBeVisible();
  await expect(panel.locator('[data-audit-rule="image-alt"]').first()).toBeVisible();
  const rule = panel.locator('[data-audit-rule="button-name"]').first();
  await rule.locator('summary').click();
  await rule
    .getByRole('button', { name: /定位.*button/ })
    .first()
    .click();
  await expect(page.locator('#audit-broken-button')).toHaveAttribute('data-sakura-audit-target', 'true');
  await panel.getByLabel('突出显示键盘焦点').check();
  await page.locator('#audit-broken-button').focus();
  await page.keyboard.press('Tab');
  await expect(panel.locator('summary').filter({ hasText: '焦点轨迹' })).not.toHaveText(
    '焦点轨迹（最近 0 次）',
  );
  const saved = page.waitForEvent('download');
  await panel.getByRole('button', { name: '导出无障碍报告' }).click();
  const file = await saved;
  const report = await readFile((await file.path())!, 'utf8');
  expect(report).toContain('button-name');
  expect(report).not.toContain('do-not-export-this-value');
  expect(report).not.toContain('"html"');
  expect(report).not.toContain('"target"');
  await page.evaluate(() => document.getElementById('audit-fixture')?.remove());
  await panel.getByRole('button', { name: '检查当前页面', exact: true }).click();
  await expect(panel.getByRole('status')).toContainText('检查完成');
  await expect(panel.locator('[data-audit-rule="button-name"]')).toHaveCount(0);
  await page.getByRole('button', { name: '系统设置', exact: true }).click();
  await expect(panel.getByRole('button', { name: '导出无障碍报告' })).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await panel.getByRole('button', { name: '关闭检查模式' }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.locator('html')).not.toHaveAttribute('data-sakura-audit-focus');
  await expect(page.getByRole('button', { name: '无障碍检查模式', exact: true })).toBeFocused();
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: custom shortcuts reject conflicts, persist project overrides and leave text and terminal input alone
 * 协作入口 / Collaborators: `app`, `page.getByRole('button', { name: '系统设置', exact: true }).click`, `page.getByRole`, `editor.getByLabel('切换主题快捷键', { exact: true }).fill`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('custom shortcuts reject conflicts, persist project overrides and leave text and terminal input alone', async ({
  page,
}) => {
  await app(page, ['projects', 'command-palette'], true);
  await page.getByRole('button', { name: '系统设置', exact: true }).click();
  const editor = page.getByRole('region', { name: '快捷键编辑器' });
  await editor.getByLabel('切换主题快捷键', { exact: true }).fill('Mod+K');
  await editor.getByRole('button', { name: '保存快捷键', exact: true }).click();
  await expect(editor.getByRole('alert')).toContainText('快捷键冲突');
  await editor.getByLabel('命令面板快捷键', { exact: true }).fill('Mod+Shift+K');
  await editor.getByLabel('切换主题快捷键', { exact: true }).fill('Mod+Shift+M');
  await editor.getByRole('button', { name: '保存快捷键', exact: true }).click();
  await expect(editor.getByRole('status').filter({ hasText: '快捷键已保存' })).toHaveText('快捷键已保存');
  await page.keyboard.press('Control+Shift+M');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'night');
  await editor.getByLabel('快捷键配置范围').selectOption('project');
  await editor.getByLabel('覆盖切换主题快捷键', { exact: true }).check();
  await editor.getByLabel('切换主题快捷键', { exact: true }).fill('Mod+Shift+Y');
  await editor.getByRole('button', { name: '保存快捷键', exact: true }).click();
  await page.keyboard.press('Control+Shift+M');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'night');
  await page.keyboard.press('Control+Shift+Y');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'day');
  await editor.getByLabel('切换主题快捷键', { exact: true }).focus();
  await page.keyboard.press('Control+Shift+Y');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'day');
  await page.evaluate(() => {
    const terminal = document.createElement('div');
    terminal.className = 'xterm';
    terminal.tabIndex = 0;
    document.body.append(terminal);
    terminal.focus();
  });
  await page.keyboard.press('Control+Shift+Y');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'day');
  await page.reload();
  await editor.getByLabel('快捷键配置范围').selectOption('project');
  await expect(editor.getByLabel('切换主题快捷键', { exact: true })).toHaveValue('Mod+Shift+Y');
  await editor.getByRole('heading', { name: '快捷键编辑器', exact: true }).click();
  await page.keyboard.press('Control+Shift+K');
  await expect(page.locator('dialog.command-palette')).toBeVisible();
  await page.keyboard.press('Escape');
  await editor.getByRole('button', { name: '恢复全局快捷键', exact: true }).click();
  await page.keyboard.press('Control+Shift+M');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'night');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: power policy saves while the guest is stopped and displays the actual scheduling decision
 * 协作入口 / Collaborators: `app`, `page.route`, `page.getByRole('button', { name: '能力中心', exact: true }).click`, `page.getByRole`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('power policy saves while the guest is stopped and displays the actual scheduling decision', async ({
  page,
}) => {
  await app(page, ['projects', 'extensions'], true);
  let submitted: any,
    jobs: any[] = [];
  await page.route('**/api/vms/*/extended-features*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: jobs[0] }) / route.fulfill({ json: { projectId: 'default', settings: {}, jobs, executions: []…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: jobs[0] }) / route.fulfill({ json: { projectId: 'default', settings: {}, jobs, executions: []…`).
   * 验证场景 / Scenario: power policy saves while the guest is stopped and displays the actual scheduling decision
   * 状态影响 / State effects: `submitted`, `jobs`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.request().postDataJSON`, `new Date().toISOString`.
   */
  (route) => {
    if (route.request().method() === 'POST') {
      submitted = route.request().postDataJSON();
      jobs = [
        {
          id: 'power-policy',
          action: 'extended:power-aware-schedule',
          status: 'done',
          log: '',
          startedAt: new Date().toISOString(),
          result: { bytes: 100, sha256: 'a'.repeat(64) },
        },
      ];
      return route.fulfill({ json: jobs[0] });
    }
    return route.fulfill({
      json: {
        projectId: 'default',
        settings: {},
        jobs,
        executions: [],
        features: [],
        operations: [],
        capabilities: capabilityViews('extended'),
      },
    });
  });
  await page.route('**/api/jobs/power-policy/result*', (route) =>
    route.fulfill({
      json: {
        jobId: 'power-policy',
        result: {
          sample: { batteryPercent: 25 },
          decision: { allowStart: false, stop: false, reason: '电池电量低于自动开机阈值' },
        },
      },
    }),
  );
  await page.getByRole('button', { name: '能力中心', exact: true }).click();
  await page.getByLabel('extended 功能操作').selectOption('power-aware-schedule');
  const options = {
    mode: 'save',
    policy: { enabled: true, allowBatteryStarts: true, minimumBatteryPercent: 30, stopBelowPercent: 0 },
  };
  await page.getByLabel('extended 功能参数').fill(JSON.stringify(options));
  await page.getByRole('button', { name: '提交宿主电源感知调度' }).click();
  await expect.poll(() => submitted).toEqual({ action: 'run', featureId: 'power-aware-schedule', options });
  await expect(page.getByText('电源调度：电池电量低于自动开机阈值', { exact: true })).toBeVisible();
  await expect(page.getByText('电池电量：25%', { exact: true })).toBeVisible();
});

for (const feature of [
  { id: 'ssh-agent-forward', name: 'SSH Agent 转发', command: 'ssh-add -L', note: /命令使用当前项目账号、独立 home 和项目网络/ },
  { id: 'gpg-agent-forward', name: 'GPG Agent 转发', command: 'gpg --no-autostart --version', note: /命令以当前项目账号访问宿主受限制的 extra socket/ },
]) /**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 协作入口 / Collaborators: `page.on`, `app`, `page.route`, `page.reload`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test(feature.name + ' needs an explicit submission and preserves cleanup errors after reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await app(page, ['projects', 'extensions'], true);
  await page.route('**/api/vms', route => route.fulfill({ json: [{ ...vm, status: 'running', poweredOn: true }] }));
  const submitted: unknown[] = [];
  let jobs: any[] = [];
  await page.route('**/api/vms/*/extended-features*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: jobs[0] }) / route.fulfill({ json: { projectId: 'default', settings: {}, jobs, executions: []…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: jobs[0] }) / route.fulfill({ json: { projectId: 'default', settings: {}, jobs, executions: []…`).
   * 状态影响 / State effects: `jobs`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `expect(new URL(route.request().url()).searchParams.get('project')).toBe`, `expect`, `new URL(route.request().url()).searchParams.get`, `route.request().url`.
   */
  route => {
    expect(new URL(route.request().url()).searchParams.get('project')).toBe('default');
    if (route.request().method() === 'POST') {
      submitted.push(route.request().postDataJSON());
      jobs = [{ id: feature.id + '-cleanup', action: 'extended:' + feature.id,
        status: 'error', log: '', startedAt: '2026-10-01T13:00:00.000Z',
        finishedAt: '2026-10-01T13:00:01.000Z', error: 'Agent 清理未确认，原票据继续保留',
        errorCode: 'PROJECT_IDENTITY_CLEANUP_FAILED' }];
      return route.fulfill({ json: jobs[0] });
    }
    return route.fulfill({ json: { projectId: 'default', settings: {}, jobs,
      executions: [], features: [], operations: [], capabilities: capabilityViews('extended') } });
  });
  await page.reload();
  await page.getByRole('button', { name: '能力中心', exact: true }).click();
  await page.getByLabel('extended 功能操作').selectOption(feature.id);
  await expect(page.getByText(feature.note)).toBeVisible();
  expect(submitted).toEqual([]);
  const options = { command: feature.command, confirmed: true, timeoutSeconds: 25 };
  await page.getByLabel('extended 功能参数').fill(JSON.stringify(options));
  await page.getByRole('button', { name: '提交' + feature.name, exact: true }).click();
  await expect.poll(() => submitted).toEqual([{ action: 'run', featureId: feature.id, options }]);
  await expect(page.getByText('Agent 清理未确认，原票据继续保留', { exact: true })).toBeVisible();
  await expect(page.getByText('PROJECT_IDENTITY_CLEANUP_FAILED', { exact: true })).toBeVisible();
  await page.reload();
  await page.getByLabel('extended 功能操作').selectOption(feature.id);
  await expect(page.getByText('PROJECT_IDENTITY_CLEANUP_FAILED', { exact: true })).toBeVisible();
  expect(submitted).toHaveLength(1);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: schema forms submit typed parameters and download a persisted report independently of logs
 * 协作入口 / Collaborators: `app`, `page.route`, `page.getByRole('button', { name: '能力中心', exact: true }).click`, `page.getByRole`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('schema forms submit typed parameters and download a persisted report independently of logs', async ({
  page,
}) => {
  await app(page, ['projects', 'platform'], true);
  let submitted: any,
    jobs: any[] = [];
  await page.route('**/api/vms/*/next-features*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: jobs[0] }) / route.fulfill({ json: { projectId: 'default', settings: {}, records: {}, executi…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: jobs[0] }) / route.fulfill({ json: { projectId: 'default', settings: {}, records: {}, executi…`).
   * 验证场景 / Scenario: schema forms submit typed parameters and download a persisted report independently of logs
   * 状态影响 / State effects: `submitted`, `jobs`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.request().postDataJSON`, `new Date().toISOString`.
   */
  (route) => {
    if (route.request().method() === 'POST') {
      submitted = route.request().postDataJSON();
      jobs = [
        {
          id: 'large-report',
          action: 'next:slo-dashboard',
          status: 'done',
          log: 'truncated log',
          startedAt: new Date().toISOString(),
          result: { bytes: 100, sha256: 'a'.repeat(64) },
        },
      ];
      return route.fulfill({ json: jobs[0] });
    }
    return route.fulfill({
      json: {
        projectId: 'default',
        settings: {},
        records: {},
        executions: [],
        jobs,
        capabilities: capabilityViews('next'),
        features: [],
      },
    });
  });
  await page.route('**/api/jobs/large-report/result*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { jobId: 'large-report', result: { basis: 'completed-tasks…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { jobId: 'large-report', result: { basis: 'completed-tasks…`).
   * 验证场景 / Scenario: schema forms submit typed parameters and download a persisted report independently of logs
   * 协作入口 / Collaborators: `route.fulfill`.
   */
  (route) =>
    route.fulfill({
      json: {
        jobId: 'large-report',
        result: {
          basis: 'completed-tasks',
          actualPercent: 90,
          samples: 10,
          failed: 1,
          remainingFailures: 0,
          download: { filename: 'report.json', mime: 'application/json', content: '{"complete":true}' },
        },
      },
    }),
  );
  await page.getByRole('button', { name: '能力中心', exact: true }).click();
  await page.getByLabel('next 功能操作').selectOption('slo-dashboard');
  await page.getByText('填写参数表单', { exact: true }).click();
  await page.getByLabel('targetPercent *', { exact: true }).fill('90');
  await page.getByLabel('hours *', { exact: true }).fill('48');
  await page.getByRole('button', { name: '提交任务 SLO 仪表盘' }).click();
  await expect
    .poll(() => submitted)
    .toEqual({ action: 'run', featureId: 'slo-dashboard', options: { targetPercent: 90, hours: 48 } });
  await expect(page.getByText('成功率：90.00%')).toBeVisible();
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: '下载 report.json' }).click();
  expect((await downloaded).suggestedFilename()).toBe('report.json');
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: host disk health remains usable while the guest is stopped and keeps unknown counters distinct from zero
 * 协作入口 / Collaborators: `app`, `page.route`, `page.getByRole('button', { name: '能力中心', exact: true }).click`, `page.getByRole`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('host disk health remains usable while the guest is stopped and keeps unknown counters distinct from zero', async ({
  page,
}) => {
  await app(page, ['projects', 'platform'], true);
  let jobs: any[] = [];
  await page.route('**/api/vms/*/next-features*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: jobs[0] }) / route.fulfill({ json: { projectId: 'default', settings: {}, records: {}, executi…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: jobs[0] }) / route.fulfill({ json: { projectId: 'default', settings: {}, records: {}, executi…`).
   * 验证场景 / Scenario: host disk health remains usable while the guest is stopped and keeps unknown counters distinct from zero
   * 状态影响 / State effects: `jobs`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `expect(route.request().postDataJSON().featureId).toBe`, `expect`.
   */
  (route) => {
    if (route.request().method() === 'POST') {
      expect(route.request().postDataJSON().featureId).toBe('host-disk-health');
      jobs = [
        {
          id: 'disk-health',
          action: 'next:host-disk-health',
          status: 'done',
          log: '',
          startedAt: new Date().toISOString(),
          result: { bytes: 100, sha256: 'a'.repeat(64) },
        },
      ];
      return route.fulfill({ json: jobs[0] });
    }
    return route.fulfill({
      json: {
        projectId: 'default',
        settings: {},
        records: {},
        executions: [],
        jobs,
        capabilities: capabilityViews('next'),
        features: [],
      },
    });
  });
  await page.route('**/api/jobs/disk-health/result*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { jobId: 'disk-health', result: { provider: 'Windows Stora…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { jobId: 'disk-health', result: { provider: 'Windows Stora…`).
   * 验证场景 / Scenario: host disk health remains usable while the guest is stopped and keeps unknown counters distinct from zero
   * 协作入口 / Collaborators: `route.fulfill`.
   */
  (route) =>
    route.fulfill({
      json: {
        jobId: 'disk-health',
        result: {
          provider: 'Windows Storage',
          status: 'unknown',
          directory: 'D:\\Sakura\\.data',
          volume: { health: 'Healthy' },
          capacity: { availableBytes: 50 * 1024 ** 3, freePercent: 50 },
          findings: [{ severity: 'unknown', disk: 1, message: '可靠性计数器不可用：设备未提供' }],
          disks: [
            {
              number: 1,
              name: 'disk one',
              bus: 'NVMe',
              health: 'Healthy',
              operational: ['Online'],
              counters: null,
            },
            {
              number: 2,
              name: 'disk two',
              bus: 'SATA',
              health: 'Healthy',
              operational: ['Online'],
              counters: {
                temperatureC: 35,
                wearPercent: 0,
                powerOnHours: 1,
                readErrorsUncorrected: 0,
                writeErrorsUncorrected: 0,
              },
            },
          ],
          download: {
            filename: 'sakura-disk-health.json',
            mime: 'application/json',
            content: '{"status":"unknown"}',
          },
        },
      },
    }),
  );
  await page.getByRole('button', { name: '能力中心', exact: true }).click();
  await page.getByLabel('next 功能操作').selectOption('host-disk-health');
  await page.getByRole('button', { name: '提交主机数据磁盘健康报告' }).click();
  await expect(page.getByRole('heading', { name: '健康数据不完整' })).toBeVisible();
  await expect(page.getByText('不可纠正读错误：未知', { exact: true })).toBeVisible();
  await expect(page.getByText('不可纠正读错误：0', { exact: true })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '下载 sakura-disk-health.json' }).click();
  expect((await download).suggestedFilename()).toBe('sakura-disk-health.json');
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: file editor previews and applies LSP rename, then displays language diagnostics
 * 协作入口 / Collaborators: `page.addInitScript`, `app`, `page.route`, `page.reload`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('file editor previews and applies LSP rename, then displays language diagnostics', async ({ page }) => {
  const source = 'export const flower = 1;\n', renamed = 'export const petal = 1;\n';
  await page.addInitScript(({ id, source }) => localStorage.setItem(`sakura-drafts:${id}`, JSON.stringify([{
    id: 'lsp-draft', path: '/workspace/a.ts', content: source, baseContent: source,
    version: 'a'.repeat(64),
  }])), { id: vm.id, source });
  await app(page, ['projects', 'files', 'code-checks'], true);
  await page.route('**/api/vms', (route) => route.fulfill({ json: [{ ...vm, status: 'running', poweredOn: true }] }));
  await page.route('**/api/vms/*/history*', (route) => route.fulfill({ json: { items: [] } }));
  await page.route('**/api/vms/*/files?*', (route) => route.fulfill({ json: [] }));
  const actions: string[] = [];
  await page.route('**/api/vms/*/language-service*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { installed: true, language: 'typescript' } }) / route.fulfill({ json: input.action === 'rename' ? { token: 'bb74d525-2fea-4daa-9…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { installed: true, language: 'typescript' } }) / route.fulfill({ json: input.action === 'rename' ? { token: 'bb74d525-2fea-4daa-9…`).
   * 验证场景 / Scenario: file editor previews and applies LSP rename, then displays language diagnostics
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.fulfill`, `route.request().postDataJSON`.
   */
  (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({ json: { installed: true, language: 'typescript' } });
    const input = route.request().postDataJSON();
    actions.push(input.action);
    return route.fulfill({ json: input.action === 'rename'
      ? { token: 'bb74d525-2fea-4daa-96ec-8ea6db2179db', files: [{ path: '/workspace/a.ts', before: source, after: renamed }] }
      : input.action === 'apply'
        ? { files: [{ path: '/workspace/a.ts', content: renamed, version: 'b'.repeat(64) }] }
        : input.action === 'completion'
          ? { path: '/workspace/a.ts', items: [{ label: 'leaf', detail: 'symbol', insertText: 'leaf',
            range: { start: { line: 0, character: 13 }, end: { line: 0, character: 18 } } }] }
          : input.action === 'definition'
            ? { path: '/workspace/a.ts', locations: [{ path: '/workspace/a.ts', line: 1, column: 1 }] }
        : { path: '/workspace/a.ts', received: true, diagnostics: [{ severity: 'warning', message: '示例警告', line: 1, column: 5 }] } });
  });
  await page.reload();
  await page.getByRole('tab', { name: '文件', exact: true }).click();
  await expect(page.getByRole('heading', { name: '语言服务' })).toBeVisible();
  await expect(page.getByText('已安装', { exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: '重命名为' }).fill('petal');
  await page.getByRole('button', { name: '预览重命名' }).click();
  await expect(page.getByText('重命名预览 · 1 个文件')).toBeVisible();
  await page.getByRole('button', { name: '应用重命名' }).click();
  await expect(page.getByText('项目符号已重命名')).toBeVisible();
  await page.getByRole('button', { name: '语言诊断' }).click();
  await expect(page.getByText('示例警告')).toBeVisible();
  await page.getByRole('button', { name: '跳转到定义' }).click();
  await page.getByRole('button', { name: '补全', exact: true }).click();
  await page.getByRole('button', { name: 'leaf — symbol' }).click();
  await expect.poll(() => page.evaluate((id) => JSON.parse(localStorage.getItem(`sakura-drafts:${id}`) || '[]')[0]?.content,
    vm.id)).toBe('export const leaf = 1;\n');
  expect(actions).toEqual(['rename', 'apply', 'diagnostics', 'definition', 'completion']);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: Python debug panel starts with breakpoints and shows stepwise stack and variable changes
 * 协作入口 / Collaborators: `page.addInitScript`, `app`, `page.route`, `page.reload`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('Python debug panel starts with breakpoints and shows stepwise stack and variable changes', async ({ page }) => {
  const source = 'value = 1\nvalue += 1\nprint(value)\n';
  await page.addInitScript(({ id, source }) => localStorage.setItem(`sakura-drafts:${id}`, JSON.stringify([{
    id: 'debug-draft', path: '/workspace/hello.py', content: source, baseContent: source,
    version: 'c'.repeat(64),
  }])), { id: vm.id, source });
  await app(page, ['projects', 'files', 'code-checks'], true);
  await page.route('**/api/vms', (route) => route.fulfill({ json: [{ ...vm, status: 'running', poweredOn: true }] }));
  await page.route('**/api/vms/*/history*', (route) => route.fulfill({ json: { items: [] } }));
  await page.route('**/api/vms/*/files?*', (route) => route.fulfill({ json: [] }));
  const token = '72f4e34d-c936-4915-88fc-309e53bc40e4';
  let state: any = { installed: true, active: false };
  const submitted: any[] = [];
  await page.route('**/api/vms/*/debugger*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: state })`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: state })`).
   * 验证场景 / Scenario: Python debug panel starts with breakpoints and shows stepwise stack and variable changes
   * 状态影响 / State effects: `state`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.fulfill`, `route.request().postDataJSON`.
   */
  (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: state });
    const input = route.request().postDataJSON();
    submitted.push(input);
    if (input.action === 'start') state = {
      installed: true, active: true, token, state: 'stopped', path: '/workspace/hello.py',
      directory: '/workspace', reason: 'breakpoint', selectedFrame: 1,
      breakpoints: [{ line: 2, verified: true }],
      frames: [{ id: 1, name: '<module>', path: '/workspace/hello.py', line: 2, column: 1 }],
      variables: [{ name: 'value', value: '1', type: 'int', variablesReference: 0 }], output: '',
    };
    else if (input.action === 'next') state = {
      ...state, reason: 'step', selectedFrame: 2,
      frames: [{ id: 2, name: '<module>', path: '/workspace/hello.py', line: 3, column: 1 }],
      variables: [{ name: 'value', value: '2', type: 'int', variablesReference: 0 }],
    };
    else if (input.action === 'continue') state = { ...state, active: false, state: 'terminated', output: '2\n' };
    return route.fulfill({ json: state });
  });
  await page.reload();
  await page.getByRole('tab', { name: '文件', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Python 调试器' })).toBeVisible();
  await page.getByRole('textbox', { name: '断点行号', exact: true }).fill('2');
  await page.getByRole('button', { name: '开始调试' }).click();
  await expect(page.getByText('value: 1 (int)')).toBeVisible();
  await expect(page.getByText('<module> · /workspace/hello.py:2')).toBeVisible();
  await page.getByRole('button', { name: '单步越过' }).click();
  await expect(page.getByText('value: 2 (int)')).toBeVisible();
  await page.getByRole('button', { name: '继续', exact: true }).click();
  await expect(page.getByText('2', { exact: true }).last()).toBeVisible();
  expect(submitted.map((item) => item.action)).toEqual(['start', 'next', 'continue']);
  expect(submitted[0].breakpoints).toEqual([2]);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: regional preferences translate UI labels and format values without changing a named VM
 * 协作入口 / Collaborators: `page.clock.install`, `page.addInitScript`, `app`, `page.route`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('regional preferences translate UI labels and format values without changing a named VM', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-01-01T00:30:00.000Z') });
  await page.addInitScript(() => {
    if (!localStorage.getItem('sakura-locale')) localStorage.setItem('sakura-locale', JSON.stringify({
      language: 'zh-TW', timeZone: 'UTC', numberLocale: 'de-DE',
    }));
  });
  await app(page, [], true);
  await page.route('**/api/vms', (route) => route.fulfill({ json: [{ ...vm, name: '文件' }] }));
  await page.reload();
  await expect(page.getByText('你的工作空間')).toBeVisible();
  await expect(page.getByRole('heading', { name: '文件', level: 2 })).toBeVisible();
  await page.getByRole('button', { name: '系統設定' }).click();
  await expect(page.getByRole('heading', { name: '語言與區域' })).toBeVisible();
  await expect(page.getByText('1.234.567,89').first()).toBeVisible();
  await page.getByRole('combobox', { name: '時間區域' }).fill('America/Los_Angeles');
  await expect(page.getByRole('region', { name: '語言與區域設定' }).locator('.locale-preview'))
    .toContainText('2025/12/31');
  await page.getByRole('combobox', { name: '介面語言' }).selectOption('zh-CN');
  await page.getByRole('button', { name: '儲存語言與區域' }).click();
  await expect(page.getByText('你的工作空间')).toBeVisible();
  await page.getByRole('button', { name: '工作空间' }).click();
  await expect(page.getByRole('heading', { name: '文件', level: 2 })).toBeVisible();
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: fleet policy editor saves a reviewable batch and publishes to the selected host
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('button', { name: '系统设置' }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('fleet policy editor saves a reviewable batch and publishes to the selected host', async ({ page }) => {
  await app(page, [], true);
  const peerId = '32a41182-487f-41c7-9619-ab0e1637a8ba';
  const batchId = '5af8fc8d-f43a-4f3a-81e1-8ad4f0e4c746';
  await page.route('**/api/host-peers', (route) => route.fulfill({ json: {
    outbound: [{ id: peerId, name: 'target', url: 'https://127.0.0.1:7443/' }],
  } }));
  await page.route('**/api/feature-rollouts', (route) => route.fulfill({ json: {
    plugins: [{ id: 'metrics', name: '资源监控' }],
  } }));
  const requests: any[] = [];
  let batch: any;
  await page.route('**/api/fleet-policy-rollouts', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { batches: batch ? [batch] : [] } });
    const input = route.request().postDataJSON();
    requests.push(input);
    if (input.operation === 'create') batch = {
      id: batchId, revision: 1, policy: input.policy,
      targets: [{ peerId, hostId: peerId, name: 'target', beforeRevision: 0, state: 'pending' }],
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    };
    else batch = { ...batch, revision: 2, targets: [{ ...batch.targets[0], state: 'applied' }] };
    return route.fulfill({ json: batch });
  });
  await page.reload();
  await page.getByRole('button', { name: '系统设置' }).click();
  await page.getByRole('button', { name: '管理集群策略' }).click();
  const panel = page.getByRole('region', { name: '集群策略发布' });
  await panel.getByLabel('集群灰度百分比').fill('25');
  await panel.getByLabel('集群分桶版本').fill('canary-2');
  await panel.getByRole('checkbox', { name: /target/ }).check();
  await panel.getByRole('button', { name: '保存待发布批次' }).click();
  await expect(panel.getByText('原修订 0 · 待发布')).toBeVisible();
  await panel.getByRole('button', { name: '发布或重试批次' }).click();
  await expect(panel.getByText('原修订 0 · 已发布')).toBeVisible();
  expect(requests.map((item) => item.operation)).toEqual(['create', 'publish']);
  expect(requests[0].policy).toEqual({ pluginId: 'metrics', enabled: true,
    percentage: 25, cohortVersion: 'canary-2' });
  expect(requests[0].peers).toEqual([peerId]);
  expect(requests[1].revision).toBe(1);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: GPU profiles save, preview host support and apply reviewed hardware to a stopped VM
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('button', { name: '系统设置' }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('GPU profiles save, preview host support and apply reviewed hardware to a stopped VM', async ({ page }) => {
  await app(page, [], true);
  await page.route('**/api/vms', (route) => route.fulfill({ json: [{ ...vm, status: 'stopped' }] }));
  const profileId = '52e2ec91-675d-4d85-bac1-91205f58ec63';
  const requests: any[] = [];
  let profile: any;
  let assignment: any;
  await page.route('**/api/gpu-profiles', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { profiles: profile ? [profile] : [], support: { 'virtio-g… / route.fulfill({ json: profile })`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { profiles: profile ? [profile] : [], support: { 'virtio-g… / route.fulfill({ json: profile })`).
   * 验证场景 / Scenario: GPU profiles save, preview host support and apply reviewed hardware to a stopped VM
   * 状态影响 / State effects: `profile`, `assignment`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.fulfill`, `route.request().postDataJSON`.
   */
  (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: {
      profiles: profile ? [profile] : [],
      support: { 'virtio-gpu': { available: true }, virgl: { available: false,
        reason: 'EGL unavailable' } }, assignments: assignment ? [assignment] : [],
    } });
    const input = route.request().postDataJSON();
    requests.push(input);
    if (input.operation === 'save') {
      profile = { ...input.profile, id: profileId, revision: 1 };
      return route.fulfill({ json: profile });
    }
    if (input.operation === 'preview') return route.fulfill({ json: {
      ready: true, reasons: [], previewToken: 'a'.repeat(64), before: {},
      after: { devices: { graphics: 'virtio-gpu', graphicsOutputs: 2 } },
      qemuDeviceArguments: ['-device', 'virtio-gpu-pci,max_outputs=2'],
      vmName: vm.name, profileId, profileRevision: 1,
    } });
    assignment = { vmId: vm.id, vmName: vm.name, profileId,
      profileName: profile.name, profileRevision: 1, drifted: false };
    return route.fulfill({ json: assignment });
  });
  await page.reload();
  await page.getByRole('button', { name: '系统设置' }).click();
  await page.getByRole('button', { name: '管理 GPU 档案' }).click();
  const panel = page.getByRole('region', { name: 'GPU/vGPU 档案' });
  await expect(panel).toContainText('EGL unavailable');
  await panel.getByLabel('GPU 档案名称').fill('Two displays');
  await panel.getByLabel('GPU 输出数量').fill('2');
  await panel.getByLabel('GPU 宽度').fill('1600');
  await panel.getByRole('button', { name: '保存 GPU 档案' }).click();
  await panel.getByRole('button', { name: '预览应用' }).click();
  await expect(panel.getByRole('region', { name: 'GPU 档案应用预览' }))
    .toContainText('virtio-gpu-pci,max_outputs=2');
  await panel.getByRole('button', { name: '应用到停止实例' }).click();
  await expect(panel).toContainText('配置仍匹配');
  expect(requests.map((item) => item.operation)).toEqual(['save', 'preview', 'apply']);
  expect(requests[0].profile).toMatchObject({ graphics: 'virtio-gpu', outputs: 2, width: 1600 });
  expect(requests[2].previewToken).toBe('a'.repeat(64));
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: build farm registers a project node, queues a matching command and cancels it
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('button', { name: '系统设置' }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('build farm registers a project node, queues a matching command and cancels it', async ({ page }) => {
  await app(page, [], true);
  await page.route('**/api/vms', (route) => route.fulfill({ json: [{ ...vm, status: 'stopped' }] }));
  const requests: any[] = [];
  let node: any;
  let task: any;
  await page.route('**/api/build-farm*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { vmId: vm.id, active: 'default', projects: [{ id: 'defaul… / route.fulfill({ json: { nodes: node ? [{ ...node, vmName: vm.name, status: 'stop…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { vmId: vm.id, active: 'default', projects: [{ id: 'defaul… / route.fulfill({ json: { nodes: node ? [{ ...node, vmName: vm.name, status: 'stop…`).
   * 验证场景 / Scenario: build farm registers a project node, queues a matching command and cancels it
   * 状态影响 / State effects: `node`, `task`, `task.status`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `new URL(route.request().url()).searchParams.has`, `route.request().url`.
   */
  (route) => {
    if (route.request().method() === 'GET') {
      if (new URL(route.request().url()).searchParams.has('vmId')) return route.fulfill({ json: {
        vmId: vm.id, active: 'default', projects: [{ id: 'default', name: '默认项目' },
          { id: '0123456789abcdef', name: 'Private builder' }],
      } });
      return route.fulfill({ json: {
        nodes: node ? [{ ...node, vmName: vm.name, status: 'stopped', busy: 0 }] : [],
        tasks: task ? [task] : [],
      } });
    }
    const input = route.request().postDataJSON();
    requests.push(input);
    if (input.operation === 'save-node') {
      node = input.node;
      return route.fulfill({ json: node });
    }
    if (input.operation === 'submit') {
      task = { ...input.build, id: '7f35a821-9a22-47ae-911e-9e70c7461091',
        status: 'queued', createdAt: new Date().toISOString(), job: null };
      return route.fulfill({ json: task });
    }
    task.status = 'cancelled';
    return route.fulfill({ json: task });
  });
  await page.reload();
  await page.getByRole('button', { name: '系统设置' }).click();
  await page.getByRole('button', { name: '管理构建农场' }).click();
  const panel = page.getByRole('region', { name: '构建农场' });
  await panel.getByLabel('构建节点项目').selectOption('0123456789abcdef');
  await panel.getByLabel('构建节点标签').fill('linux, node');
  await panel.getByRole('button', { name: '保存构建节点' }).click();
  await expect(panel).toContainText('example · stopped ·0/1 运行');
  await panel.getByLabel('构建名称').fill('Compile');
  await panel.getByLabel('构建客户机命令').fill('npm run build');
  await panel.getByLabel('构建所需标签').fill('node');
  await panel.getByRole('button', { name: '提交构建' }).click();
  await expect(panel).toContainText('Compile · queued');
  await panel.getByRole('button', { name: '取消构建' }).click();
  await expect(panel).toContainText('Compile · cancelled');
  expect(requests.map((item) => item.operation)).toEqual(['save-node', 'submit', 'cancel']);
  expect(requests[0].node.projectId).toBe('0123456789abcdef');
  expect(requests[1].build.cwd).toBeUndefined();
  expect(requests[1].build).toMatchObject({ name: 'Compile', command: 'npm run build',
    labels: ['node'], timeoutSeconds: 300 });
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: build farm accepts project subdirectories and retains cleanup failures after cancellation and reload
 * 状态影响 / State effects: `panel`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `open`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('build farm accepts project subdirectories and retains cleanup failures after cancellation and reload', async ({ page }) => {
  await app(page, [], true);
  const requests: any[] = [];
  let task: any;
  const node = { vmId: vm.id, vmName: vm.name, projectId: 'default', status: 'running',
    slots: 2, busy: 0, labels: [], enabled: true };
  await page.route('**/api/build-farm*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { vmId: vm.id, active: 'default', projects: [{ id: 'defaul… / route.fulfill({ json: { nodes: [node], tasks: task ? [task] : [] } })`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { vmId: vm.id, active: 'default', projects: [{ id: 'defaul… / route.fulfill({ json: { nodes: [node], tasks: task ? [task] : [] } })`).
   * 验证场景 / Scenario: build farm accepts project subdirectories and retains cleanup failures after cancellation and reload
   * 状态影响 / State effects: `task`, `task.status`, `task.error`, `task.errorCode`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `new URL(route.request().url()).searchParams.has`, `route.request().url`.
   */
  (route) => {
    if (route.request().method() === 'GET') {
      if (new URL(route.request().url()).searchParams.has('vmId')) return route.fulfill({ json: {
        vmId: vm.id, active: 'default', projects: [{ id: 'default', name: '默认项目' }],
      } });
      return route.fulfill({ json: { nodes: [node], tasks: task ? [task] : [] } });
    }
    const input = route.request().postDataJSON();
    requests.push(input);
    if (input.operation === 'submit') task = { ...input.build,
      id: '7732c964-566b-43fd-9ffb-fca72e38b1c8', status: 'running',
      vmId: vm.id, projectId: 'default', directory: input.build.cwd,
      createdAt: new Date().toISOString(), job: null };
    else if (input.operation === 'cancel') {
      task.status = 'error';
      task.error = '项目账号清理未确认，请核查归属后重试';
      task.errorCode = 'PROJECT_IDENTITY_CLEANUP_FAILED';
    }
    return route.fulfill({ json: task });
  });
  /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: 无 / none。
   * 结果：返回分支计算值（`page.getByRole('region', { name: '构建农场' })`），以 Promise 交付。
   * Result: Return the branch-computed value (`page.getByRole('region', { name: '构建农场' })`) through a Promise.
   * 验证场景 / Scenario: build farm accepts project subdirectories and retains cleanup failures after cancellation and reload
   * 协作入口 / Collaborators: `page.getByRole('button', { name: '系统设置' }).click`, `page.getByRole`, `page.getByRole('button', { name: '管理构建农场' }).click`.
   */
  const open = async () => {
    await page.getByRole('button', { name: '系统设置' }).click();
    await page.getByRole('button', { name: '管理构建农场' }).click();
    return page.getByRole('region', { name: '构建农场' });
  };
  await page.reload();
  let panel = await open();
  await panel.getByLabel('构建名称').fill('Owned nested build');
  await panel.getByLabel('构建客户机命令').fill('make');
  const submit = panel.getByRole('button', { name: '提交构建' });
  for (const root of ['/workspace', '/opt/projects', '/srv/projects']) {
    await panel.getByLabel('构建工作目录').fill(root + '/owned/subdir');
    await expect(submit).toBeEnabled();
    await panel.getByLabel('构建工作目录').fill(root + '/owned/../other');
    await expect(submit).toBeDisabled();
  }
  expect(requests).toHaveLength(0);
  await panel.getByLabel('构建工作目录').fill('/srv/projects/owned/subdir');
  await submit.click();
  await expect(panel).toContainText('Owned nested build · running');
  await panel.getByRole('button', { name: '取消构建' }).click();
  await expect(panel.getByRole('alert')).toHaveText(
    '项目账号清理未确认，请核查归属后重试 (PROJECT_IDENTITY_CLEANUP_FAILED)');
  await expect(panel).toContainText('Owned nested build · error');
  await expect(panel.getByRole('button', { name: '取消构建' })).toHaveCount(0);
  await page.reload();
  panel = await open();
  await expect(panel.getByRole('alert')).toHaveText(
    '项目账号清理未确认，请核查归属后重试 (PROJECT_IDENTITY_CLEANUP_FAILED)');
  await expect(panel).toContainText('Owned nested build · error');
  await expect(panel.getByRole('button', { name: '重新排队' })).toBeEnabled();
  expect(requests.map((item) => item.operation)).toEqual(['submit', 'cancel']);
  expect(requests[0].build.cwd).toBe('/srv/projects/owned/subdir');
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: media devices preview host audio and save a typed USB camera rule
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('button', { name: '系统设置' }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('media devices preview host audio and save a typed USB camera rule', async ({ page }) => {
  await app(page, [], true);
  await page.route('**/api/vms', (route) => route.fulfill({ json: [{ ...vm, status: 'stopped' }] }));
  const requests: any[] = [];
  let audio = 'none';
  let audioBackend = 'none';
  let rules: any[] = [];
  /**
   * 中文功能：读取或解析本组夹具的可观察状态，供业务调用或后续断言使用。
   * English: Read or resolve observable fixture state for business calls or subsequent assertions.
   * 输入 / Inputs: 无 / none。
   * 结果：返回分支计算值（`({ vmId: vm.id, vmName: vm.name, status: 'stopped', audio, audioBackend, support…`）。
   * Result: Return the branch-computed value (`({ vmId: vm.id, vmName: vm.name, status: 'stopped', audio, audioBackend, support…`).
   * 验证场景 / Scenario: media devices preview host audio and save a typed USB camera rule
   */
  const view = () => ({ vmId: vm.id, vmName: vm.name, status: 'stopped',
    audio, audioBackend, support: { none: { available: true }, dsound: { available: true } },
    guest: null, usb: { ready: false, hostDevices: '', hostError: '',
      rules, configured: [] } });
  await page.route('**/api/vms/*/media-devices', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: view() }) / route.fulfill({ json: { vmId: vm.id, mode: input.mode, ready: true, reasons: [],…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: view() }) / route.fulfill({ json: { vmId: vm.id, mode: input.mode, ready: true, reasons: [],…`).
   * 验证场景 / Scenario: media devices preview host audio and save a typed USB camera rule
   * 状态影响 / State effects: `audio`, `audioBackend`, `rules`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.fulfill`, `view`.
   */
  (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: view() });
    const input = route.request().postDataJSON();
    requests.push(input);
    if (input.operation === 'preview-audio') return route.fulfill({ json: {
      vmId: vm.id, mode: input.mode, ready: true, reasons: [],
      before: {}, after: { devices: { audio: 'hda-duplex', audioBackend: 'dsound' } },
      qemuAudioArguments: ['-audiodev', 'dsound,id=sakura-audio', '-device',
        'ich9-intel-hda', '-device', 'hda-duplex,audiodev=sakura-audio'],
      previewToken: 'a'.repeat(64),
    } });
    if (input.operation === 'apply-audio') { audio = 'hda-duplex'; audioBackend = 'dsound'; }
    if (input.operation === 'save-usb') rules = [{ id: '52e2ec91-675d-4d85-bac1-91205f58ec63',
      mediaKind: input.kind, vendorId: input.vendorId, productId: input.productId }];
    return route.fulfill({ json: view() });
  });
  await page.reload();
  await page.getByRole('button', { name: '系统设置' }).click();
  await page.getByRole('button', { name: '管理音视频设备' }).click();
  const panel = page.getByRole('region', { name: '音视频设备' });
  await expect(panel.locator('.media-current-summary > div').filter({ hasText: /^DirectSound/ }).locator('dd')).toHaveText('可启动');
  await panel.getByRole('button', { name: '预览音频配置' }).click();
  await expect(panel.getByRole('region', { name: '音频配置预览' }))
    .toContainText('hda-duplex,audiodev=sakura-audio');
  await panel.getByRole('button', { name: '应用音频配置' }).click();
  await expect(panel.locator('.media-current-summary > div').filter({ hasText: /^当前声卡/ }).locator('dd')).toHaveText('hda-duplex');
  await panel.getByLabel('媒体 USB 厂商 ID').fill('1234');
  await panel.getByLabel('媒体 USB 产品 ID').fill('5678');
  await panel.getByRole('button', { name: '保存媒体转发规则' }).click();
  await expect(panel).toContainText('摄像头 · 1234:5678');
  expect(requests.map((item) => item.operation)).toEqual([
    'preview-audio', 'apply-audio', 'save-usb']);
  expect(requests[2]).toMatchObject({ kind: 'camera', vendorId: 0x1234,
    productId: 0x5678 });
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: file previews render CSV as text and terminal layouts restore after reloading
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('tab', { name: '文件', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('file previews render CSV as text and terminal layouts restore after reloading', async ({ page }) => {
  await app(page, ['files', 'transfers', 'terminal-workspace'], true);
  await page.route('**/api/vms', (route) =>
    route.fulfill({ json: [{ ...vm, status: 'running', poweredOn: true }] }),
  );
  await page.route('**/api/vms/*/files?*', (route) =>
    route.fulfill({
      json: [{ name: 'table.csv', size: 100, directory: false, symlink: false, modified: 0 }],
    }),
  );
  await page.route('**/api/vms/*/history*', (route) => route.fulfill({ json: { items: [] } }));
  await page.route('**/api/vms/*/file-preview?*', (route) =>
    route.fulfill({
      json: {
        kind: 'table',
        name: 'table.csv',
        rows: [
          ['name', 'value'],
          ['<script>alert(1)</script>', '=1+1'],
        ],
        truncated: false,
      },
    }),
  );
  await page.reload();
  await page.getByRole('tab', { name: '文件', exact: true }).click();
  await page.getByRole('button', { name: '预览 table.csv' }).click();
  const preview = page.getByRole('dialog', { name: '预览 /workspace/table.csv' });
  await expect(preview.getByRole('cell', { name: '<script>alert(1)</script>', exact: true })).toBeVisible();
  await expect(preview.getByRole('cell', { name: '=1+1', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '关闭预览' }).click();
  await page.getByRole('tab', { name: '终端', exact: true }).click();
  await page.getByRole('button', { name: '新建终端' }).click();
  await page.getByRole('button', { name: '分屏', exact: true }).click();
  await page.getByText('终端布局预设', { exact: true }).click();
  await page.getByLabel('布局名称').fill('开发与日志');
  await page.getByRole('button', { name: '保存当前布局' }).click();
  await page.reload();
  await page.getByRole('tab', { name: '终端', exact: true }).click();
  await page.getByText('终端布局预设', { exact: true }).click();
  await expect(page.getByText('开发与日志 · 2 个终端 · 分屏')).toBeVisible();
  await page.getByRole('button', { name: '应用布局', exact: true }).click();
  await expect(page.getByRole('tablist', { name: '终端会话' }).getByRole('tab')).toHaveCount(2);
  await expect(page.locator('.terminal-panes')).toHaveClass(/split/);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: file conflict editor combines independent changes and saves against the latest version
 * 协作入口 / Collaborators: `page.addInitScript`, `app`, `page.route`, `page.reload`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('file conflict editor combines independent changes and saves against the latest version', async ({
  page,
}) => {
  await page.addInitScript(/**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: 无 / none。
   * 结果：返回分支计算值（`localStorage.setItem( 'sakura-drafts:11111111-1111-4111-8111-111111111111', JSON…`）。
   * Result: Return the branch-computed value (`localStorage.setItem( 'sakura-drafts:11111111-1111-4111-8111-111111111111', JSON…`).
   * 验证场景 / Scenario: file conflict editor combines independent changes and saves against the latest version
   * 协作入口 / Collaborators: `localStorage.setItem`, `JSON.stringify`.
   */
  () =>
    localStorage.setItem(
      'sakura-drafts:11111111-1111-4111-8111-111111111111',
      JSON.stringify([
        {
          id: 'draft',
          path: '/workspace/file.txt',
          baseContent: 'one\ntwo\nthree\n',
          content: 'ONE\ntwo\nthree\n',
          version: 'old-version',
        },
      ]),
    ),
  );
  await app(page, ['files', 'transfers'], true);
  await page.route('**/api/vms', (route) =>
    route.fulfill({ json: [{ ...vm, status: 'running', poweredOn: true }] }),
  );
  await page.route('**/api/vms/*/history*', (route) => route.fulfill({ json: { items: [] } }));
  await page.route('**/api/vms/*/files?*', (route) => route.fulfill({ json: [] }));
  let saved: any;
  const lockToken = '84b78682-911e-4383-91af-4242e38d55a7';
  await page.route('**/api/vms/*/file-lock?*', (route) => {
    const action = route.request().postDataJSON()?.action;
    return route.fulfill({ json: action === 'acquire'
      ? { token: lockToken, expiresAt: '2030-01-01T00:00:00.000Z' }
      : { released: '/workspace/file.txt' } });
  });
  await page.route('**/api/vms/*/file', (route) => {
    const input = route.request().postDataJSON();
    if (input.expectedVersion !== 'new-version')
      return route.fulfill({ status: 409, json: { error: '文件已变化' } });
    saved = input;
    return route.fulfill({ json: { version: 'saved-version' } });
  });
  await page.route('**/api/vms/*/file?*', (route) =>
    route.fulfill({ json: { content: 'one\ntwo\nTHREE\n', version: 'new-version' } }),
  );
  await page.reload();
  await page.getByRole('tab', { name: '文件', exact: true }).click();
  await page.getByRole('button', { name: '保存文件', exact: true }).click();
  await page.getByRole('button', { name: '三方合并', exact: true }).click();
  await page.getByText('查看完整三方版本', { exact: true }).click();
  await expect(page.getByRole('textbox', { name: '共同版本', exact: true })).toHaveValue('one\ntwo\nthree\n');
  await page.getByRole('button', { name: '应用合并结果' }).click();
  await page.getByRole('button', { name: '获取文件锁' }).click();
  await expect(page.getByRole('status').getByText(/此编辑器已锁定至/)).toBeVisible();
  await page.getByRole('button', { name: '保存文件', exact: true }).click();
  await expect
    .poll(() => saved)
    .toEqual({
      path: '/workspace/file.txt',
      content: 'ONE\ntwo\nTHREE\n',
      overwrite: true,
      expectedVersion: 'new-version',
      lockToken,
    });
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: pasting clipboard images uploads uniquely named files without reading the clipboard in the background
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('tab', { name: '文件', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('pasting clipboard images uploads uniquely named files without reading the clipboard in the background', async ({
  page,
}) => {
  await app(page, ['files', 'transfers'], true);
  await page.route('**/api/vms', (route) =>
    route.fulfill({ json: [{ ...vm, status: 'running', poweredOn: true }] }),
  );
  await page.route('**/api/vms/*/history*', (route) => route.fulfill({ json: { items: [] } }));
  await page.route('**/api/vms/*/files?*', (route) => route.fulfill({ json: [] }));
  const uploads: { path: string; content: string }[] = [];
  await page.route('**/api/vms/*/transfer?*', (route) => {
    uploads.push({
      path: new URL(route.request().url()).searchParams.get('path')!,
      content: route.request().postDataBuffer()!.toString(),
    });
    return route.fulfill({ json: { bytes: 12 } });
  });
  await page.reload();
  await page.getByRole('tab', { name: '文件', exact: true }).click();
  const browser = page.getByRole('region', { name: 'Linux 文件浏览器' });
  for (let index = 0; index < 2; index++) {
    await browser.evaluate((element) => {
      const data = new DataTransfer();
      data.items.add(new File(['image content'], 'image.png', { type: 'image/png' }));
      element.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      );
    });
    await expect.poll(() => uploads.length).toBe(index + 1);
    await expect(page.getByRole('button', { name: '上传文件', exact: true })).toBeEnabled();
  }
  expect(uploads[0].path).toMatch(/^\/workspace\/clipboard-.*\.png$/);
  expect(uploads[0].path).not.toBe(uploads[1].path);
  expect(uploads[0].content).toBe('image content');
  await page.getByRole('button', { name: '系统设置', exact: true }).click();
  const policy = page.locator('.clipboard-policies');
  await policy.locator('summary').click();
  await policy.getByLabel('应用入口').selectOption('files');
  await policy.getByLabel('允许剪贴板文件与图片').uncheck();
  await page.getByRole('button', { name: '工作空间', exact: true }).click();
  const prevented = await browser.evaluate((element) => {
    const data = new DataTransfer();
    data.items.add(new File(['blocked'], 'secret.png', { type: 'image/png' }));
    const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(true);
  expect(uploads.length).toBe(2);
  await browser
    .locator('input[type=file]')
    .setInputFiles({ name: 'manual.txt', mimeType: 'text/plain', buffer: Buffer.from('explicit upload') });
  await expect.poll(() => uploads.length).toBe(3);
  expect(uploads[2].path).toBe('/workspace/manual.txt');
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: sync controls save timezone and bandwidth and support offline enqueue and cancellation
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('tab', { name: '同步', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('sync controls save timezone and bandwidth and support offline enqueue and cancellation', async ({
  page,
}) => {
  await app(page, ['projects', 'sync'], true);
  let saved: any = { host: 'D:\\sync', guest: '/workspace/shared', auto: false },
    queue: any = null;
  await page.route('**/api/vms/*/sync*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { queue } }) / route.fulfill({ json: saved })`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { queue } }) / route.fulfill({ json: saved })`).
   * 验证场景 / Scenario: sync controls save timezone and bandwidth and support offline enqueue and cancellation
   * 状态影响 / State effects: `queue`, `saved`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request`, `new URL(request.url()).pathname.endsWith`, `request.url`, `request.method`.
   */
  (route) => {
    const request = route.request();
    if (new URL(request.url()).pathname.endsWith('/sync-queue')) {
      queue =
        request.method() === 'POST'
          ? { id: 'q', attempts: 0, nextAttemptAt: 0, requestedAt: new Date().toISOString() }
          : null;
      return route.fulfill({ json: { queue } });
    }
    if (request.method() === 'PUT') {
      saved = request.postDataJSON();
      return route.fulfill({ json: saved });
    }
    return route.fulfill({ json: { projectId: 'default', config: saved, queue, job: null } });
  });
  await page.reload();
  await page.getByRole('tab', { name: '同步', exact: true }).click();
  await page.getByLabel('限定后台同步时间窗').check();
  await page.getByLabel('时区', { exact: true }).fill('Asia/Shanghai');
  await page.getByLabel('开始时间', { exact: true }).fill('22:00');
  await page.getByLabel('结束时间', { exact: true }).fill('02:00');
  await page.getByLabel('同步传输限速', { exact: false }).fill('2');
  await page.getByLabel('识别内容未变化的文件重命名').check();
  await page.getByLabel('同步前保存可校验的回滚点').check();
  await page.getByLabel('优先使用文件变化事件触发同步').check();
  await page.getByText('按路径设置同步方向与 Linux 权限', { exact: true }).click();
  await page.getByRole('button', { name: '添加路径规则', exact: true }).click();
  await page.getByLabel('路径规则 1', { exact: true }).fill('private/**');
  await page.getByLabel('同步方向 1', { exact: true }).selectOption('readonly');
  await page.getByLabel('Linux 权限 1', { exact: false }).fill('600');
  await page.getByRole('button', { name: '保存配置', exact: true }).click();
  await expect.poll(() => saved.bandwidthMiBps).toBe(2);
  expect(saved.window).toMatchObject({ timeZone: 'Asia/Shanghai', start: '22:00', end: '02:00' });
  expect(saved).toMatchObject({
    detectRenames: true,
    rollback: true,
    watch: true,
    policies: [{ pattern: 'private/**', direction: 'readonly', guestMode: '600' }],
  });
  await page.getByRole('button', { name: '排队同步', exact: true }).click();
  await expect(page.getByRole('button', { name: '取消排队', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '取消排队', exact: true }).click();
  await expect.poll(() => queue).toBeNull();
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: sync rollback requires explicit confirmation and only offers the newest outstanding checkpoint
 * 协作入口 / Collaborators: `app`, `page.route`, `new Date().toISOString`, `new Date(Date.now() - 1000).toISOString`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('sync rollback requires explicit confirmation and only offers the newest outstanding checkpoint', async ({
  page,
}) => {
  await app(page, ['projects', 'sync'], true);
  await page.route('**/api/vms', (route) =>
    route.fulfill({ json: [{ ...vm, status: 'running', poweredOn: true }] }),
  );
  const checkpoints = [
    { id: 'new', createdAt: new Date().toISOString(), status: 'done', changes: 2, bytes: 10 },
    { id: 'old', createdAt: new Date(Date.now() - 1000).toISOString(), status: 'done', changes: 1, bytes: 5 },
  ];
  let requested: any;
  await page.route('**/api/vms/*/sync*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { status: 'done' } }) / route.fulfill({ json: { projectId: 'default', config: { host: 'D:\\sync', guest:…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { status: 'done' } }) / route.fulfill({ json: { projectId: 'default', config: { host: 'D:\\sync', guest:…`).
   * 验证场景 / Scenario: sync rollback requires explicit confirmation and only offers the newest outstanding checkpoint
   * 状态影响 / State effects: `requested`, `checkpoints[0].status`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `new URL(route.request().url()).pathname.endsWith`, `route.request().url`, `route.request`, `route.request().postDataJSON`.
   */
  (route) => {
    if (new URL(route.request().url()).pathname.endsWith('/sync-rollback')) {
      requested = route.request().postDataJSON();
      checkpoints[0].status = 'rolled-back';
      return route.fulfill({ json: { status: 'done' } });
    }
    return route.fulfill({
      json: {
        projectId: 'default',
        config: { host: 'D:\\sync', guest: '/workspace/shared', auto: true },
        history: checkpoints,
        watching: { host: 'watching', guest: 'polling', reason: 'Linux 未安装 inotify-tools，保留轮询' },
      },
    });
  });
  await page.reload();
  await page.getByRole('tab', { name: '同步', exact: true }).click();
  await expect(page.getByText(/Linux 未安装 inotify-tools/)).toBeVisible();
  await page.getByText('同步回滚点（2）', { exact: true }).click();
  await expect(page.getByRole('button', { name: '回滚此轮同步', exact: true })).toHaveCount(1);
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('button', { name: '回滚此轮同步', exact: true }).click();
  expect(requested).toBeUndefined();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: '回滚此轮同步', exact: true }).click();
  await expect.poll(() => requested).toEqual({ checkpoint: 'new' });
  await expect(page.getByText(/已回滚/)).toBeVisible();
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: sync conflict editor reviews a shared base and submits manual text with its preview token
 * 协作入口 / Collaborators: `app`, `page.route`, `'a'.repeat`, `page.reload`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('sync conflict editor reviews a shared base and submits manual text with its preview token', async ({ page }) => {
  await app(page, ['projects', 'sync'], true);
  await page.route('**/api/vms', (route) =>
    route.fulfill({ json: [{ ...vm, status: 'running', poweredOn: true }] }),
  );
  const token = 'a'.repeat(64);
  let submitted: any;
  await page.route('**/api/vms/*/sync*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { token, changes: [{ path: 'notes.txt', action: 'conflict'… / route.fulfill({ json: { path: 'notes.txt', token, base: 'one\n', ours: 'ONE\n', …`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { token, changes: [{ path: 'notes.txt', action: 'conflict'… / route.fulfill({ json: { path: 'notes.txt', token, base: 'one\n', ours: 'ONE\n', …`).
   * 验证场景 / Scenario: sync conflict editor reviews a shared base and submits manual text with its preview token
   * 状态影响 / State effects: `submitted`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().url`, `route.request`, `path.endsWith`, `route.fulfill`.
   */
  (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/sync-preview'))
      return route.fulfill({ json: {
        token, changes: [{ path: 'notes.txt', action: 'conflict' }], unchanged: 0,
      } });
    if (path.endsWith('/sync-merge')) {
      expect(route.request().postDataJSON()).toEqual({ path: 'notes.txt', token });
      return route.fulfill({ json: {
        path: 'notes.txt', token, base: 'one\n', ours: 'ONE\n', theirs: 'UNO\n',
      } });
    }
    if (route.request().method() === 'POST') {
      submitted = route.request().postDataJSON();
      return route.fulfill({ json: { id: 'sync-job' } });
    }
    return route.fulfill({ json: {
      projectId: 'default',
      config: { host: 'D:\\sync', guest: '/workspace/shared', auto: false, mergeText: true },
      job: null, history: [],
    } });
  });
  await page.reload();
  await page.getByRole('tab', { name: '同步', exact: true }).click();
  await page.getByRole('button', { name: '预览双向同步' }).click();
  await page.getByRole('button', { name: '手动三方合并' }).click();
  const editor = page.getByRole('region', { name: '三方合并编辑器' });
  await editor.getByText('查看完整三方版本', { exact: true }).click();
  await expect(editor.getByRole('textbox', { name: '共同版本', exact: true })).toHaveValue('one\n');
  await expect(editor.getByRole('textbox', { name: 'Windows 内容', exact: true })).toHaveValue('ONE\n');
  await expect(editor.getByRole('textbox', { name: 'Linux 内容', exact: true })).toHaveValue('UNO\n');
  await editor.getByRole('textbox', { name: /冲突 1 的合并内容/ }).fill('ONE + UNO\n');
  await editor.getByRole('button', { name: '应用合并结果' }).click();
  await expect(page.getByLabel('解决冲突 notes.txt')).toHaveValue('manual');
  await page.getByRole('button', { name: '应用本次同步' }).click();
  await expect.poll(() => submitted).toMatchObject({
    direction: 'both', token, decisions: { 'notes.txt': 'manual' },
    merges: { 'notes.txt': 'ONE + UNO\n' },
  });
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: sync merge drivers save path rules and expose automatic conflict decisions in preview
 * 协作入口 / Collaborators: `app`, `page.route`, `'b'.repeat`, `page.reload`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('sync merge drivers save path rules and expose automatic conflict decisions in preview', async ({ page }) => {
  await app(page, ['projects', 'sync'], true);
  await page.route('**/api/vms', (route) =>
    route.fulfill({ json: [{ ...vm, status: 'running', poweredOn: true }] }),
  );
  const token = 'b'.repeat(64);
  let config: any = { host: 'D:\\sync', guest: '/workspace/shared', auto: false, mergeText: true };
  let submitted: any;
  await page.route('**/api/vms/*/sync*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { token, changes: [{ path: 'package.lock', action: 'confli… / route.fulfill({ json: config })`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { token, changes: [{ path: 'package.lock', action: 'confli… / route.fulfill({ json: config })`).
   * 验证场景 / Scenario: sync merge drivers save path rules and expose automatic conflict decisions in preview
   * 状态影响 / State effects: `config`, `submitted`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().url`, `route.request`, `path.endsWith`, `route.fulfill`.
   */
  (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/sync-preview')) return route.fulfill({ json: {
      token, changes: [{ path: 'package.lock', action: 'conflict',
        driver: 'prefer-host', suggestedDecision: 'push' }], unchanged: 0,
    } });
    if (route.request().method() === 'PUT') {
      config = route.request().postDataJSON();
      return route.fulfill({ json: config });
    }
    if (route.request().method() === 'POST') {
      submitted = route.request().postDataJSON();
      return route.fulfill({ json: { id: 'sync-job' } });
    }
    return route.fulfill({ json: { projectId: 'default', config, job: null, history: [] } });
  });
  await page.reload();
  await page.getByRole('tab', { name: '同步', exact: true }).click();
  await page.getByText('按路径设置冲突合并驱动').click();
  await page.getByRole('button', { name: '添加合并驱动' }).click();
  await page.getByLabel('合并路径 1').fill('*.lock');
  await page.getByLabel('合并方式 1').selectOption('prefer-host');
  await page.getByRole('button', { name: '保存配置' }).click();
  await expect.poll(() => config.drivers).toEqual([{ pattern: '*.lock', mode: 'prefer-host' }]);
  await page.getByRole('button', { name: '预览双向同步' }).click();
  await expect(page.getByText('路径驱动：保留 Windows 版本')).toBeVisible();
  await expect(page.getByLabel('解决冲突 package.lock')).toHaveValue('push');
  await page.getByLabel('解决冲突 package.lock').selectOption('skip');
  await page.getByRole('button', { name: '应用本次同步' }).click();
  await expect.poll(() => submitted).toMatchObject({
    direction: 'both', token, decisions: { 'package.lock': 'skip' },
  });
});

const vm = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'example',
  memoryMiB: 512,
  cpus: 2,
  diskGiB: 8,
  diskBytes: 8 * 1024 ** 3,
  accelerator: 'auto',
  distro: 'alpine',
  template: 'none',
  forwards: [],
  createdAt: new Date().toISOString(),
  snapshots: [],
  status: 'stopped',
  poweredOn: false,
};

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: saved private project offers an interactive shell in its network context
 * 协作入口 / Collaborators: `app`, `page.routeWebSocket`, `page.route`, `page.reload`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('saved private project offers an interactive shell in its network context', async ({ page }) => {
  await app(page, ['projects'], true);
  await page.routeWebSocket(/\/ws\/[^/]+\/terminal\?/, (socket) => {
    socket.send(JSON.stringify({ type: 'ready', data: { projectId: 'default', networkIsolation: 'private' } }));
  });
  await page.route('**/api/vms', (route) =>
    route.fulfill({ json: [{ ...vm, status: 'running', poweredOn: true }] }));
  await page.route(/\/api\/vms\/[^/]+\/project(?:\?.*)?$/, (route) =>
    route.fulfill({ json: { projectId: 'default', job: null,
      project: { directory: '/workspace', template: 'none', repository: '',
        setup: '', command: '', networkIsolation: 'private' } } }));
  await page.reload();
  await page.getByRole('tab', { name: '项目', exact: true }).click();
  const open = page.getByRole('button', { name: '打开项目隔离终端' });
  await expect(open).toBeVisible();
  await open.click();
  await expect(page.getByText('root@example: 私有项目网络').last()).toBeVisible();
  await page.getByRole('button', { name: '关闭项目隔离终端' }).click();
  await expect(page.getByText('root@example: 私有项目网络')).toHaveCount(1);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: ordinary terminal workspaces isolate project layouts and remain stopped across reload until reopened
 * 状态影响 / State effects: `hold`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
 * 协作入口 / Collaborators: `app`, `page.route`, `page.routeWebSocket`, `page.reload`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('ordinary terminal workspaces isolate project layouts and remain stopped across reload until reopened', async ({ page }) => {
  await app(page, ['projects', 'terminal-workspace'], true);
  await page.route('**/api/vms', (route) => route.fulfill({ json: [{ ...vm, status: 'running', poweredOn: true }] }));
  const privateId = '0123456789abcdef';
  let active = privateId, hold = false, release: (/**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: 无 / none。
   * 结果：由声明的返回类型规定结果；实现责任由测试提供者承担。
   * Result: The declared return type defines the result; its test provider supplies the implementation.
   */
  () => void) | undefined;
  const connected: string[] = [], stopped: string[] = [];
  await page.route(/\/api\/vms\/[^/]+\/projects(?:\?.*)?$/, async (route) => {
    if (hold) await new Promise<void>((done) => { release = done; });
    if (route.request().method() === 'POST') active = route.request().postDataJSON().projectId;
    return route.fulfill({ json: { active, projects: [{ id: 'default', name: '共享项目' }, { id: privateId, name: '私有项目' }] } });
  });
  await page.route(/\/api\/vms\/[^/]+\/project(?:\?.*)?$/, (route) => route.fulfill({ json: {
    projectId: active, job: null, project: { directory: '/workspace', template: 'none',
      repository: '', setup: '', command: '', networkIsolation: active === privateId ? 'private' : 'host' } } }));
  await page.route(/\/api\/vms\/[^/]+\/terminal-session(?:\?.*)?$/, (route) => {
    expect(route.request().postDataJSON()).toEqual({ action: 'stop-all' });
    stopped.push(new URL(route.request().url()).searchParams.get('project')!);
    return route.fulfill({ json: { ok: true } });
  });
  await page.routeWebSocket(/\/ws\/[^/]+\/terminal\?/, (socket) => {
    const project = new URL(socket.url()).searchParams.get('project')!;
    connected.push(project);
    socket.send(JSON.stringify({ type: 'ready', data: { projectId: project,
      networkIsolation: project === privateId ? 'private' : 'host' } }));
  });
  hold = true;
  await page.reload();
  await expect(page.getByText('正在加载工作项目…')).toBeVisible();
  expect(connected).toEqual([]);
  await expect.poll(() => Boolean(release)).toBe(true);
  hold = false; release!();
  await expect(page.getByText('root@example: 私有项目网络')).toBeVisible();
  await page.getByRole('button', { name: '新建终端' }).click();
  await expect(page.locator('.terminal-tab')).toHaveCount(2);
  await page.getByRole('button', { name: '停止项目终端' }).click();
  await expect(page.getByRole('button', { name: '打开终端', exact: true })).toBeVisible();
  expect(stopped).toEqual([privateId]);
  const count = connected.length;
  await page.reload();
  await expect(page.getByRole('button', { name: '打开终端', exact: true })).toBeVisible();
  expect(connected.length).toBe(count);
  await expect(page.locator('.terminal-tab')).toHaveCount(2);
  await page.getByRole('tab', { name: '项目', exact: true }).click();
  await page.getByRole('combobox', { name: '工作项目', exact: true }).selectOption('default');
  await page.getByRole('tab', { name: '终端', exact: true }).click();
  await expect(page.getByText('root@example: 共享网络')).toBeVisible();
  await expect(page.locator('.terminal-tab')).toHaveCount(1);
  await page.getByRole('tab', { name: '项目', exact: true }).click();
  await page.getByRole('combobox', { name: '工作项目', exact: true }).selectOption(privateId);
  await page.getByRole('tab', { name: '终端', exact: true }).click();
  await expect(page.locator('.terminal-tab')).toHaveCount(2);
  await expect(page.getByRole('button', { name: '打开终端', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '打开终端', exact: true }).click();
  await expect(page.locator('.terminal-pane:not([hidden])').getByText('root@example: 私有项目网络')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: clipboard protection blocks sensitive selections and editor payloads locally, preserves cuts and persists settings
 * 协作入口 / Collaborators: `app`, `page.getByRole('button', { name: '系统设置', exact: true }).click`, `page.getByRole`, `page.getByLabel('阻止复制疑似密钥和令牌').check`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('clipboard protection blocks sensitive selections and editor payloads locally, preserves cuts and persists settings', async ({
  page,
}) => {
  await app(page);
  await page.getByRole('button', { name: '系统设置', exact: true }).click();
  await page.getByLabel('阻止复制疑似密钥和令牌').check();
  await page.reload();
  await expect(page.getByLabel('阻止复制疑似密钥和令牌')).toBeChecked();
  const sensitive = 'ghp_' + 'x'.repeat(36);
  const result = await page.evaluate(/**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: text。
   * 结果：返回受控对象，公开字段包括 `cutBlocked, preserved, ordinaryAllowed, formats`；各分支以实际返回对象为准。
   * Result: Return a controlled object exposing fields such as `cutBlocked, preserved, ordinaryAllowed, formats`; the actual branch determines its shape.
   * 验证场景 / Scenario: clipboard protection blocks sensitive selections and editor payloads locally, preserves cuts and persists settings
   * 状态影响 / State effects: `input.value`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `document.createElement`, `document.body.append`, `input.focus`, `input.select`.
   */
  (text) => {
    const input = document.createElement('textarea');
    document.body.append(input);
    input.value = text;
    input.focus();
    input.select();
    const cut = new ClipboardEvent('cut', {
      clipboardData: new DataTransfer(),
      bubbles: true,
      cancelable: true,
    });
    input.dispatchEvent(cut);
    const cutBlocked = cut.defaultPrevented,
      preserved = input.value;
    input.value = 'ordinary project note';
    input.select();
    const copy = new ClipboardEvent('copy', {
      clipboardData: new DataTransfer(),
      bubbles: true,
      cancelable: true,
    });
    input.dispatchEvent(copy);
    const ordinaryAllowed = !copy.defaultPrevented;
    input.value = '';
    input.select();
    input.addEventListener(
      'copy',
      (event) => {
        event.clipboardData!.setData('text/plain', text);
        event.clipboardData!.setData('text/html', '<b>' + text + '</b>');
        event.preventDefault();
      },
      { once: true },
    );
    const payload = new ClipboardEvent('copy', {
      clipboardData: new DataTransfer(),
      bubbles: true,
      cancelable: true,
    });
    input.dispatchEvent(payload);
    input.remove();
    return { cutBlocked, preserved, ordinaryAllowed, formats: Array.from(payload.clipboardData!.types) };
  }, sensitive);
  expect(result).toEqual({ cutBlocked: true, preserved: sensitive, ordinaryAllowed: true, formats: [] });
  await expect(page.getByRole('alert').filter({ hasText: '剪贴板传递已阻止' })).toBeVisible();
  await expect(page.getByText(sensitive, { exact: true })).not.toBeVisible();
  await page.getByLabel('阻止复制疑似密钥和令牌').uncheck();
  const allowed = await page.evaluate((text) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    const event = new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
    return !event.defaultPrevented && data.getData('text/plain') === text;
  }, sensitive);
  expect(allowed).toBe(true);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: secret rotation controls show age and save only policy metadata
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('tab', { name: '开发', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('secret rotation controls show age and save only policy metadata', async ({ page }) => {
  await app(page, ['secrets'], true);
  const item: any = {
    name: 'api-token',
    lastChangedAt: '2026-01-01T00:00:00.000Z',
    ageDays: 25,
    dueAt: '2026-01-31T00:00:00.000Z',
    daysRemaining: 5,
    status: 'due-soon',
    policy: { enabled: true, maxAgeDays: 30, remindBeforeDays: 7 },
  };
  let submitted: any;
  await page.route('**/api/vms/*/secrets*', (route) =>
    route.fulfill({ json: { items: [{ name: item.name, updatedAt: item.lastChangedAt }] } }),
  );
  await page.route('**/api/vms/*/secret-rotation*', (route) => {
    if (route.request().method() === 'PATCH') {
      submitted = route.request().postDataJSON();
      item.policy = submitted.policy;
    }
    return route.fulfill({ json: { items: [item] } });
  });
  await page.reload();
  await page.getByRole('tab', { name: '开发', exact: true }).click();
  await page.getByText('即将到期 · 已使用 25 天', { exact: true }).click();
  await page.getByLabel('轮换周期（天）').fill('60');
  await page.getByLabel('提前提醒（天）').fill('10');
  await page.getByRole('button', { name: '保存轮换策略' }).click();
  await expect
    .poll(() => submitted)
    .toEqual({ name: 'api-token', policy: { enabled: true, maxAgeDays: 60, remindBeforeDays: 10 } });
  await page.reload();
  await page.getByRole('tab', { name: '开发', exact: true }).click();
  await page.getByText('即将到期 · 已使用 25 天', { exact: true }).click();
  await expect(page.getByLabel('轮换周期（天）')).toHaveValue('60');
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: network profiles preserve DNS, NAT and Git authentication edits, then preview, apply and restore
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('tab', { name: '开发', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('network profiles preserve DNS, NAT and Git authentication edits, then preview, apply and restore', async ({
  page,
}) => {
  await app(page, ['network'], true);
  const config = {
    dnsServers: [],
    dnsDomains: [],
    dnssec: 'inherit',
    httpProxy: '',
    httpsProxy: '',
    noProxy: 'localhost,127.0.0.1,::1',
    npmRegistry: '',
    pipIndex: '',
    apkMirror: '',
    aptMirror: '',
    aptSecurityMirror: '',
  };
  let profiles: any[] = [],
    state: any = { config, changes: [], job: null },
    submitted: any;
  let forwards: any[] = [];
  await page.route('**/api/vms', (route) =>
    route.fulfill({ json: [{ ...vm, distro: 'ubuntu', forwards, status: 'running', poweredOn: true }] }),
  );
  await page.route('**/api/network-profiles*', (route) => {
    const method = route.request().method();
    if (method === 'POST') {
      const value = route.request().postDataJSON();
      profiles = [{ ...value, id: vm.id, updatedAt: new Date().toISOString() }];
      return route.fulfill({ json: profiles[0] });
    }
    if (method === 'DELETE') profiles = [];
    return route.fulfill({ json: profiles });
  });
  await page.route('**/api/vms/*/network*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { config: value.config, changes: [change], forwards: { bef… / route.fulfill({ json: state })`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { config: value.config, changes: [change], forwards: { bef… / route.fulfill({ json: state })`).
   * 验证场景 / Scenario: network profiles preserve DNS, NAT and Git authentication edits, then preview, apply and restore
   * 状态影响 / State effects: `submitted`, `forwards`, `state`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.request().postDataJSON`, `route.fulfill`.
   */
  (route) => {
    if (route.request().method() === 'POST') {
      const value = route.request().postDataJSON();
      submitted = value;
      const change = { path: '/etc/resolv.conf', before: 'nameserver 10.0.2.3', after: 'nameserver 1.1.1.1' };
      if (value.action === 'preview')
        return route.fulfill({
          json: {
            config: value.config,
            changes: [change],
            forwards: { before: [], after: value.config.forwards },
            token: 'reviewed',
          },
        });
      if (value.action === 'apply') {
        expect(value.token).toBe('reviewed');
        forwards = value.config.forwards;
        state = {
          config: value.config,
          changes: [change],
          forwards: { before: [], after: forwards },
          appliedAt: new Date().toISOString(),
        };
      }
      if (value.action === 'restore') {
        forwards = [];
        state = { config, changes: [], job: null };
      }
    }
    return route.fulfill({ json: state });
  });
  await page.reload();
  await page.getByRole('tab', { name: '开发', exact: true }).click();
  await page.getByLabel('DNS 地址（逗号分隔，留空沿用系统设置）').fill('1.1.1.1, 8.8.8.8');
  await page.getByLabel('私有 DNS 路由域名（逗号分隔）').fill('corp.example');
  await page.getByLabel('DNSSEC 策略').selectOption('yes');
  await page.getByText('项目依赖与 Git 认证预取', { exact: true }).click();
  await page.getByLabel('npm 认证预取', { exact: true }).check();
  await page.getByLabel('npm 下载端点', { exact: true }).fill('https://packages.example.com/npm/');
  await page.getByLabel('npm 下载凭证名称', { exact: true }).fill('npm-read');
  await page.getByLabel('pip 认证预取', { exact: true }).check();
  await page.getByLabel('pip 下载端点', { exact: true }).fill('https://packages.example.com/simple/');
  await page.getByLabel('pip 下载用户名', { exact: true }).fill('reader');
  await page.getByLabel('pip 下载凭证名称', { exact: true }).fill('pip-read');
  await page.getByLabel('git 认证预取', { exact: true }).check();
  await expect(page.getByRole('combobox', { name: 'git 下载认证方式', exact: true })).toHaveValue('basic');
  await page.getByLabel('git 下载端点', { exact: true }).fill('https://git.example.com/team/');
  await page.getByLabel('git 下载用户名', { exact: true }).fill('reader');
  await page.getByLabel('git 下载凭证名称', { exact: true }).fill('git-basic-read');
  await page.getByRole('combobox', { name: 'git 下载认证方式', exact: true }).selectOption('bearer');
  await expect(page.getByLabel('git 下载用户名', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('git 下载凭证名称', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('git 下载端点', { exact: true })).toHaveValue('https://git.example.com/team/');
  await page.getByLabel('git 下载凭证名称', { exact: true }).fill('git-read');
  await page.getByRole('button', { name: '添加映射到档案' }).click();
  await page.getByLabel('Windows 端口', { exact: true }).fill('8090');
  await page.getByLabel('Linux 端口', { exact: true }).fill('3000');
  await page.getByLabel('档案名称', { exact: true }).fill('开发网络');
  await page.getByRole('button', { name: '保存档案', exact: true }).click();
  await expect.poll(() => profiles[0]?.config.dnsServers).toEqual(['1.1.1.1', '8.8.8.8']);
  await expect.poll(() => profiles[0]?.config.dnsDomains).toEqual(['corp.example']);
  await expect.poll(() => profiles[0]?.config.dnssec).toBe('yes');
  await expect.poll(() => profiles[0]?.config.dependencyDownloads).toEqual({
    npm: { kind: 'bearer', endpoint: 'https://packages.example.com/npm/', tokenSecret: 'npm-read' },
    pip: { kind: 'basic', endpoint: 'https://packages.example.com/simple/', username: 'reader', passwordSecret: 'pip-read' },
    git: { kind: 'bearer', endpoint: 'https://git.example.com/team/', tokenSecret: 'git-read' },
  });
  await expect(page.getByLabel('加载已保存的档案')).toHaveValue(vm.id);
  await page.getByRole('button', { name: '预览修改' }).click();
  await expect(page.getByText('即将修改 1 个文件')).toBeVisible();
  await page.getByRole('button', { name: '应用以上修改' }).click();
  await expect.poll(() => submitted?.action).toBe('apply');
  expect(submitted.config.dependencyDownloads.git).toEqual({
    kind: 'bearer', endpoint: 'https://git.example.com/team/', tokenSecret: 'git-read',
  });
  await expect(page.getByText('配置已应用', { exact: true })).toBeVisible();
  expect(forwards[0]).toMatchObject({ host: 8090, guest: 3000 });
  await page.reload();
  await page.getByRole('tab', { name: '开发', exact: true }).click();
  await expect(page.getByLabel('DNS 地址（逗号分隔，留空沿用系统设置）')).toHaveValue('1.1.1.1, 8.8.8.8');
  await expect(page.getByLabel('私有 DNS 路由域名（逗号分隔）')).toHaveValue('corp.example');
  await expect(page.getByLabel('DNSSEC 策略')).toHaveValue('yes');
  await page.getByText('项目依赖与 Git 认证预取', { exact: true }).click();
  await expect(page.getByLabel('npm 下载凭证名称', { exact: true })).toHaveValue('npm-read');
  await expect(page.getByLabel('pip 下载凭证名称', { exact: true })).toHaveValue('pip-read');
  await expect(page.getByLabel('git 下载凭证名称', { exact: true })).toHaveValue('git-read');
  await expect(page.getByLabel('git 下载端点', { exact: true })).toBeDisabled();
  await expect(page.getByRole('combobox', { name: 'git 下载认证方式', exact: true })).toBeDisabled();
  await expect(page.getByLabel('npm 下载端点', { exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '恢复原配置' }).click();
  await expect(page.getByText('配置已应用', { exact: true })).not.toBeVisible();
  expect(forwards).toEqual([]);
  await page.getByLabel('加载已保存的档案').selectOption(vm.id);
  await expect(page.getByLabel('Windows 端口', { exact: true })).toHaveValue('8090');
  await page.getByRole('button', { name: '删除档案', exact: true }).click();
  await expect.poll(() => profiles.length).toBe(0);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: service tab saves, checks and removes a local HTTP ingress route
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('tab', { name: '服务', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('service tab saves, checks and removes a local HTTP ingress route', async ({ page }) => {
  await app(page, ['network'], true);
  const forwards = [{ name: 'Web', host: 8090, guest: 3000 }];
  let entries: any[] = [], submitted: any;
  let certificatePolicy = { autoRotate: true, renewBeforeDays: 30 };
  let certificate: any = null;
  let certificateAction: any;
  let aliasesEnabled = false, aliasAction: any;
  await page.route('**/api/vms', (route) => route.fulfill({
    json: [{ ...vm, forwards, status: 'running', poweredOn: true }],
  }));
  await page.route('**/api/vms/*/services', (route) => route.fulfill({
    json: { forwards: forwards.map((forward) => ({ ...forward, listening: true })), listening: [3000] },
  }));
  await page.route('**/api/ingress', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { entries, listenerErrors: {} } })`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { entries, listenerErrors: {} } })`).
   * 验证场景 / Scenario: service tab saves, checks and removes a local HTTP ingress route
   * 状态影响 / State effects: `submitted`, `entries`, `certificate`, `entries[0].health`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.request().postDataJSON`, `new Date().toISOString`.
   */
  (route) => {
    if (route.request().method() === 'POST') {
      submitted = route.request().postDataJSON();
      if (submitted.action === 'save') {
        const item = submitted.entry;
        entries = [{ ...item, id: item.id || vm.id, createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(), url: `${item.protocol}://${item.domainAlias ? ingressAlias(item.id || vm.id) : '127.0.0.1'}:${item.listenPort}${item.pathPrefix}`,
          health: { status: 'checking' } }];
        if (item.protocol === 'https') certificate = {
          pem: '-----BEGIN CERTIFICATE-----\nfixture\n-----END CERTIFICATE-----',
          fingerprint256: 'AA:BB', validFrom: new Date().toISOString(),
          validTo: new Date(Date.now() + 86400000).toISOString(), generatedAt: new Date().toISOString(),
        };
      } else if (submitted.action === 'check') {
        entries[0].health = { status: 'healthy', httpStatus: 200 };
      } else if (submitted.action === 'delete') entries = [];
    }
    return route.fulfill({ json: { entries, listenerErrors: {} } });
  });
  await page.route('**/api/ingress-certificate', (route) => {
    if (route.request().method() === 'POST') {
      certificateAction = route.request().postDataJSON();
      if (certificateAction.action === 'configure') certificatePolicy = certificateAction.policy;
      if (certificateAction.action === 'rotate') certificate = {
        pem: '-----BEGIN CERTIFICATE-----\nrotated\n-----END CERTIFICATE-----',
        fingerprint256: 'CC:DD', validFrom: new Date().toISOString(),
        validTo: new Date(Date.now() + 86400000).toISOString(), generatedAt: new Date().toISOString(),
      };
    }
    return route.fulfill({ json: { policy: certificatePolicy, certificate, nextRotationAt: null } });
  });
  await page.route('**/api/local-aliases', (route) => {
    if (route.request().method() === 'POST') {
      aliasAction = route.request().postDataJSON();
      if (aliasAction.action === 'set-enabled') aliasesEnabled = aliasAction.enabled;
    }
    const aliases = entries.filter((item) => item.domainAlias).map((item) => ingressAlias(item.id));
    return route.fulfill({ json: { enabled: aliasesEnabled, supported: true,
      aliases, installed: aliasesEnabled ? aliases : [], missing: [], stale: [] } });
  });
  await page.reload();
  await page.getByRole('tab', { name: '服务', exact: true }).click();
  const editor = page.locator('.feature-card').filter({ has: page.getByRole('heading', { name: '新建入口' }) });
  await editor.getByLabel('名称').fill('开发网站');
  await editor.getByLabel('入口端口').fill('8900');
  await editor.getByLabel('入口路径', { exact: true }).fill('/app');
  await editor.getByLabel('健康检查路径').fill('/health');
  await editor.getByLabel('转发前移除入口路径前缀').check();
  await editor.getByRole('button', { name: '保存入口' }).click();
  await expect.poll(() => submitted).toMatchObject({ action: 'save', entry: {
    name: '开发网站', listenPort: 8900, pathPrefix: '/app', upstreamPort: 8090,
    healthPath: '/health', stripPrefix: true,
  } });
  await expect(page.getByRole('link', { name: /127\.0\.0\.1:8900\/app/ })).toBeVisible();
  await page.getByRole('button', { name: '检查', exact: true }).click();
  await expect(page.getByText(/健康：正常/)).toBeVisible();
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  await expect(page.getByRole('heading', { name: '编辑入口' })).toBeVisible();
  await page.getByRole('button', { name: '删除入口 开发网站' }).click();
  await expect.poll(() => entries.length).toBe(0);
  await editor.getByLabel('名称').fill('加密网站');
  await editor.getByLabel('入口端口').fill('8901');
  await editor.getByLabel('协议').selectOption('https');
  await editor.getByRole('button', { name: '保存入口' }).click();
  await expect.poll(() => submitted).toMatchObject({ action: 'save', entry: {
    name: '加密网站', protocol: 'https', listenPort: 8901,
  } });
  await expect(page.getByRole('link', { name: /https:\/\/127\.0\.0\.1:8901/ })).toBeVisible();
  const certCard = page.locator('.feature-card').filter({ has: page.getByRole('heading', { name: '本机 HTTPS 证书' }) });
  await expect(certCard.getByText(/SHA-256 指纹/)).toBeVisible();
  await certCard.getByLabel('自动轮换').uncheck();
  await certCard.getByLabel('到期前轮换（天）').fill('14');
  await certCard.getByRole('button', { name: '保存证书策略' }).click();
  await expect.poll(() => certificatePolicy).toEqual({ autoRotate: false, renewBeforeDays: 14 });
  await certCard.getByRole('button', { name: '立即轮换' }).click();
  await expect.poll(() => certificateAction).toMatchObject({ action: 'rotate' });
  await expect(certCard.getByText('CC:DD')).toBeVisible();
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  const aliasEditor = page.locator('.feature-card').filter({ has: page.getByRole('heading', { name: '编辑入口' }) });
  await aliasEditor.getByLabel('为此入口生成 .localhost 本地域名').check();
  await aliasEditor.getByRole('button', { name: '保存入口' }).click();
  await expect.poll(() => submitted).toMatchObject({ action: 'save', entry: { domainAlias: true } });
  await expect(page.getByRole('link', { name: /\.sakura\.localhost:8901/ })).toBeVisible();
  const systemAliasCard = page.locator('.feature-card').filter({
    has: page.getByRole('heading', { name: 'Windows 系统域名解析' }),
  });
  await systemAliasCard.getByRole('button', { name: '启用系统解析' }).click();
  await expect.poll(() => aliasAction).toEqual({ action: 'set-enabled', enabled: true });
  await expect(systemAliasCard.getByText(/已安装 1 个/)).toBeVisible();
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  const mtlsEditor = page.locator('.feature-card').filter({ has: page.getByRole('heading', { name: '编辑入口' }) });
  await mtlsEditor.getByLabel('要求客户端证书（mTLS）').check();
  await mtlsEditor.getByLabel('当前客户端证书（PEM）').fill('-----BEGIN CERTIFICATE-----\ncurrent\n-----END CERTIFICATE-----');
  await mtlsEditor.getByLabel('替换客户端证书（PEM，可选）').fill('-----BEGIN CERTIFICATE-----\nreplacement\n-----END CERTIFICATE-----');
  await mtlsEditor.getByLabel('切换时间').fill('2030-01-02T03:04');
  await mtlsEditor.getByRole('button', { name: '保存入口' }).click();
  await expect.poll(() => submitted).toMatchObject({ action: 'save', entry: {
    clientAuth: {
      currentPem: '-----BEGIN CERTIFICATE-----\ncurrent\n-----END CERTIFICATE-----',
      replacementPem: '-----BEGIN CERTIFICATE-----\nreplacement\n-----END CERTIFICATE-----',
      rotateAt: expect.any(String),
    },
  } });
  await expect(page.getByText('mTLS 客户端证书已启用')).toBeVisible();
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: backup policies enable block deduplication and show how each backup is stored
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('tab', { name: '快照', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('backup policies enable block deduplication and show how each backup is stored', async ({ page }) => {
  await app(page, ['snapshots', 'backups', 'transfers', 'secrets'], true);
  let policy: any = { enabled: false, intervalHours: 24, keep: 7, maxGiB: 32 };
  await page.route('**/api/vms/*/backups*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { policy, bytes: 4096, items: [ { id: 'backup', storage: '…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { policy, bytes: 4096, items: [ { id: 'backup', storage: '…`).
   * 验证场景 / Scenario: backup policies enable block deduplication and show how each backup is stored
   * 状态影响 / State effects: `policy`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.request().postDataJSON`, `route.fulfill`.
   */
  (route) => {
    if (route.request().method() === 'PUT') policy = route.request().postDataJSON();
    return route.fulfill({
      json: {
        policy,
        bytes: 4096,
        items: [
          {
            id: 'backup',
            storage: 'blocks',
            bytes: 4096,
            createdAt: new Date().toISOString(),
            verifiedAt: new Date().toISOString(),
          },
        ],
      },
    });
  });
  await page.reload();
  await page.getByRole('tab', { name: '快照', exact: true }).click();
  await page.getByLabel('本机备份使用全局内容块去重').check();
  await page.getByRole('button', { name: '保存策略', exact: true }).click();
  await expect.poll(() => policy.deduplicate).toBe(true);
  await expect(page.getByText(/内容块去重 ·/)).toBeVisible();
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: disk maintenance saves a schedule and only offers TRIM while running
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('tab', { name: '维护', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('disk maintenance saves a schedule and only offers TRIM while running', async ({ page }) => {
  await app(page, ['maintenance'], true);
  let policy: any = { enabled: false, mode: 'both', compress: true, intervalHours: 168 },
    requested: any;
  let cleanupResponse: 'valid' | 'invalid' | 'unavailable' = 'valid';
  await page.route('**/api/cleanup', (route) => {
    if (cleanupResponse === 'invalid') return route.fulfill({ json: {} });
    if (cleanupResponse === 'unavailable') return route.fulfill({ status: 503, json: { error: '清理来源暂不可用' } });
    return route.fulfill({ json: { providers: [
      { id: 'backup-blocks', label: '未引用备份块', description: '完整核验备份引用后回收孤儿块。' },
      { id: 'job-logs', label: '已完成任务日志', description: '按现有保留期限和容量清理成功任务的日志正文。' },
    ] } });
  });
  await page.route('**/api/storage', (route) =>
    route.fulfill({
      json: {
        total: 10000,
        available: 5000,
        backupBytes: 0,
        images: [],
        machines: [],
        warning: '',
      },
    }),
  );
  await page.route('**/api/vms/*/diagnostics', (route) =>
    route.fulfill({ json: { report: null, job: null } }),
  );
  await page.route('**/api/vms/*/disk-maintenance', (route) => {
    if (route.request().method() === 'PUT') policy = route.request().postDataJSON();
    if (route.request().method() === 'POST') requested = route.request().postDataJSON();
    return route.fulfill({ json: { policy, attempts: {}, successes: {}, maintenance: false } });
  });
  await page.reload();
  await page.getByRole('tab', { name: '维护', exact: true }).click();
  await expect(page.getByRole('button', { name: '立即执行 TRIM', exact: true })).toBeDisabled();
  await page.getByLabel('启用定期磁盘维护').check();
  await page.getByLabel('磁盘维护间隔（小时）').fill('24');
  await page.getByLabel('自动维护操作').selectOption('compact');
  await page.getByRole('button', { name: '保存磁盘维护策略', exact: true }).click();
  await expect
    .poll(() => policy)
    .toEqual({ enabled: true, mode: 'compact', compress: true, intervalHours: 24 });
  cleanupResponse = 'invalid';
  await page.reload();
  await page.getByRole('tab', { name: '维护', exact: true }).click();
  await expect(page.getByText('清理来源响应无效，请刷新后重试。', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '立即执行 TRIM', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: '整理未使用空间', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: '保存磁盘维护策略', exact: true })).toBeEnabled();
  cleanupResponse = 'valid';
  await page.route('**/api/vms', (route) =>
    route.fulfill({ json: [{ ...vm, status: 'running', poweredOn: true }] }),
  );
  await page.reload();
  await page.getByRole('tab', { name: '维护', exact: true }).click();
  await expect(page.getByRole('button', { name: '整理未使用空间', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '立即执行 TRIM', exact: true }).click();
  await expect.poll(() => requested).toEqual({ mode: 'trim' });
  cleanupResponse = 'unavailable'; requested = undefined;
  await page.reload();
  await page.getByRole('tab', { name: '维护', exact: true }).click();
  await expect(page.getByText('清理来源暂不可用', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '整理未使用空间', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '立即执行 TRIM', exact: true }).click();
  await expect.poll(() => requested).toEqual({ mode: 'trim' });
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: resource history exports samples and the notification center acknowledges persisted events
 * 协作入口 / Collaborators: `page.addInitScript`, `app`, `new Date().toISOString`, `page.route`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('resource history exports samples and the notification center acknowledges persisted events', async ({
  page,
}) => {
  await page.addInitScript(/**
   * 中文功能：改变测试状态或保存受控输入，为后续调用和故障分支安排条件。
   * English: Change test state or save controlled input to arrange conditions for later calls and fault branches.
   * 输入 / Inputs: 无 / none。
   * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
   * Result: No explicit result value; callers observe completion, state changes or an exception.
   * 验证场景 / Scenario: resource history exports samples and the notification center acknowledges persisted events
   * 状态影响 / State effects: `(window as any).notifications`, `(window as any).Notification`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   */
  () => {
    (window as any).notifications = [];
    (window as any).Notification = class {
      static permission = 'default';
      /**
       * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
       * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
       * 输入 / Inputs: 无 / none。
       * 结果：返回分支计算值（`'granted'`），以 Promise 交付。
       * Result: Return the branch-computed value (`'granted'`) through a Promise.
       * 验证场景 / Scenario: resource history exports samples and the notification center acknowledges persisted events
       * 状态影响 / State effects: `this.permission`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
       */
      static async requestPermission() {
        this.permission = 'granted';
        return 'granted';
      }
      /**
       * 中文功能：初始化测试夹具实例并保存构造输入，后续方法复用该实例状态。
       * English: Initialize a test-fixture instance and retain constructor inputs for subsequent stateful methods.
       * 输入 / Inputs: title: string; options: unknown。
       * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
       * Result: No explicit result value; callers observe completion, state changes or an exception.
       * 验证场景 / Scenario: resource history exports samples and the notification center acknowledges persisted events
       * 协作入口 / Collaborators: `(window as any).notifications.push`.
       */
      constructor(title: string, options: unknown) {
        (window as any).notifications.push({ title, options });
      }
    };
  });
  await app(page, ['projects', 'automation', 'automation-scheduler'], true);
  const events = [
    {
      id: 'backup-alert',
      kind: 'backup',
      message: '备份任务失败：创建备份',
      createdAt: new Date().toISOString(),
      acknowledged: false,
    },
  ];
  let acknowledged: string | undefined;
  await page.route('**/api/vms/*/advanced*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { settings: { schedule: { enabled: false, idleMinutes: 0, …`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { settings: { schedule: { enabled: false, idleMinutes: 0, …`).
   * 验证场景 / Scenario: resource history exports samples and the notification center acknowledges persisted events
   * 状态影响 / State effects: `acknowledged`, `events.find((event) => event.id === acknowledged)!.acknowledged`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.request().postDataJSON`, `events.find`.
   */
  (route) => {
    if (route.request().method() === 'POST') {
      acknowledged = route.request().postDataJSON().id;
      events.find((event) => event.id === acknowledged)!.acknowledged = true;
    }
    return route.fulfill({
      json: {
        settings: {
          schedule: { enabled: false, idleMinutes: 0, idleAction: 'stop' },
          alerts: {
            enabled: true,
            cpuPercent: 90,
            memoryPercent: 90,
            diskPercent: 90,
            cooldownMinutes: 30,
            taskFailures: true,
            serviceFailures: true,
          },
        },
        features: [],
        presets: {},
        events,
        history: [
          {
            sampledAt: new Date().toISOString(),
            cpuPercent: 25,
            memoryUsed: 512,
            memoryTotal: 1024,
            diskUsed: 2048,
            diskTotal: 4096,
            networkReceiveBytesPerSecond: 1024,
            networkTransmitBytesPerSecond: 2048,
          },
        ],
      },
    });
  });
  await page.getByRole('button', { name: '能力中心', exact: true }).click();
  await page.getByLabel('趋势指标').selectOption('receive');
  await expect(page.getByRole('img', { name: '网络接收速率历史趋势' })).toBeVisible();
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出指标 CSV', exact: true }).click();
  expect((await downloaded).suggestedFilename()).toBe('sakura-metrics.csv');
  const center = page.getByRole('region', { name: '通知中心', exact: true });
  await center.getByRole('button', { name: '启用浏览器告警通知', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).notifications.length)).toBe(0);
  await center.getByRole('button', { name: '确认告警：备份任务失败：创建备份', exact: true }).click();
  await expect.poll(() => acknowledged).toBe('backup-alert');
  await expect(center.getByText('没有符合条件的告警。')).toBeVisible();
  await center.getByLabel('仅显示未确认告警').uncheck();
  await expect(center.getByText('已确认', { exact: true })).toBeVisible();
  events.unshift({
    id: 'new-alert',
    kind: 'backup',
    message: '新的备份任务失败',
    createdAt: new Date().toISOString(),
    acknowledged: false,
  });
  await expect
    .poll(() => page.evaluate(() => (window as any).notifications.length), { timeout: 10000 })
    .toBe(1);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: guest memory reclaim saves a minimum and shows the latest balloon decision
 * 协作入口 / Collaborators: `app`, `page.route`, `page.getByRole('button', { name: '能力中心', exact: true }).click`, `page.getByRole`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('guest memory reclaim saves a minimum and shows the latest balloon decision', async ({ page }) => {
  await app(page, ['projects', 'automation'], true);
  await page.route('**/api/vms/*/advanced*', (route) => route.fulfill({ json: {
    settings: { schedule: { enabled: false, idleMinutes: 0, idleAction: 'stop' },
      alerts: { enabled: false, cpuPercent: 90, memoryPercent: 90, diskPercent: 90,
        cooldownMinutes: 30, taskFailures: false, serviceFailures: false } },
    features: [], presets: {}, events: [], history: [],
  } }));
  let policy = { enabled: false, minMiB: 256 };
  let sample = false;
  await page.route('**/api/vms/*/memory-reclaim*', (route) => {
    if (route.request().method() === 'POST') {
      const input = route.request().postDataJSON();
      if (input.operation === 'configure') policy = input.policy;
      if (input.operation === 'sample') sample = true;
    }
    return route.fulfill({ json: { policy, effectiveMinMiB: 256,
      currentTargetMiB: sample ? 448 : 512,
      observation: sample ? { at: new Date().toISOString(), totalMiB: 512,
        availableMiB: 350, targetMiB: 448, decision: 'shrink',
        reason: '客户机连续三次可用内存超过 55%，回收至多 64 MiB' } : null } });
  });
  await page.getByRole('button', { name: '能力中心', exact: true }).click();
  const panel = page.getByRole('region', { name: '自动内存回收' });
  await panel.getByRole('checkbox', { name: '启用自动内存回收' }).check();
  await panel.getByRole('spinbutton', { name: '最低内存目标（MiB）' }).fill('384');
  await panel.getByRole('button', { name: '保存回收策略' }).click();
  await expect.poll(() => policy).toEqual({ enabled: true, minMiB: 384 });
  await page.route('**/api/vms', (route) => route.fulfill({ json: [{ ...vm,
    status: 'running', poweredOn: true }] }));
  await page.reload();
  await page.getByRole('button', { name: '能力中心', exact: true }).click();
  await panel.getByRole('button', { name: '立即采样' }).click();
  await expect(panel.getByText(/可用 350 \/ 512 MiB/)).toBeVisible();
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: host directory mount saves path and read-only policy, then mounts and unmounts
 * 状态影响 / State effects: `running`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
 * 协作入口 / Collaborators: `app`, `page.route`, `page.getByRole('button', { name: '能力中心', exact: true }).click`, `page.getByRole`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('host directory mount saves path and read-only policy, then mounts and unmounts', async ({ page }) => {
  await app(page, ['projects', 'automation'], true);
  await page.route('**/api/vms/*/advanced*', (route) => route.fulfill({ json: {
    settings: { schedule: { enabled: false, idleMinutes: 0, idleAction: 'stop' },
      alerts: { enabled: false, cpuPercent: 90, memoryPercent: 90, diskPercent: 90,
        cooldownMinutes: 30, taskFailures: false, serviceFailures: false } },
    features: [], presets: {}, events: [], history: [],
  } }));
  let policy = { enabled: false, hostPath: '', readOnly: true };
  let running = false;
  let mounted = false;
  await page.route('**/api/vms/*/host-mount*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { policy, guestPath: '/mnt/sakura-host', running, mounted,…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { policy, guestPath: '/mnt/sakura-host', running, mounted,…`).
   * 验证场景 / Scenario: host directory mount saves path and read-only policy, then mounts and unmounts
   * 状态影响 / State effects: `policy`, `mounted`, `policy.enabled`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.request().postDataJSON`, `route.fulfill`.
   */
  (route) => {
    if (route.request().method() === 'POST') {
      const input = route.request().postDataJSON();
      if (input.operation === 'configure') {
        policy = input.policy;
        mounted = policy.enabled && running;
      }
      if (input.operation === 'mount') mounted = true;
      if (input.operation === 'unmount') {
        mounted = false;
        policy.enabled = false;
      }
    }
    return route.fulfill({ json: { policy, guestPath: '/mnt/sakura-host',
      running, mounted, observation: null } });
  });
  await page.getByRole('button', { name: '能力中心', exact: true }).click();
  const panel = page.getByRole('region', { name: '宿主目录挂载' });
  await panel.getByRole('checkbox', { name: '启用宿主目录挂载' }).check();
  await panel.getByRole('textbox', { name: 'Windows 目录绝对路径' }).fill('C:\\Users\\me\\Projects');
  await panel.getByRole('button', { name: '保存挂载策略' }).click();
  await expect.poll(() => policy).toEqual({ enabled: true,
    hostPath: 'C:\\Users\\me\\Projects', readOnly: true });
  await expect(panel.getByText(/等待实例运行或挂载重试/)).toBeVisible();
  running = true;
  await page.route('**/api/vms', (route) => route.fulfill({ json: [{ ...vm,
    status: 'running', poweredOn: true }] }));
  await page.reload();
  await page.getByRole('button', { name: '能力中心', exact: true }).click();
  await panel.getByRole('button', { name: '立即挂载' }).click();
  await expect(panel.getByText(/^已挂载 ·/)).toBeVisible();
  await panel.getByRole('button', { name: '卸载并停用' }).click();
  await expect.poll(() => policy.enabled).toBe(false);
  await expect(panel.getByText(/未启用/)).toBeVisible();
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: Virtio-FS card saves a stopped-instance policy and controls the mounted guest share
 * 状态影响 / State effects: `running`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
 * 协作入口 / Collaborators: `app`, `page.route`, `page.getByRole('button', { name: '能力中心', exact: true }).click`, `page.getByRole`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('Virtio-FS card saves a stopped-instance policy and controls the mounted guest share', async ({ page }) => {
  await app(page, ['projects', 'automation'], true);
  await page.route('**/api/vms/*/advanced*', (route) => route.fulfill({ json: {
    settings: { schedule: { enabled: false, idleMinutes: 0, idleAction: 'stop' },
      alerts: { enabled: false, cpuPercent: 90, memoryPercent: 90, diskPercent: 90,
        cooldownMinutes: 30, taskFailures: false, serviceFailures: false } },
    features: [], presets: {}, events: [], history: [],
  } }));
  let policy = { enabled: false, hostPath: '', readOnly: true };
  let running = false, mounted = false;
  await page.route('**/api/vms/*/virtio-fs*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { policy, guestPath: '/mnt/sakura-virtiofs', stopped: !run…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { policy, guestPath: '/mnt/sakura-virtiofs', stopped: !run…`).
   * 验证场景 / Scenario: Virtio-FS card saves a stopped-instance policy and controls the mounted guest share
   * 状态影响 / State effects: `policy`, `mounted`, `policy.enabled`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.request().postDataJSON`, `route.fulfill`.
   */
  (route) => {
    if (route.request().method() === 'POST') {
      const input = route.request().postDataJSON();
      if (input.operation === 'configure') policy = input.policy;
      if (input.operation === 'mount') mounted = true;
      if (input.operation === 'unmount') {
        mounted = false;
        policy.enabled = false;
      }
    }
    return route.fulfill({ json: { policy, guestPath: '/mnt/sakura-virtiofs',
      stopped: !running, running, attached: running && policy.enabled,
      mounted, observation: null } });
  });
  await page.getByRole('button', { name: '能力中心', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Virtio-FS 共享目录' });
  await panel.getByRole('checkbox', { name: '启用 Virtio-FS' }).check();
  await panel.getByRole('textbox', { name: 'Linux 宿主目录绝对路径' }).fill('/home/me/projects');
  await panel.getByRole('button', { name: '保存策略' }).click();
  await expect.poll(() => policy).toEqual({ enabled: true,
    hostPath: '/home/me/projects', readOnly: true });
  running = true;
  await page.route('**/api/vms', (route) => route.fulfill({ json: [{ ...vm,
    status: 'running', poweredOn: true }] }));
  await page.reload();
  await page.getByRole('button', { name: '能力中心', exact: true }).click();
  await panel.getByRole('button', { name: '立即挂载' }).click();
  await expect(panel.getByText(/^已挂载 ·/)).toBeVisible();
  await panel.getByRole('button', { name: '卸载并停用' }).click();
  await expect.poll(() => policy.enabled).toBe(false);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: TPM and Secure Boot card saves policy and shows verified guest evidence
 * 状态影响 / State effects: `running`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
 * 协作入口 / Collaborators: `app`, `page.route`, `page.getByRole('button', { name: '能力中心', exact: true }).click`, `page.getByRole`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('TPM and Secure Boot card saves policy and shows verified guest evidence', async ({ page }) => {
  await app(page, ['projects', 'automation'], true);
  await page.route('**/api/vms/*/advanced*', (route) => route.fulfill({ json: {
    settings: { schedule: { enabled: false, idleMinutes: 0, idleAction: 'stop' },
      alerts: { enabled: false, cpuPercent: 90, memoryPercent: 90, diskPercent: 90,
        cooldownMinutes: 30, taskFailures: false, serviceFailures: false } },
    features: [], presets: {}, events: [], history: [],
  } }));
  let enabled = false, running = false;
  await page.route('**/api/vms/*/trusted-boot*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { ready: true, reason: null, guest: { efi: true, secureBoo… / route.fulfill({ json: { policy: { enabled }, stopped: !running, attached: runnin…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { ready: true, reason: null, guest: { efi: true, secureBoo… / route.fulfill({ json: { policy: { enabled }, stopped: !running, attached: runnin…`).
   * 验证场景 / Scenario: TPM and Secure Boot card saves policy and shows verified guest evidence
   * 状态影响 / State effects: `enabled`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.request().postDataJSON`, `route.fulfill`.
   */
  (route) => {
    if (route.request().method() === 'POST') {
      const input = route.request().postDataJSON();
      if (input.operation === 'configure') enabled = input.policy.enabled;
      if (input.operation === 'check') return route.fulfill({ json: {
        ready: true, reason: null,
        guest: { efi: true, secureBootEnabled: true,
          setupMode: false, tpmDevicePresent: true },
      } });
    }
    return route.fulfill({ json: { policy: { enabled },
      stopped: !running, attached: running && enabled } });
  });
  await page.getByRole('button', { name: '能力中心', exact: true }).click();
  const panel = page.getByRole('region', { name: 'TPM 与安全启动' });
  await panel.getByRole('checkbox', { name: '启用 TPM 与安全启动' }).check();
  await panel.getByRole('button', { name: '保存策略' }).click();
  await expect.poll(() => enabled).toBe(true);
  running = true;
  await page.route('**/api/vms', (route) => route.fulfill({ json: [{ ...vm,
    status: 'running', poweredOn: true }] }));
  await page.reload();
  await page.getByRole('button', { name: '能力中心', exact: true }).click();
  await panel.getByRole('button', { name: '检查客户机状态' }).click();
  await expect(panel.getByText('客户机已启用安全启动并识别 TPM')).toBeVisible();
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: package workbench lists packages and requires a reviewed plan before applying
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('button', { name: '能力中心', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('package workbench lists packages and requires a reviewed plan before applying', async ({ page }) => {
  await app(page, ['projects', 'automation'], true);
  await page.route('**/api/vms', (route) => route.fulfill({ json: [{ ...vm,
    status: 'running', poweredOn: true }] }));
  await page.route('**/api/vms/*/advanced*', (route) => route.fulfill({ json: {
    settings: { schedule: { enabled: false, idleMinutes: 0, idleAction: 'stop' },
      alerts: { enabled: false, cpuPercent: 90, memoryPercent: 90, diskPercent: 90,
        cooldownMinutes: 30, taskFailures: false, serviceFailures: false } },
    features: [], presets: {}, events: [], history: [],
  } }));
  const actions: unknown[] = [];
  await page.route('**/api/vms/*/packages*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { token: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa', expiresAt… / route.fulfill({ json: { job: { status: 'running', log: '' } } })`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { token: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa', expiresAt… / route.fulfill({ json: { job: { status: 'running', log: '' } } })`).
   * 验证场景 / Scenario: package workbench lists packages and requires a reviewed plan before applying
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.request().postDataJSON`, `actions.push`.
   */
  (route) => {
    if (route.request().method() === 'POST') {
      const input = route.request().postDataJSON();
      actions.push(input);
      if (input.operation === 'preview') return route.fulfill({ json: {
        token: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
        expiresAt: Date.now() + 300_000, change: input.change,
        name: input.name || null, plan: '(1/1) Installing jq (1.8.2-r0)',
      } });
      return route.fulfill({ json: { job: { status: 'running', log: '' } } });
    }
    const parameters = new URL(route.request().url()).searchParams;
    const mode = parameters.get('mode');
    const items = mode === 'search'
      ? [{ name: 'jq', version: '1.8.2-r0', description: 'JSON processor' }]
      : mode === 'updates'
        ? [{ name: 'alpine-base', version: '3.23.6-r0',
          installedVersion: '3.23.4-r0', availableVersion: '3.23.6-r0' }]
        : [{ name: 'openssh', version: '10.2_p1-r0', installedVersion: '10.2_p1-r0' }];
    return route.fulfill({ json: { vmId: vm.id, mode, query: parameters.get('query') || '',
      manager: 'apk', items, total: items.length, page: 1, hasMore: false } });
  });
  await page.reload();
  await page.getByRole('button', { name: '能力中心', exact: true }).click();
  const panel = page.getByRole('region', { name: '发行版包管理器' });
  await expect(panel.getByText('openssh', { exact: true })).toBeVisible();
  await panel.getByRole('combobox', { name: '视图' }).selectOption('search');
  await panel.getByRole('textbox', { name: '筛选或搜索' }).fill('jq');
  await panel.getByRole('button', { name: '查询软件包' }).click();
  await expect(panel.getByText('JSON processor')).toBeVisible();
  await panel.getByRole('button', { name: '安装', exact: true }).click();
  const preview = panel.getByRole('region', { name: '软件包变更预览' });
  await expect(preview.getByLabel('软件包模拟计划')).toContainText('Installing jq');
  expect(actions).toHaveLength(1);
  await preview.getByRole('button', { name: '确认执行此计划' }).click();
  await expect.poll(() => actions.length).toBe(2);
  expect(actions[1]).toEqual({ operation: 'apply', token: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa' });
  await panel.getByRole('combobox', { name: '视图' }).selectOption('updates');
  await expect(panel.getByText('3.23.4-r0 → 3.23.6-r0')).toBeVisible();
  await panel.getByRole('button', { name: '预览全部升级' }).click();
  expect(actions).toContainEqual({ operation: 'preview', change: 'upgrade-all' });
});

/**
 * 中文功能：装配本组用例的受控依赖和可观察状态，返回用例需要的操作入口。
 * English: Assemble controlled dependencies and observable state for this suite, returning the operations used by its cases.
 * 输入 / Inputs: page: Page; active: string[] = []; withVm = false。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 协作入口 / Collaborators: `page.route`, `page.goto`.
 */
async function app(page: Page, active: string[] = [], withVm = false) {
  await page.route('**/api/**', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { enabled: false, session: { configured: false, enabled: f… / route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringi…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { enabled: false, session: { configured: false, enabled: f… / route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringi…`).
   * 协作入口 / Collaborators: `route.request().url`, `route.request`, `route.fulfill`, `emptySelection`.
   */
  (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/access/status') return route.fulfill({ json: { enabled: false,
      session: { configured: false, enabled: false, locked: false, idleMinutes: 15,
        retryAfterSeconds: 0 } } });
    const data =
      path === '/api/bootstrap'
        ? { token: 'test-token' }
        : path === '/api/vms'
          ? withVm
            ? [vm]
            : []
          : path === '/api/system'
            ? {
                plugins: active,
                version: 'test',
                engine: 'test',
                posixloom: 'test',
                nativeHost: true,
                hostname: 'localhost',
                platform: 'test',
                hostCpus: 4,
                hostMemoryMiB: 4096,
                freeMemoryMiB: 2048,
                controllerMemoryMiB: 256,
                imageReady: true,
                imageBytes: 1,
              }
            : path === '/api/plugins'
              ? {
                  selection: emptySelection(),
                  active,
                  planned: active,
                  reasons: {},
                  migrations: [],
                  restartRequired: false,
                  errors: {},
                  lifecycle: {},
                  plugins: PLUGINS,
                  packs: PLUGIN_PACKS,
                }
              : path === '/api/golden-images'
                ? {
                    templates: [],
                    issues: [],
                    limits: { count: 16, bytes: 128 * 1024 ** 3, imageBytes: 32 * 1024 ** 3 },
                    job: null,
                  }
                : path === '/api/signed-bundles'
                  ? { revision: 0, requireTrustedOnImport: false, localKey: null, trustedKeys: [] }
                  : path.endsWith('/rescue') ||
                      path.endsWith('/backup-recovery') ||
                      path.endsWith('/snapshot-diff')
                    ? { runs: [] }
                    : path.endsWith('/projects')
                      ? { active: 'default', projects: [{ id: 'default', name: '默认项目' }] }
                      : path.endsWith('/commands')
                        ? { projectId: 'default', presets: [], job: null }
                        : {};
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
  });
  await page.goto('/');
}

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: runtime versions remain read-only until an explicit probe and mark saved selections stale on mobile
 * 协作入口 / Collaborators: `page.on`, `app`, `page.route`, `page.reload`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('runtime versions remain read-only until an explicit probe and mark saved selections stale on mobile', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await app(page, ['projects', 'runtimes'], true);
  await page.route('**/api/vms', route => route.fulfill({ json: [{ ...vm, status: 'running', poweredOn: true }] }));
  const submitted: unknown[] = [];
  let reads = 0;
  let view = {
    selected: { node: '22.12.0' }, declared: {} as Record<string, string>, actual: {} as Record<string, string>,
    mismatches: [] as string[], job: null,
    probe: { state: 'unprobed', checkedAt: null as string | null,
      configVersion: null as string | null, bootId: null as string | null },
  };
  await page.route('**/api/vms/*/runtimes**', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: view })`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: view })`).
   * 验证场景 / Scenario: runtime versions remain read-only until an explicit probe and mark saved selections stale on mobile
   * 状态影响 / State effects: `view`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `expect(new URL(route.request().url()).searchParams.get('project')).toBe`, `expect`, `new URL(route.request().url()).searchParams.get`, `route.request().url`.
   */
  route => {
    expect(new URL(route.request().url()).searchParams.get('project')).toBe('default');
    if (route.request().method() === 'GET') { reads++; return route.fulfill({ json: view }); }
    const input = route.request().postDataJSON(); submitted.push(input);
    if (input.action === 'probe') {
      view = { ...view, declared: { node: '22' }, actual: { node: '22.13.0', python: '3.12.0' },
        mismatches: ['node'], probe: { state: 'cached', checkedAt: '2026-10-01T08:00:00Z',
          configVersion: 'a'.repeat(64), bootId: 'ce2ca60c-a1b8-465d-a5f4-10198572fc0e' } };
    } else if (input.node) {
      expect(input).toEqual({ action: 'select', node: '23.5.1' });
      view = { ...view, selected: { node: input.node }, probe: { ...view.probe, state: 'stale' } };
    } else {
      expect(input).toEqual({ action: 'select' });
      view = { ...view, selected: { node: '' }, declared: {}, mismatches: [],
        probe: { ...view.probe, state: 'cached' } };
    }
    return route.fulfill({ json: view });
  });
  await page.reload(); await page.getByRole('tab', { name: '开发', exact: true }).click();
  await expect(page.getByText('尚未探测，请点击“探测项目版本”。', { exact: true })).toBeVisible();
  await expect(page.getByText('最近探测版本匹配', { exact: true })).toHaveCount(0);
  expect(submitted).toEqual([]); const firstReads = reads;
  await page.reload();
  await expect(page.getByRole('button', { name: '探测项目版本', exact: true })).toBeEnabled();
  expect(reads).toBeGreaterThan(firstReads); expect(submitted).toEqual([]);
  await page.getByRole('button', { name: '探测项目版本', exact: true }).click();
  await expect(page.getByText('最近探测版本不匹配：node', { exact: true })).toBeVisible();
  expect(submitted).toEqual([{ action: 'probe' }]);
  await page.getByPlaceholder('22.12.0', { exact: true }).fill('23.5.1');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '应用到项目', exact: true }).click();
  await expect(page.getByText('最近采样已过期，请重新探测。', { exact: true })).toBeVisible();
  await expect(page.getByText('项目选择：Node 23.5.1', { exact: false })).toBeVisible();
  await expect(page.getByText('最近探测版本不匹配：node', { exact: true })).toHaveCount(0);
  expect(submitted).toEqual([{ action: 'probe' }, { action: 'select', node: '23.5.1' }]);
  expect(errors).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: 'artifacts/runtime-cached-stale-mobile.png', fullPage: true });
  await page.getByRole('button', { name: '清除版本选择', exact: true }).click();
  await expect(page.getByText('最近探测未发现版本要求。', { exact: true })).toBeVisible();
  await expect(page.getByText('最近探测版本匹配', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '清除版本选择', exact: true })).toBeDisabled();
  expect(submitted).toHaveLength(3); expect(submitted[2]).toEqual({ action: 'select' });
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: runtime probe cleanup failures preserve the chosen version and allow an explicit retry
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('tab', { name: '开发', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('runtime probe cleanup failures preserve the chosen version and allow an explicit retry', async ({ page }) => {
  await app(page, ['projects', 'runtimes'], true);
  await page.route('**/api/vms', route => route.fulfill({ json: [{ ...vm, status: 'running', poweredOn: true }] }));
  let attempts = 0;
  const view = {
    selected: { node: '22.12.0' }, declared: {}, actual: {} as Record<string, string>, mismatches: [], job: null,
    probe: { state: 'unprobed', checkedAt: null as string | null,
      configVersion: null as string | null, bootId: null as string | null },
  };
  await page.route('**/api/vms/*/runtimes**', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: view }) / route.fulfill({ status: 503, json: { error: '项目运行清理未确认，原票据继续保留', code: 'PROJECT_…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: view }) / route.fulfill({ status: 503, json: { error: '项目运行清理未确认，原票据继续保留', code: 'PROJECT_…`).
   * 验证场景 / Scenario: runtime probe cleanup failures preserve the chosen version and allow an explicit retry
   * 状态影响 / State effects: `view.probe.state`, `view.probe`, `view.actual`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.fulfill`, `expect(route.request().postDataJSON()).toEqual`.
   */
  route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: view });
    expect(route.request().postDataJSON()).toEqual({ action: 'probe' });
    if (++attempts === 1) {
      view.probe.state = 'failed';
      return route.fulfill({ status: 503, json: {
        error: '项目运行清理未确认，原票据继续保留', code: 'PROJECT_IDENTITY_CLEANUP_FAILED',
      } });
    }
    view.probe = { state: 'cached', checkedAt: '2026-10-01T08:00:00Z',
      configVersion: 'b'.repeat(64), bootId: 'ce2ca60c-a1b8-465d-a5f4-10198572fc0e' };
    view.actual = { node: '22.12.0', python: '3.12.0' };
    return route.fulfill({ json: view });
  });
  await page.reload(); await page.getByRole('tab', { name: '开发', exact: true }).click();
  const version = page.getByPlaceholder('22.12.0', { exact: true }); await version.fill('24.8.0');
  const probe = page.getByRole('button', { name: '探测项目版本', exact: true }); await probe.click();
  await expect(page.getByRole('alert')).toHaveText('项目运行清理未确认，原票据继续保留');
  await expect(page.getByText('上次探测未完成，请重试。', { exact: true })).toBeVisible();
  await expect(page.getByText('最近探测版本匹配', { exact: true })).toHaveCount(0);
  await expect(version).toHaveValue('24.8.0'); await expect(probe).toBeEnabled();
  expect(attempts).toBe(1); await probe.click();
  await expect(page.getByText('最近探测版本匹配', { exact: true })).toBeVisible();
  await expect(version).toHaveValue('24.8.0'); expect(attempts).toBe(2);
});

for (const initialState of ['preview', 'applied-with-unconfirmed-latch'] as const) {
  /**
   * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
   * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
   * 输入 / Inputs: { page }。
   * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
   * Result: No explicit result value; callers observe completion, state changes or an exception.
   * 协作入口 / Collaborators: `page.on`, `app`, `page.route`, `'long-project-'.repeat`.
   * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
   * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
   */
  test(`project directory permissions ${initialState} require a reviewed current plan and preserve retries on mobile`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await app(page, ['projects'], true);
    await page.route('**/api/vms', route => route.fulfill({ json: [{ ...vm, status: 'running', poweredOn: true }] }));
    const directory = '/srv/projects/' + 'long-project-'.repeat(8);
    await page.route(/\/api\/vms\/[^/]+\/project(?:\?.*)?$/, route => route.fulfill({ json: {
      projectId: 'default', job: null, project: { directory, template: 'none', command: 'sleep 60', setup: '', repository: '' },
    } }));
    await page.route('**/api/vms/*/project-runtime**', route => route.fulfill({ json: {
      status: 'stopped', main: { status: 'stopped' }, log: '',
    } }));
    let revision = 0, applied = false, attempts = 0, reads = 0;
    const submitted: unknown[] = [];
    /**
     * 中文功能：构造测试所需的数据、身份、协议帧或适配器，保持生成结果可被本组断言观察。
     * English: Construct test data, identity, protocol frames or adapters with results observable by this suite.
     * 输入 / Inputs: 无 / none。
     * 结果：返回分支计算值（`({ sha256: (revision ? 'b' : 'a').repeat(64), state: applied ? 'applied' : initi…`）。
     * Result: Return the branch-computed value (`({ sha256: (revision ? 'b' : 'a').repeat(64), state: applied ? 'applied' : initi…`).
     * 协作入口 / Collaborators: `(revision ? 'b' : 'a').repeat`.
     */
    const makePlan = () => ({
      sha256: (revision ? 'b' : 'a').repeat(64), state: applied ? 'applied' : initialState === 'preview' ? 'preview' : 'applied',
      completed: applied ? ['.', 'long-name.txt'] : [], attempt: null, lastError: null, activatedIdentity: null,
      proposal: { version: 1, planId: revision ? 'baac7c48-9a9d-42d3-bd30-6e653f937d1e' : '6a3e12d8-380a-4a9e-b796-04766b7502ba',
        directory, identity: { account: 'skp012345678901234567890123', uid: 20001, gid: 20001 },
        summary: { directories: 1, files: 1 }, entries: [
          { path: '.', uid: 0, gid: 0, mode: 493, targetMode: 448 },
          { path: 'long-name.txt', uid: 0, gid: 0, mode: 420, targetMode: 384 },
        ] },
    });
    await page.route('**/api/vms/*/project-directory-migration**', /**
     * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
     * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
     * 输入 / Inputs: route。
     * 结果：返回分支计算值（`route.fulfill({ json: { version: 1, projectId: 'default', plan: makePlan(), last… / route.fulfill({ status: 503, json: { error: '目录确认未完成，保留原计划', code: 'PROJECT_DIRE…`），以 Promise 交付。
     * Result: Return the branch-computed value (`route.fulfill({ json: { version: 1, projectId: 'default', plan: makePlan(), last… / route.fulfill({ status: 503, json: { error: '目录确认未完成，保留原计划', code: 'PROJECT_DIRE…`) through a Promise.
     * 状态影响 / State effects: `applied`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
     * 协作入口 / Collaborators: `expect(new URL(route.request().url()).searchParams.get('project')).toBe`, `expect`, `new URL(route.request().url()).searchParams.get`, `route.request().url`.
     */
    async route => {
      expect(new URL(route.request().url()).searchParams.get('project')).toBe('default');
      if (route.request().method() === 'GET') {
        ++reads;
        return route.fulfill({ json: { version: 1, projectId: 'default', plan: makePlan(),
          lastFailure: applied || initialState === 'preview' && !attempts ? null :
            { code: 'PROJECT_DIRECTORY_CONFIRM_UNCONFIRMED', at: new Date().toISOString() } } });
      }
      const input = route.request().postDataJSON(); submitted.push(input);
      if (input.action === 'preview') {
        revision++;
        return route.fulfill({ json: { version: 1, projectId: 'default', plan: makePlan(), lastFailure: null } });
      }
      expect(input).toEqual({ action: 'apply', version: 1, reviewed: true,
        planId: makePlan().proposal.planId, sha256: makePlan().sha256 });
      if (++attempts === 1) return route.fulfill({ status: 503, json: {
        error: '目录确认未完成，保留原计划', code: 'PROJECT_DIRECTORY_CONFIRM_UNCONFIRMED',
      } });
      applied = true;
      return route.fulfill({ json: { version: 1, projectId: 'default', plan: makePlan(), lastFailure: null } });
    });
    await page.reload(); await page.getByRole('tab', { name: '项目', exact: true }).click();
    const card = page.locator('details.feature-card').filter({ has: page.getByText('目录账户权限', { exact: true }) });
    await card.locator('summary').click();
    await expect(card.getByText('目标账户：', { exact: false })).toBeVisible();
    expect(reads).toBeGreaterThan(0); expect(submitted).toEqual([]);
    const apply = card.getByRole('button', { name: '应用这份预览', exact: true });
    const review = card.getByRole('checkbox', { name: '我已审阅逐项权限修改，并确认应用这份计划。', exact: true });
    await expect(apply).toBeDisabled(); await review.check(); await expect(apply).toBeEnabled();
    await card.getByRole('button', { name: '生成迁移预览', exact: true }).click();
    await expect(card.getByText('计划版本：', { exact: false })).toContainText('b'.repeat(64));
    await expect(review).not.toBeChecked(); await expect(apply).toBeDisabled();
    await review.check();
    const command = page.getByRole('textbox', { name: '启动命令', exact: true }); await command.fill('sleep 120');
    await page.setViewportSize({ width: 390, height: 844 });
    await apply.click(); await expect(card.getByText('目录确认未完成，保留原计划', { exact: true })).toBeVisible();
    await expect(apply).toBeEnabled(); await expect(command).toHaveValue('sleep 120');
    await apply.click(); await expect(card.getByText('目录权限与独立账户已完整确认。', { exact: true })).toBeVisible();
    await expect(apply).toHaveCount(0); await expect(command).toHaveValue('sleep 120');
    expect(attempts).toBe(2); expect(submitted).toHaveLength(3); expect(errors).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `artifacts/project-directory-${initialState}-mobile.png`, fullPage: true });
  });
}

for (const initialStatus of ['exited', 'unconfirmed'] as const) {
  /**
   * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
   * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
   * 输入 / Inputs: { page }。
   * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
   * Result: No explicit result value; callers observe completion, state changes or an exception.
   * 协作入口 / Collaborators: `page.on`, `app`, `page.route`, `page.reload`.
   * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
   * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
   */
  test(`project main ${initialStatus} cleanup preserves drafts and supports retry after a failed job on mobile`, async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    await app(page, ['projects'], true);
    const runningVm = { ...vm, status: 'running', poweredOn: true };
    await page.route('**/api/vms', route => route.fulfill({ json: [runningVm] }));
    await page.route(/\/api\/vms\/[^/]+(?:\?.*)?$/, route => route.fulfill({ json: runningVm }));
    let attempts = 0, stopped = false, saved = 0;
    let job: { status: string; log: string; error?: string; errorCode?: string } | null = null;
    await page.route(/\/api\/vms\/[^/]+\/project(?:\?.*)?$/, /**
     * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
     * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
     * 输入 / Inputs: route。
     * 结果：返回分支计算值（`route.fulfill({ status: 409, json: { error: '旧运行尚未停止，不能覆盖配置' } }) / route.fulfill({ json: job })`）。
     * Result: Return the branch-computed value (`route.fulfill({ status: 409, json: { error: '旧运行尚未停止，不能覆盖配置' } }) / route.fulfill({ json: job })`).
     * 状态影响 / State effects: `job`, `stopped`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
     * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.fulfill`, `expect(route.request().postDataJSON()).toEqual`.
     */
    route => {
      if (route.request().method() === 'PUT') {
        ++saved;
        return route.fulfill({ status: 409, json: { error: '旧运行尚未停止，不能覆盖配置' } });
      }
      if (route.request().method() === 'POST') {
        expect(route.request().postDataJSON()).toEqual({ action: 'stop' });
        if (++attempts === 1) job = { status: 'error', log: '清理记录保留',
          error: '项目清理未确认，请重试', errorCode: 'PROJECT_MAIN_CLEANUP_FAILED' };
        else { stopped = true; job = { status: 'done', log: '项目已停止' }; }
        return route.fulfill({ json: job });
      }
      return route.fulfill({ json: { projectId: 'default', job, project: {
        directory: '/workspace', template: 'none', repository: '', setup: '', command: 'sleep 60',
      } } });
    });
    await page.route('**/api/vms/*/project-runtime**', route => route.fulfill({ json: {
      status: stopped ? 'stopped' : initialStatus, main: { status: stopped ? 'stopped' : initialStatus },
      log: stopped ? '项目已停止' : '主命令归属仍保留',
    } }));
    await page.reload();
    await page.getByRole('tab', { name: '项目', exact: true }).click();
    const badge = initialStatus === 'exited' ? '项目主进程已退出，待清理' : '项目状态未确认';
    await expect(page.getByText(badge, { exact: true })).toBeVisible();
    const command = page.getByRole('textbox', { name: '启动命令', exact: true });
    await command.fill('sleep 120');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: '停止项目', exact: true }).click();
    await expect(page.getByText('项目清理未确认，请重试', { exact: true })).toBeVisible();
    await expect(page.getByText(badge, { exact: true })).toBeVisible();
    await expect(command).toHaveValue('sleep 120');
    await page.getByRole('button', { name: '停止项目', exact: true }).click();
    await expect(page.getByText('项目未运行', { exact: true })).toBeVisible();
    await expect(command).toHaveValue('sleep 120');
    expect(attempts).toBe(2);
    expect(saved).toBe(0);
    expect(pageErrors).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: legacy project main sessions explain migration without enabling an unsafe automatic stop
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('tab', { name: '项目', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('legacy project main sessions explain migration without enabling an unsafe automatic stop', async ({ page }) => {
  await app(page, ['projects'], true);
  await page.route('**/api/vms', route => route.fulfill({ json: [{ ...vm, status: 'running', poweredOn: true }] }));
  await page.route(/\/api\/vms\/[^/]+\/project(?:\?.*)?$/, route => route.fulfill({ json: {
    projectId: 'default', job: null, project: {
      directory: '/workspace', template: 'none', repository: '', setup: '', command: 'sleep 60',
    },
  } }));
  await page.route('**/api/vms/*/project-runtime**', route => route.fulfill({ json: {
    status: 'unconfirmed', main: { status: 'unmanaged' }, log: '旧会话没有可验证归属',
  } }));
  await page.reload();
  await page.getByRole('tab', { name: '项目', exact: true }).click();
  await expect(page.getByText('旧项目运行待迁移', { exact: true })).toBeVisible();
  await expect(page.getByText('旧项目会话缺少运行归属。请由管理员核查并停止旧会话及其后台任务，再从这里启动。', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '停止项目', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: '启动开发', exact: true })).toBeDisabled();
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: project service cleanup failures retain the exited state and support a visible retry on mobile
 * 协作入口 / Collaborators: `page.on`, `app`, `page.route`, `['api', 'pending', 'legacy', 'uncertain'].map`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('project service cleanup failures retain the exited state and support a visible retry on mobile', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await app(page, ['projects'], true);
  await page.route('**/api/vms', route => route.fulfill({ json: [{ ...vm, status: 'running', poweredOn: true }] }));
  const services = ['api', 'pending', 'legacy', 'uncertain'].map(name => ({ name,
    command: 'sleep 60', dependsOn: [], ready: '', timeout: 30 }));
  let attempts = 0, stopped = false;
  await page.route(/\/api\/vms\/[^/]+\/project(?:\?.*)?$/, async route => {
    if (route.request().method() === 'POST') {
      expect(route.request().postDataJSON()).toEqual({ action: 'stop', service: 'api' });
      if (++attempts === 1) return route.fulfill({ status: 503, json: { error: '服务清理未确认，请核查后重试' } });
      stopped = true;
      return route.fulfill({ json: { status: 'done', log: '已停止 api' } });
    }
    return route.fulfill({ json: { projectId: 'default', job: null, project: {
      directory: '/workspace', template: 'none', repository: '', setup: '', command: '', services,
    } } });
  });
  await page.route('**/api/vms/*/project-runtime**', route => route.fulfill({ json: {
    status: 'unconfirmed', log: '', services: services.map((service, index) => ({ name: service.name,
      status: index === 0 ? stopped ? 'stopped' : 'exited' : ['prepared', 'migration-required', 'unconfirmed'][index - 1],
      log: index === 0 ? '主进程已退出，后台任务仍待清理' : '',
    })),
  } }));
  await page.reload();
  await page.getByRole('tab', { name: '项目', exact: true }).click();
  await expect(page.getByText('服务状态未确认', { exact: true })).toBeVisible();
  for (const text of ['api · 主进程已退出，待清理', 'pending · 启动未确认', 'legacy · 旧服务待迁移', 'uncertain · 状态未确认'])
    await expect(page.getByText(text, { exact: true })).toBeVisible();
  const card = page.locator('details.feature-card').filter({ has: page.getByText('api · 主进程已退出，待清理', { exact: true }) });
  await card.locator('summary').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await card.getByRole('button', { name: '停止服务', exact: true }).click();
  await expect(page.getByText('服务清理未确认，请核查后重试', { exact: true })).toBeVisible();
  await expect(page.getByText('api · 主进程已退出，待清理', { exact: true })).toBeVisible();
  await card.getByRole('button', { name: '停止服务', exact: true }).click();
  await expect(page.getByText('api · 已停止', { exact: true })).toBeVisible();
  expect(attempts).toBe(2);
  expect(pageErrors).toEqual([]);
});

for (const distro of ['debian', 'alpine'] as const) {
  /**
   * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
   * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
   * 输入 / Inputs: { page, }。
   * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
   * Result: No explicit result value; callers observe completion, state changes or an exception.
   * 协作入口 / Collaborators: `page.on`, `app`, `page.route`, `page.reload`.
   * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
   * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
   */
  test(`project SSH ${distro} setup shows supported client settings and confirms stopping its processes`, async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await app(page, ['projects', 'ide'], true);
    await page.route('**/api/vms', (route) =>
      route.fulfill({ json: [{ ...vm, distro, status: 'running', poweredOn: true }] }),
    );
    await page.route(/\/api\/vms\/[^/]+\/project(?:\?.*)?$/, /**
     * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
     * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
     * 输入 / Inputs: route。
     * 结果：返回分支计算值（`route.fulfill({ json: { projectId: 'default', job: null, project: { directory: '…`）。
     * Result: Return the branch-computed value (`route.fulfill({ json: { projectId: 'default', job: null, project: { directory: '…`).
     * 协作入口 / Collaborators: `route.fulfill`.
     */
    (route) =>
      route.fulfill({
        json: {
          projectId: 'default',
          job: null,
          project: {
            directory: '/workspace/private',
            template: 'none',
            repository: '',
            setup: '',
            command: '',
            networkIsolation: 'private',
          },
        },
      }),
    );
    let configured = false;
    const actions: unknown[] = [];
    const alias = `sakura-${vm.id}-default`;
    const vscodeSupported = distro !== 'alpine';
    await page.route('**/api/vms/*/ide**', /**
     * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
     * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
     * 输入 / Inputs: route。
     * 结果：返回分支计算值（`route.fulfill({ json: { supported: true, vscodeSupported, running: true, project…`）。
     * Result: Return the branch-computed value (`route.fulfill({ json: { supported: true, vscodeSupported, running: true, project…`).
     * 状态影响 / State effects: `configured`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
     * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.request().postData`, `route.request().postDataJSON`.
     */
    (route) => {
      if (route.request().method() === 'POST') {
        const input = route.request().postData() ? route.request().postDataJSON() : {};
        actions.push(input);
        configured = input.action !== 'stop';
      }
      return route.fulfill({
        json: {
          supported: true,
          vscodeSupported,
          running: true,
          projectScoped: true,
          networkIsolation: 'private',
          alias,
          runtime: { present: configured, running: configured, valid: configured, reason: null },
          command:
            configured && vscodeSupported ? `code --remote ssh-remote+${alias} '/workspace/private'` : '',
          sshCommand: configured ? `ssh ${alias}` : '',
          url:
            configured && vscodeSupported
              ? `vscode://vscode-remote/ssh-remote+${alias}/workspace/private`
              : '',
        },
      });
    });
    await page.reload();
    await page.getByRole('tab', { name: '项目', exact: true }).click();
    const downloadSetting = page.getByText('"remote.SSH.localServerDownload": "always"', { exact: true });
    if (vscodeSupported) await expect(downloadSetting).toBeVisible();
    else {
      await expect(downloadSetting).toHaveCount(0);
      await expect(page.getByRole('heading', { name: '项目 SSH 连接', exact: true })).toBeVisible();
      await expect(page.getByText(/Alpine 可使用普通 SSH、SFTP 和 Neovim/)).toBeVisible();
    }
    await expect(page.getByRole('link', { name: '打开 VS Code', exact: true })).toHaveCount(0);
    await page
      .getByRole('button', { name: vscodeSupported ? '配置 VS Code 连接' : '配置项目 SSH', exact: true })
      .click();
    const stop = page.getByRole('button', { name: '停止项目 SSH', exact: true });
    await expect(stop).toBeVisible();
    if (vscodeSupported)
      await expect(page.getByRole('link', { name: '打开 VS Code', exact: true })).toHaveAttribute(
        'href',
        `vscode://vscode-remote/ssh-remote+${alias}/workspace/private`,
      );
    else await expect(page.getByRole('link', { name: '打开 VS Code', exact: true })).toHaveCount(0);
    await expect(page.getByText(`ssh ${alias}`, { exact: true })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    page.once('dialog', (dialog) => dialog.dismiss());
    await stop.click();
    expect(actions).toHaveLength(1);
    page.once('dialog', (dialog) => dialog.accept());
    await stop.click();
    await expect(stop).toHaveCount(0);
    await expect(page.getByRole('link', { name: '打开 VS Code', exact: true })).toHaveCount(0);
    expect(actions).toEqual([{}, { action: 'stop' }]);
    expect(pageErrors).toEqual([]);
  });
}

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: Dev Container workbench submits Dockerfile and configuration actions and protects configured projects
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('tab', { name: '容器', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('Dev Container workbench submits Dockerfile and configuration actions and protects configured projects', async ({ page }) => {
  await app(page, ['projects', 'containers'], true);
  await page.route('**/api/vms', (route) =>
    route.fulfill({ json: [{ ...vm, distro: 'debian', status: 'running', poweredOn: true }] }));
  let cliInstalled = false;
  const submitted: unknown[] = [];
  await page.route('**/api/vms/*/containers**', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { id: 'job', status: 'queued' } }) / route.fulfill({ json: { id: 'javascript-node', name: 'Node.js', version: '6.0.2'…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { id: 'job', status: 'queued' } }) / route.fulfill({ json: { id: 'javascript-node', name: 'Node.js', version: '6.0.2'…`).
   * 验证场景 / Scenario: Dev Container workbench submits Dockerfile and configuration actions and protects configured projects
   * 状态影响 / State effects: `cliInstalled`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.request().postDataJSON`, `submitted.push`.
   */
  (route) => {
    if (route.request().method() === 'POST') {
      const input = route.request().postDataJSON();
      submitted.push(input);
      if (input.action === 'install-devcontainer-cli') cliInstalled = true;
      return route.fulfill({ json: { id: 'job', status: 'queued' } });
    }
    if (new URL(route.request().url()).searchParams.has('template'))
      return route.fulfill({ json: { id: 'javascript-node', name: 'Node.js', version: '6.0.2',
        description: 'Node.js template', documentationURL: 'https://github.com/devcontainers/templates/tree/main/src/javascript-node',
        reference: 'ghcr.io/devcontainers/templates/javascript-node:6.0.2', sourceMatched: true,
        imageVariant: { default: '24-trixie', choices: ['24-trixie', '22-bookworm'] },
        optionalPaths: ['.github/dependabot.yml'],
        files: ['README.md', '.devcontainer/devcontainer.json', '.github/dependabot.yml'] } });
    return route.fulfill({ json: {
      supported: true, installed: true, available: true, version: '27.0', compose: 'Docker Compose 2',
      containers: [], images: [], volumes: [], files: [], job: null,
      devcontainer: { cliInstalled, version: cliInstalled ? '0.82.0' : undefined,
        files: ['Dockerfile', '.devcontainer/devcontainer.json'] },
      templates: [{ id: 'javascript-node', name: 'Node.js', description: 'Node.js 与 JavaScript' }],
    } });
  });
  await page.reload();
  await page.getByRole('tab', { name: '容器', exact: true }).click();
  await expect(page.getByRole('button', { name: '按 devcontainer.json 创建或启动' })).toBeDisabled();
  await page.getByRole('textbox', { name: '项目内的 Dockerfile' }).fill('development/Dockerfile');
  await page.getByRole('button', { name: '从 Dockerfile 构建并启动' }).click();
  await expect.poll(() => submitted).toContainEqual({ action: 'dockerfile-up', file: 'development/Dockerfile' });
  await page.getByRole('button', { name: '安装 Dev Container CLI' }).click();
  await expect(page.getByRole('button', { name: '按 devcontainer.json 创建或启动' })).toBeEnabled();
  await page.getByRole('button', { name: '按 devcontainer.json 创建或启动' }).click();
  await expect.poll(() => submitted).toContainEqual({ action: 'devcontainer-up' });
  await page.getByRole('button', { name: '校验模板来源' }).click();
  await expect(page.getByText('来源匹配：ghcr.io/devcontainers/templates/javascript-node:6.0.2')).toBeVisible();
  await page.getByRole('combobox', { name: '镜像版本' }).selectOption('22-bookworm');
  await page.getByRole('checkbox', { name: '包含可选文件 .github/dependabot.yml' }).check();
  await expect(page.getByRole('button', { name: '应用模板到空项目' })).toBeDisabled();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: {page}。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: private Docker workbench starts and stops the selected project runtime and reports invalid bindings
 * 状态影响 / State effects: `valid`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('tab',{name:'容器',exact:true}).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('private Docker workbench starts and stops the selected project runtime and reports invalid bindings', async ({page}) => {
  await app(page,['projects','containers'],true);
  await page.route('**/api/vms',route=>route.fulfill({json:[{...vm,distro:'debian',status:'running',poweredOn:true}]}));
  let running=false,valid=true;
  const submitted:Array<{action:string}>=[];
  await page.route('**/api/vms/*/containers**',/**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({json:{id:'job',status:'done'}}) / route.fulfill({json:{supported:true,installed:true,available:running&&valid,priv…`）。
   * Result: Return the branch-computed value (`route.fulfill({json:{id:'job',status:'done'}}) / route.fulfill({json:{supported:true,installed:true,available:running&&valid,priv…`).
   * 验证场景 / Scenario: private Docker workbench starts and stops the selected project runtime and reports invalid bindings
   * 状态影响 / State effects: `running`, `valid`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.request().postDataJSON`, `submitted.push`.
   */
  route=>{
    if (route.request().method()==='POST') {
      const input=route.request().postDataJSON();submitted.push(input);
      if (input.action==='start-project-runtime') running=true;
      if (input.action==='stop-project-runtime') {running=false;valid=true;}
      return route.fulfill({json:{id:'job',status:'done'}});
    }
    return route.fulfill({json:{supported:true,installed:true,available:running&&valid,privateNetwork:true,
      runtime:{present:true,running,valid:running&&valid,reason:valid?null:'私有 Docker 的运行配置已变化，请停止环境后重建'},
      error:valid?undefined:'私有 Docker 的运行配置已变化，请停止环境后重建',
      version:'27.0',compose:'Docker Compose 2',containers:[],images:[],volumes:[],files:[],
      devcontainer:{cliInstalled:true,version:'0.82.0',files:[]},templates:[],job:null}});
  });
  await page.reload();await page.getByRole('tab',{name:'容器',exact:true}).click();
  await expect(page.getByText('管理所选项目的私有容器和镜像。')).toBeVisible();
  await page.getByRole('button',{name:'启动项目 Docker 环境',exact:true}).click();
  await expect.poll(()=>submitted).toContainEqual({action:'start-project-runtime'});
  await expect(page.getByRole('button',{name:'停止项目 Docker 环境',exact:true})).toBeVisible();
  valid=false;
  await page.getByRole('button',{name:'刷新容器'}).click();
  await expect(page.getByText('私有 Docker 的运行配置已变化，请停止环境后重建')).toBeVisible();
  await expect(page.getByRole('button',{name:'从 Dockerfile 构建并启动'})).toHaveCount(0);
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'停止项目 Docker 环境',exact:true}).click();
  await expect.poll(()=>submitted).toContainEqual({action:'stop-project-runtime'});
  await expect(page.getByRole('button',{name:'启动项目 Docker 环境',exact:true})).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: official Dev Container template applies the reviewed version and optional files to an empty project
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('tab', { name: '容器', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('official Dev Container template applies the reviewed version and optional files to an empty project', async ({ page }) => {
  await app(page, ['projects', 'containers'], true);
  await page.route('**/api/vms', (route) =>
    route.fulfill({ json: [{ ...vm, distro: 'debian', status: 'running', poweredOn: true }] }));
  let submitted: unknown;
  await page.route('**/api/vms/*/containers**', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { id: 'job', status: 'queued' } }) / route.fulfill({ json: { id: 'debian', name: 'Debian', version: '4.0.2', descript…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { id: 'job', status: 'queued' } }) / route.fulfill({ json: { id: 'debian', name: 'Debian', version: '4.0.2', descript…`).
   * 验证场景 / Scenario: official Dev Container template applies the reviewed version and optional files to an empty project
   * 状态影响 / State effects: `submitted`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.request().postDataJSON`, `route.fulfill`.
   */
  (route) => {
    if (route.request().method() === 'POST') {
      submitted = route.request().postDataJSON();
      return route.fulfill({ json: { id: 'job', status: 'queued' } });
    }
    if (new URL(route.request().url()).searchParams.has('template'))
      return route.fulfill({ json: { id: 'debian', name: 'Debian', version: '4.0.2',
        description: 'Debian template', documentationURL: 'https://github.com/devcontainers/templates/tree/main/src/debian',
        reference: 'ghcr.io/devcontainers/templates/debian:4.0.2', sourceMatched: true,
        imageVariant: { default: 'trixie', choices: ['trixie', 'bookworm'] },
        optionalPaths: ['.github/dependabot.yml'],
        files: ['README.md', '.devcontainer/devcontainer.json', '.github/dependabot.yml'] } });
    return route.fulfill({ json: { supported: true, installed: true, available: true,
      version: '27.0', compose: 'Docker Compose 2', containers: [], images: [], volumes: [], files: [],
      devcontainer: { cliInstalled: true, version: '0.82.0', files: [] }, job: null,
      templates: [{ id: 'debian', name: 'Debian', description: '通用 Debian 开发环境' }],
    } });
  });
  await page.reload();
  await page.getByRole('tab', { name: '容器', exact: true }).click();
  await page.getByRole('combobox', { name: '模板', exact: true }).selectOption('debian');
  await page.getByRole('button', { name: '校验模板来源' }).click();
  await expect(page.getByText('来源匹配：ghcr.io/devcontainers/templates/debian:4.0.2')).toBeVisible();
  await page.getByRole('combobox', { name: '镜像版本' }).selectOption('bookworm');
  await page.getByRole('checkbox', { name: '包含可选文件 .github/dependabot.yml' }).check();
  await page.getByRole('button', { name: '应用模板到空项目' }).click();
  await expect.poll(() => submitted).toEqual({ action: 'template-apply',
    templateId: 'debian', version: '4.0.2', imageVariant: 'bookworm', omitPaths: [] });
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: security scan shows OSV package matches and never reports an incomplete lookup as clean
 * 状态影响 / State effects: `complete`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('button', { name: '能力中心', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('security scan shows OSV package matches and never reports an incomplete lookup as clean', async ({ page }) => {
  await app(page, ['projects', 'automation'], true);
  await page.route('**/api/vms', (route) =>
    route.fulfill({ json: [{ ...vm, status: 'running', poweredOn: true }] }));
  let complete = true;
  let submitted = 0;
  await page.route('**/api/vms/*/advanced*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: complete ? { findings: ['OSV 发现 1 个受影响软件包（1 个漏洞编号）'], outp… / route.fulfill({ json: { settings: { schedule: { enabled: false, idleMinutes: 0, …`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: complete ? { findings: ['OSV 发现 1 个受影响软件包（1 个漏洞编号）'], outp… / route.fulfill({ json: { settings: { schedule: { enabled: false, idleMinutes: 0, …`).
   * 验证场景 / Scenario: security scan shows OSV package matches and never reports an incomplete lookup as clean
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `expect(route.request().postDataJSON()).toEqual`, `expect`.
   */
  (route) => {
    if (route.request().method() === 'POST') {
      expect(route.request().postDataJSON()).toEqual({ action: 'security-scan' });
      submitted++;
      return route.fulfill({ json: complete ? {
        findings: ['OSV 发现 1 个受影响软件包（1 个漏洞编号）'],
        output: 'CVE\nOSV: Alpine:v3.23',
        vulnerabilityScan: {
          status: 'complete', ecosystem: 'Alpine:v3.23', packagesChecked: 52,
          affectedPackages: 1, vulnerabilityCount: 1,
          matches: [{ name: 'curl', version: '8.0-r0', ids: ['ALPINE-CVE-2026-80231'] }],
        },
      } : {
        findings: ['漏洞库匹配未完成，结果不能视为无漏洞'], output: 'OSV 不可达',
        vulnerabilityScan: {
          status: 'unavailable', ecosystem: 'Alpine:v3.23', packagesChecked: 52,
          affectedPackages: 0, vulnerabilityCount: 0, matches: [], error: 'OSV 不可达',
        },
      } });
    }
    return route.fulfill({ json: {
      settings: { schedule: { enabled: false, idleMinutes: 0, idleAction: 'stop' },
        alerts: { enabled: false, cpuPercent: 90, memoryPercent: 90, diskPercent: 90,
          cooldownMinutes: 30, taskFailures: true, serviceFailures: true } },
      features: [], presets: {}, events: [], history: [], job: null,
    } });
  });
  await page.reload();
  await page.getByRole('button', { name: '能力中心', exact: true }).click();
  await page.getByRole('button', { name: '开始扫描', exact: true }).click();
  await expect(page.getByText('Alpine:v3.23：已核对 52 个源包', { exact: false })).toBeVisible();
  await page.getByText('查看已匹配的软件包和漏洞编号').click();
  await expect(page.getByRole('link', { name: 'ALPINE-CVE-2026-80231' })).toHaveAttribute(
    'href', 'https://osv.dev/vulnerability/ALPINE-CVE-2026-80231');
  complete = false;
  await page.getByRole('button', { name: '开始扫描', exact: true }).click();
  await expect.poll(() => submitted).toBe(2);
  await expect(page.getByText('漏洞匹配未完成：OSV 不可达')).toBeVisible();
  await expect(page.getByText('未发现明显问题')).toHaveCount(0);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: development tasks submit a selected npm or pip dependency cache operation
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('button', { name: '能力中心', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('development tasks submit a selected npm or pip dependency cache operation', async ({ page }) => {
  await app(page, ['projects', 'automation'], true);
  await page.route('**/api/vms', (route) =>
    route.fulfill({ json: [{ ...vm, status: 'running', poweredOn: true }] }));
  const submissions: unknown[] = [];
  await page.route('**/api/vms/*/advanced*', (route) => {
    if (route.request().method() === 'POST') {
      submissions.push(route.request().postDataJSON());
      return route.fulfill({ json: {} });
    }
    return route.fulfill({ json: {
      settings: { schedule: { enabled: false, idleMinutes: 0, idleAction: 'stop' },
        alerts: { enabled: false, cpuPercent: 90, memoryPercent: 90, diskPercent: 90,
          cooldownMinutes: 30, taskFailures: true, serviceFailures: true } },
      features: [], presets: {}, events: [], history: [], job: null, devJob: null,
    } });
  });
  await page.reload();
  await page.getByRole('button', { name: '能力中心', exact: true }).click();
  const section = page.locator('.feature-card').filter({ has: page.getByRole('heading', { name: '开发任务' }) });
  await section.getByRole('combobox', { name: '操作' }).selectOption('prefetch-dependencies');
  await section.getByRole('combobox', { name: '项目依赖类型' }).selectOption('pip');
  await section.getByRole('button', { name: '提交开发任务' }).click();
  await expect.poll(() => submissions.length).toBe(1);
  expect(submissions[0]).toEqual({ action: 'dev', operation: 'prefetch-dependencies', manager: 'pip' });
  await section.getByRole('combobox', { name: '操作' }).selectOption('install-cached-dependencies');
  await section.getByRole('combobox', { name: '项目依赖类型' }).selectOption('npm');
  await section.getByRole('button', { name: '提交开发任务' }).click();
  await expect.poll(() => submissions.length).toBe(2);
  expect(submissions[1]).toEqual({ action: 'dev', operation: 'install-cached-dependencies', manager: 'npm' });
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: the empty install shows the core and the current plugin catalog
 * 协作入口 / Collaborators: `app`, `expect(page.getByRole('navigation', { name: '主导航' }).getByRole('button')).t…`, `expect`, `page.getByRole('navigation', { name: '主导航' }).getByRole`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('the empty install shows the core and the current plugin catalog', async ({ page }) => {
  await app(page);
  await expect(page.getByRole('navigation', { name: '主导航' }).getByRole('button')).toHaveCount(3);
  await page.getByRole('button', { name: '插件中心' }).click();
  await expect(page.locator('.plugin-summary')).toContainText(/0\s*个插件运行中/);
  await expect(page.getByRole('group', { name: '插件浏览方式' })
    .getByRole('button', { name: /整合包/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('article')).toHaveCount(3);
  await expect(page.locator('.plugin-card')).toHaveCount(PLUGIN_PACKS.length);
  await page.getByRole('group', { name: '插件浏览方式' })
    .getByRole('button', { name: /插件目录/ }).click();
  await expect(page.locator('.plugin-card')).toHaveCount(PLUGINS.length);
  await page
    .getByRole('group', { name: '插件浏览方式' })
    .getByRole('button', { name: /整合包/ })
    .click();
  await expect(page.locator('.plugin-card')).toHaveCount(PLUGIN_PACKS.length);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: new instances can register and select an external storage pool
 * 协作入口 / Collaborators: `app`, `page.route`, `page.getByRole('button', { name: '创建发行版' }).first().click`, `page.getByRole('button', { name: '创建发行版' }).first`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('new instances can register and select an external storage pool', async ({ page }) => {
  await app(page);
  const poolId = '0123456789abcdef';
  let createdPool = false;
  let createdVm: any;
  await page.route('**/api/storage-pools', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { created: { id: poolId } } }) / route.fulfill({ json: { pools: [ { id: 'default', name: '默认数据目录', available: tru…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { created: { id: poolId } } }) / route.fulfill({ json: { pools: [ { id: 'default', name: '默认数据目录', available: tru…`).
   * 验证场景 / Scenario: new instances can register and select an external storage pool
   * 状态影响 / State effects: `createdPool`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `expect(route.request().postDataJSON()).toMatchObject`, `expect`.
   */
  (route) => {
    if (route.request().method() === 'POST') {
      expect(route.request().postDataJSON()).toMatchObject({
        mode: 'create', name: 'fast-disk', path: 'C:\\SakuraPool',
      });
      createdPool = true;
      return route.fulfill({ json: { created: { id: poolId } } });
    }
    return route.fulfill({ json: { pools: [
      { id: 'default', name: '默认数据目录', available: true, freeBytes: 1000 },
      ...(createdPool ? [{ id: poolId, name: 'fast-disk', available: true,
        freeBytes: 1000 }] : []),
    ] } });
  });
  await page.route('**/api/vms', (route) => {
    if (route.request().method() === 'POST') {
      createdVm = route.request().postDataJSON();
      return route.fulfill({ json: { ...vm, id: randomUUID(), ...createdVm,
        status: 'stopped', poweredOn: false } });
    }
    return route.fulfill({ json: [] });
  });
  await page.getByRole('button', { name: '创建发行版' }).first().click();
  await expect(page.getByRole('heading', { name: '一个新的 Linux 空间' })).toBeVisible();
  await page.getByText('新增本机存储池').click();
  const poolForm = page.locator('details').filter({ hasText: '新增本机存储池' });
  await poolForm.getByLabel('名称', { exact: true }).fill('fast-disk');
  await poolForm.getByLabel('已存在的绝对目录').fill('C:\\SakuraPool');
  await page.getByRole('button', { name: '创建存储池' }).click();
  await expect(page.getByRole('combobox', { name: '新实例存储池' })).toHaveValue(poolId);
  await page.getByLabel('创建后立即启动').uncheck();
  await page.getByRole('dialog').getByRole('button', { name: '创建发行版' }).click();
  await expect.poll(() => createdVm?.storagePoolId).toBe(poolId);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: tiering shows the reviewed destination and submits an explicit stopped-instance move
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('button', { name: '能力中心', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('tiering shows the reviewed destination and submits an explicit stopped-instance move', async ({
  page,
}) => {
  await app(page, ['projects', 'platform'], true);
  const poolId = '0123456789abcdef';
  let submitted: any;
  await page.route('**/api/vms/*/next-features*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { status: 'running' } }) / route.fulfill({ json: { projectId: 'default', settings: {}, records: {}, executi…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { status: 'running' } }) / route.fulfill({ json: { projectId: 'default', settings: {}, records: {}, executi…`).
   * 验证场景 / Scenario: tiering shows the reviewed destination and submits an explicit stopped-instance move
   * 状态影响 / State effects: `submitted`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.request().postDataJSON`, `route.fulfill`.
   */
  (route) => {
    if (route.request().method() === 'POST') {
      submitted = route.request().postDataJSON();
      return route.fulfill({ json: { status: 'running' } });
    }
    return route.fulfill({ json: {
      projectId: 'default', settings: {}, records: {}, executions: [],
      jobs: [{ id: 'tiering-job', action: 'next:storage-tiering', status: 'done',
        log: '', startedAt: new Date().toISOString(),
        result: { bytes: 100, sha256: 'a'.repeat(64) } }],
      capabilities: capabilityViews('next'),
      features: [{ id: 'storage-tiering', name: 'SSD/HDD 分层',
        category: '存储与灾备', summary: '按最近使用时间迁移', state: 'available' }],
    } });
  });
  await page.route('**/api/jobs/tiering-job/result*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { jobId: 'tiering-job', result: { policy: { enabled: false…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { jobId: 'tiering-job', result: { policy: { enabled: false…`).
   * 验证场景 / Scenario: tiering shows the reviewed destination and submits an explicit stopped-instance move
   * 协作入口 / Collaborators: `route.fulfill`, `new Date().toISOString`.
   */
  (route) => route.fulfill({ json: {
    jobId: 'tiering-job', result: {
      policy: { enabled: false, hotPoolId: poolId, coldPoolId: 'default',
        idleHours: 168, intervalHours: 24 },
      current: { vmId: vm.id, name: vm.name, currentPoolId: 'default',
        targetPoolId: poolId, lastUsedAt: new Date().toISOString(), ready: true, reason: '' },
      candidates: [{ vmId: vm.id, name: vm.name, currentPoolId: 'default',
        targetPoolId: poolId, lastUsedAt: new Date().toISOString(), ready: true, reason: '' }],
      pools: [{ id: 'default', name: '默认池', available: true, freeBytes: 1000 },
        { id: poolId, name: '热池', available: true, freeBytes: 1000 }],
      history: [], running: false,
    },
  } }));
  await page.reload();
  await page.getByRole('button', { name: '能力中心', exact: true }).click();
  await page.getByLabel('next 功能操作').selectOption('storage-tiering');
  await expect(page.getByText('最近未使用 168 小时后进入冷池。')).toBeVisible();
  await page.getByRole('button', { name: `准备迁移当前实例到 ${poolId}` }).click();
  await expect(page.getByLabel('next 功能参数')).toHaveValue(/"mode": "apply"/);
  await page.getByRole('button', { name: '提交SSD/HDD 分层' }).click();
  await expect.poll(() => submitted).toEqual({ action: 'run',
    featureId: 'storage-tiering', options: { mode: 'apply' } });
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: disaster drill selects a verified backup before requesting a temporary restore
 * 协作入口 / Collaborators: `app`, `randomUUID`, `page.route`, `page.reload`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('disaster drill selects a verified backup before requesting a temporary restore', async ({
  page,
}) => {
  await app(page, ['projects', 'platform', 'snapshots', 'backups'], true);
  const backupId = randomUUID();
  let submitted: any;
  await page.route('**/api/vms/*/next-features*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { status: 'running' } }) / route.fulfill({ json: { projectId: 'default', settings: {}, records: {}, executi…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { status: 'running' } }) / route.fulfill({ json: { projectId: 'default', settings: {}, records: {}, executi…`).
   * 验证场景 / Scenario: disaster drill selects a verified backup before requesting a temporary restore
   * 状态影响 / State effects: `submitted`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.request().postDataJSON`, `route.fulfill`.
   */
  (route) => {
    if (route.request().method() === 'POST') {
      submitted = route.request().postDataJSON();
      return route.fulfill({ json: { status: 'running' } });
    }
    return route.fulfill({ json: {
      projectId: 'default', settings: {}, records: {}, executions: [],
      jobs: [{ id: 'drill-job', action: 'next:disaster-recovery-drill', status: 'done',
        log: '', startedAt: new Date().toISOString(),
        result: { bytes: 100, sha256: 'a'.repeat(64) } }],
      capabilities: capabilityViews('next'),
      features: [{ id: 'disaster-recovery-drill', name: '灾备演练',
        category: '存储与灾备', summary: '恢复并启动', state: 'available' }],
    } });
  });
  await page.route('**/api/jobs/drill-job/result*', (route) => route.fulfill({ json: {
    jobId: 'drill-job', result: { backups: [{ id: backupId,
      createdAt: new Date().toISOString(), bytes: 1024 * 1024,
      encrypted: false, storage: 'file' }] },
  } }));
  await page.reload();
  await page.getByRole('button', { name: '能力中心', exact: true }).click();
  await page.getByLabel('next 功能操作').selectOption('disaster-recovery-drill');
  await expect(page.getByText(backupId)).toBeVisible();
  await page.getByRole('button', { name: '准备演练' }).click();
  await expect(page.getByLabel('next 功能参数')).toHaveValue(new RegExp(backupId));
  await page.getByRole('button', { name: '提交灾备演练' }).click();
  await expect.poll(() => submitted).toEqual({ action: 'run',
    featureId: 'disaster-recovery-drill', options: { mode: 'run', backupId } });
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: metrics and commands load their own client entries when selected
 * 协作入口 / Collaborators: `app`, `expect(page.getByRole('tab', { name: '配置', exact: true })).toBeVisible`, `expect`, `page.getByRole`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('metrics and commands load their own client entries when selected', async ({ page }) => {
  await app(page, ['projects', 'metrics', 'commands'], true);
  await expect(page.getByRole('tab', { name: '配置', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '更多插件功能' }).click();
  await page.getByRole('menuitem', { name: '资源', exact: true }).click();
  await expect(page.getByRole('heading', { name: '实时资源' })).toBeVisible();
  await page.getByRole('tab', { name: '开发', exact: true }).click();
  await page.getByRole('button', { name: '收藏命令' }).click();
  await expect(page.getByRole('heading', { name: '收藏新命令' })).toBeVisible();
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: capability center edits operation parameters, disables planned runs and explicitly unlocks
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('button', { name: '能力中心', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('capability center edits operation parameters, disables planned runs and explicitly unlocks', async ({
  page,
}) => {
  await app(page, ['projects', 'extensions', 'platform'], true);
  let submitted: any,
    locked = false;
  await page.route('**/api/vms', (route) =>
    route.fulfill({ json: [{ ...vm, status: 'running', poweredOn: true }] }),
  );
  await page.route('**/api/vms/*/lockdown*', (route) => {
    if (route.request().method() === 'POST') locked = route.request().postDataJSON().locked;
    return route.fulfill({ json: { locked } });
  });
  await page.route('**/api/vms/*/extended-features*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { status: 'running' } }) / route.fulfill({ json: { projectId: 'default', settings: {}, jobs: [], executions…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { status: 'running' } }) / route.fulfill({ json: { projectId: 'default', settings: {}, jobs: [], executions…`).
   * 验证场景 / Scenario: capability center edits operation parameters, disables planned runs and explicitly unlocks
   * 状态影响 / State effects: `submitted`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.request().postDataJSON`, `route.fulfill`.
   */
  (route) => {
    if (route.request().method() === 'POST') {
      submitted = route.request().postDataJSON();
      return route.fulfill({ json: { status: 'running' } });
    }
    return route.fulfill({
      json: {
        projectId: 'default',
        settings: {},
        jobs: [],
        executions: [],
        operations: [
          {
            id: 'hash-manifest',
            feature: 'hash-manifest',
            name: '文件证据清单',
            example: { path: '.' },
            note: 'SHA-256',
            writes: false,
          },
        ],
        features: [
          { id: 'hash-manifest', name: '文件哈希清单', summary: '计算清单', state: 'available' },
          { id: 'disk-encryption', name: '虚拟磁盘加密', summary: '尚未实现', state: 'planned' },
        ],
      },
    });
  });
  await page.route('**/api/vms/*/next-features*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { projectId: 'default', settings: {}, jobs: [], records: {…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { projectId: 'default', settings: {}, jobs: [], records: {…`).
   * 验证场景 / Scenario: capability center edits operation parameters, disables planned runs and explicitly unlocks
   * 协作入口 / Collaborators: `route.fulfill`.
   */
  (route) =>
    route.fulfill({
      json: {
        projectId: 'default',
        settings: {},
        jobs: [],
        records: {},
        executions: [],
        features: [
          {
            id: 'desktop-recording',
            name: '桌面录制',
            category: '桌面',
            summary: '尚未实现',
            state: 'planned',
          },
        ],
      },
    }),
  );
  await page.reload();
  await page.getByRole('button', { name: '能力中心', exact: true }).click();
  await expect(page.getByRole('heading', { name: '能力中心', exact: true })).toBeVisible();
  await page.getByLabel('扩展工程操作').selectOption('hash-manifest');
  await expect(page.getByLabel('工程操作参数')).toContainText('"path": "."');
  await page.getByLabel('工程操作参数').fill('{"path":"src","output":"manifest.json"}');
  await page.getByRole('button', { name: '提交操作', exact: true }).click();
  await expect
    .poll(() => submitted)
    .toEqual({
      action: 'operation',
      operation: 'hash-manifest',
      parameters: { path: 'src', output: 'manifest.json' },
    });
  await expect(
    page
      .locator('.catalog-item')
      .filter({ hasText: '虚拟磁盘加密' })
      .getByRole('button', { name: '运行', exact: true }),
  ).toBeDisabled();
  await expect(
    page
      .locator('.catalog-item')
      .filter({ hasText: '桌面录制' })
      .getByRole('button', { name: '运行', exact: true }),
  ).toBeDisabled();
  await page.getByRole('button', { name: '停止并锁定实例' }).click();
  await expect(page.getByRole('button', { name: '解除应急锁定' })).toBeEnabled();
  expect(locked).toBe(true);
  await page.getByRole('button', { name: '解除应急锁定' }).click();
  await expect(page.getByRole('button', { name: '停止并锁定实例' })).toBeEnabled();
  expect(locked).toBe(false);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: failover policy saves a paired target and reports an unready health check
 * 状态影响 / State effects: `promotion`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
 * 协作入口 / Collaborators: `app`, `randomUUID`, `page.route`, `page.reload`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('failover policy saves a paired target and reports an unready health check', async ({ page }) => {
  await app(page, ['platform'], true);
  const targetHostId = randomUUID();
  let saved: Record<string, unknown> | null = null;
  let rejoined = false;
  let promotion: Record<string, unknown> | null = null;
  await page.route('**/api/vms', (route) =>
    route.fulfill({ json: [{ ...vm, status: 'running' }] }));
  await page.route('**/api/host-peers*', (route) => route.fulfill({ json: {
    outbound: [{ id: randomUUID(), remoteId: targetHostId, name: '备用主机' }],
  } }));
  await page.route('**/api/vms/*/next-features*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { enabled: true, options: input.options, updatedAt: new Da… / route.fulfill({ json: { ready: true, executed: true } })`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { enabled: true, options: input.options, updatedAt: new Da… / route.fulfill({ json: { ready: true, executed: true } })`).
   * 验证场景 / Scenario: failover policy saves a paired target and reports an unready health check
   * 状态影响 / State effects: `saved`, `rejoined`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.request().postDataJSON`, `route.fulfill`.
   */
  (route) => {
    if (route.request().method() === 'POST') {
      const input = route.request().postDataJSON() as Record<string, unknown>;
      if (input.action === 'configure') {
        saved = input;
        return route.fulfill({ json: { enabled: true, options: input.options,
          updatedAt: new Date().toISOString() } });
      }
      if (input.action === 'run' && input.featureId === 'ha-failover') {
        rejoined = (input.options as { mode?: string; dataReconciled?: boolean })?.mode ===
          'rejoin' && (input.options as { dataReconciled?: boolean }).dataReconciled === true;
        return route.fulfill({ json: { ready: true, executed: true } });
      }
      return route.fulfill({ json: { ready: false, executed: false,
        blockers: ['尚无独立见证节点与源主机栅栏'] } });
    }
    return route.fulfill({ json: {
      projectId: 'default', settings: saved ? { 'ha-failover': {
        enabled: true, options: saved.options, updatedAt: new Date().toISOString(),
      } } : {}, jobs: [], records: {}, executions: [],
      haFailoverMonitor: saved ? { armed: true, suspected: false,
        consecutiveFailures: 2, observedState: 'error',
        observedAt: '2026-09-29T00:00:00.000Z', sampleIntervalSeconds: 15 } : null,
      haPromotion: promotion,
      haLocalFailover: promotion ? { error: null, rejoinKey: `local:${promotion.remoteVmId}:${'a'.repeat(64)}` } : null,
      features: [{ id: 'ha-failover', name: '故障自动接管', category: '远程主机与集群',
        summary: '健康检查', state: 'experimental' }],
    } });
  });
  await page.reload();
  await page.getByRole('button', { name: '能力中心', exact: true }).click();
  const panel = page.getByLabel('故障接管策略与健康检查');
  await panel.getByLabel('目标主机').selectOption(targetHostId);
  await panel.getByLabel('故障检查次数阈值').fill('4');
  await panel.getByLabel('副本最长时效（分钟）').fill('120');
  await panel.getByLabel('启用本机故障监测').check();
  await panel.getByLabel('本机 QEMU 进程退出后自动接管').check();
  await panel.getByRole('button', { name: '保存策略' }).click();
  await expect.poll(() => saved).toMatchObject({ action: 'configure', featureId: 'ha-failover',
    enabled: true, options: { targetHostId, failureThreshold: 4,
      maxReplicaAgeMinutes: 120, autoProcessFailover: true } });
  await expect(panel).toContainText('正在监测主实例');
  await expect(panel).toContainText('2/4 次');
  await panel.getByRole('button', { name: '检查健康' }).click();
  await expect(panel).toContainText('尚无独立见证节点与源主机栅栏');
  await expect(page.locator('.catalog-item').filter({ hasText: '故障自动接管' })
    .getByRole('button', { name: '配置接管', exact: true })).toBeDisabled();
  promotion = { remoteVmId: randomUUID(), snapshotId: randomUUID(),
    status: 'accepted', fencedAt: new Date().toISOString() };
  await page.reload();
  await page.getByRole('button', { name: '能力中心', exact: true }).click();
  const promotedPanel = page.getByLabel('故障接管策略与健康检查');
  await expect(promotedPanel).toContainText('来源启动已被持久封锁');
  await promotedPanel.getByLabel('已回迁目标运行期间的写入数据，或接受丢失这些新数据').check();
  await promotedPanel.getByRole('button', { name: '目标停机后退出接管' }).click();
  await expect.poll(() => rejoined).toBe(true);
});

for (const failedPhase of ['fencing', 'fenced'] as const) {
  /**
   * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
   * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
   * 输入 / Inputs: { page, }。
   * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
   * Result: No explicit result value; callers observe completion, state changes or an exception.
   * 状态影响 / State effects: `targetStopped`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `app`, `randomUUID`, `page.route`, `page.reload`.
   * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
   * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
   */
  test(`host failover ${failedPhase} recovery requires data confirmation and a retired target`, async ({
    page,
  }) => {
    await app(page, ['platform'], true);
    const targetHostId = randomUUID(),
      targetVmId = randomUUID();
    const rejoinKey = `witness:${targetVmId}:${'a'.repeat(64)}`;
    let phase: string = failedPhase,
      targetStopped = false;
    const requests: unknown[] = [];
    await page.route('**/api/vms', (route) =>
      route.fulfill({ json: [{ ...vm, status: 'stopped' }] }),
    );
    await page.route('**/api/host-peers*', (route) =>
      route.fulfill({
        json: {
          outbound: [{ id: randomUUID(), remoteId: targetHostId, name: '备用主机' }],
        },
      }),
    );
    await page.route('**/api/vms/*/next-features*', /**
     * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
     * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
     * 输入 / Inputs: route。
     * 结果：返回分支计算值（`route.fulfill({ status: 409, json: { error: '目标副本仍在运行，不能退役' } }) / route.fulfill({ json: { ready: true, executed: true } })`）。
     * Result: Return the branch-computed value (`route.fulfill({ status: 409, json: { error: '目标副本仍在运行，不能退役' } }) / route.fulfill({ json: { ready: true, executed: true } })`).
     * 状态影响 / State effects: `phase`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
     * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.request().postDataJSON`, `requests.push`.
     */
    (route) => {
      if (route.request().method() === 'POST') {
        const input = route.request().postDataJSON();
        requests.push(input);
        if (!targetStopped)
          return route.fulfill({ status: 409, json: { error: '目标副本仍在运行，不能退役' } });
        phase = 'source';
        return route.fulfill({ json: { ready: true, executed: true } });
      }
      return route.fulfill({
        json: {
          projectId: 'default',
          settings: {
            'ha-failover': {
              enabled: true,
              options: {
                targetHostId,
                failureThreshold: 3,
                maxReplicaAgeMinutes: 1440,
                autoProcessFailover: false,
                autoHostFailover: true,
              },
              updatedAt: '2026-10-01T00:00:00.000Z',
            },
          },
          jobs: [],
          records: {},
          executions: [],
          haFailoverMonitor: null,
          haPromotion: null,
          haHostFailover: {
            configured: true,
            armed: phase !== 'source',
            phase,
            targetVmId: phase === 'source' ? null : targetVmId,
            ...(phase !== 'source' ? { rejoinKey } : {}),
            error: null,
          },
          features: [
            {
              id: 'ha-failover',
              name: '故障自动接管',
              category: '远程主机与集群',
              summary: '健康检查',
              state: 'experimental',
            },
          ],
        },
      });
    });
    await page.reload();
    await page.getByRole('button', { name: '能力中心', exact: true }).click();
    const panel = page.getByLabel('故障接管策略与健康检查');
    await expect(panel).toContainText(
      failedPhase === 'fencing' ? '正在隔离来源' : '来源已隔离，等待目标就绪',
    );
    await expect(panel.getByRole('button', { name: '目标停机后退出接管' })).toBeDisabled();
    await panel.getByLabel('已回迁目标运行期间的写入数据，或接受丢失这些新数据').check();
    await panel.getByRole('button', { name: '目标停机后退出接管' }).click();
    await expect(
      panel.getByRole('alert').filter({ hasText: '目标副本仍在运行，不能退役' }),
    ).toBeVisible();
    expect(phase).toBe(failedPhase);
    targetStopped = true;
    await panel.getByRole('button', { name: '目标停机后退出接管' }).click();
    await expect.poll(() => phase).toBe('source');
    await expect(panel.getByRole('button', { name: '目标停机后退出接管' })).toHaveCount(0);
    await expect(panel.getByRole('status')).toContainText('目标副本已持久封锁，来源可以重新启动');
    expect(requests).toEqual(
      [0, 1].map(() => ({
        action: 'run',
        featureId: 'ha-failover',
        options: { mode: 'rejoin', dataReconciled: true, rejoinKey },
      })),
    );
  });
}

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: USB hotplug panel saves a persistent rule and removes an active forwarding
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('button', { name: '能力中心', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('USB hotplug panel saves a persistent rule and removes an active forwarding', async ({ page }) => {
  await app(page, ['platform'], true);
  await page.route('**/api/vms', (route) => route.fulfill({ json: [{ ...vm, status: 'running' }] }));
  await page.route('**/api/vms/*/next-features*', (route) => route.fulfill({ json: {
    projectId: 'default', settings: {}, jobs: [], records: {}, executions: [],
    features: [{ id: 'usb-hotplug', name: 'USB 热插拔', category: '硬件',
      summary: '按设备 ID 转发', state: 'available' }],
  } }));
  const ruleId = '53e7bbf6-5640-474e-9887-e8da6f283021';
  const deviceId = 'sakura-usb-99174a03-b3a2-4bc0-9758-0abb1a575b43';
  let rules: any[] = [], configured: any[] = [];
  const submitted: any[] = [];
  await page.route('**/api/vms/*/usb-hotplug', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { ready: true, hostDevices: 'Device 1.2, USB device 1234:5…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { ready: true, hostDevices: 'Device 1.2, USB device 1234:5…`).
   * 验证场景 / Scenario: USB hotplug panel saves a persistent rule and removes an active forwarding
   * 状态影响 / State effects: `rules`, `configured`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.request().postDataJSON`, `submitted.push`.
   */
  (route) => {
    if (route.request().method() === 'POST') {
      const value = route.request().postDataJSON();
      submitted.push(value);
      if (value.operation === 'save-rule') {
        rules = [{ id: ruleId, vendorId: value.vendorId, productId: value.productId,
          createdAt: new Date().toISOString() }];
        configured = [{ id: deviceId, vendorId: value.vendorId, productId: value.productId,
          ruleId }];
      } else if (value.operation === 'detach') configured = [];
    }
    return route.fulfill({ json: { ready: true,
      hostDevices: 'Device 1.2, USB device 1234:5678', hostError: '',
      rules, configured, events: [] } });
  });
  await page.reload();
  await page.getByRole('button', { name: '能力中心', exact: true }).click();
  const row = page.locator('.catalog-item').filter({ hasText: 'USB 热插拔' });
  await row.getByRole('button', { name: '运行' }).click();
  const panel = page.getByRole('region', { name: 'USB 热插拔管理' });
  await expect(panel).toContainText('Device 1.2');
  await panel.getByLabel('USB 厂商 ID').fill('1234');
  await panel.getByLabel('USB 产品 ID').fill('5678');
  await panel.getByRole('button', { name: '保存启动转发规则' }).click();
  await expect(panel).toContainText('持久规则');
  await panel.getByRole('button', { name: '移除', exact: true }).click();
  await expect(panel).toContainText('当前没有转发');
  expect(submitted).toEqual([
    { operation: 'save-rule', vendorId: 0x1234, productId: 0x5678 },
    { operation: 'detach', deviceId },
  ]);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: notebook session opens its authenticated local link from the capability center
 * 协作入口 / Collaborators: `app`, `page.route`, `page.context().route`, `page.context`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('notebook session opens its authenticated local link from the capability center', async ({ page }) => {
  await app(page, ['projects', 'platform'], true);
  await page.route('**/api/vms', (route) =>
    route.fulfill({ json: [{ ...vm, status: 'running', poweredOn: true }] }),
  );
  await page.route('**/api/vms/*/next-features*', (route) => route.fulfill({
    json: {
      projectId: 'default', settings: {}, records: {}, executions: [],
      jobs: [{ id: 'notebook-job', action: 'next:notebook-environment',
        status: 'done', log: '', startedAt: new Date().toISOString(),
        result: { bytes: 100, sha256: 'a'.repeat(64) } }],
      capabilities: capabilityViews('next'), features: [],
    },
  }));
  await page.route('**/api/jobs/notebook-job/result*', (route) => route.fulfill({
    json: { jobId: 'notebook-job', result: { message: 'Notebook 已启动',
      session: { provider: 'jupyter', status: 'running', hostPort: 49122, guestPort: 8888 } } },
  }));
  let linkRequests = 0;
  await page.route('**/api/vms/*/notebook-link*', (route) => {
    linkRequests++;
    return route.fulfill({ json: { provider: 'jupyter',
      url: 'http://127.0.0.1:49122/lab?token=local-test-token' } });
  });
  await page.context().route('http://127.0.0.1:49122/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Notebook opened</h1>' }),
  );
  await page.reload();
  await page.getByRole('button', { name: '能力中心', exact: true }).click();
  await page.getByLabel('next 功能操作').selectOption('notebook-environment');
  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('button', { name: '打开 Notebook' }).click();
  const popup = await popupPromise;
  await expect(popup.getByRole('heading', { name: 'Notebook opened' })).toBeVisible();
  expect(new URL(popup.url()).searchParams.get('token')).toBe('local-test-token');
  expect(linkRequests).toBe(1);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: browser IDE reveals a bounded password only after opening its local session
 * 协作入口 / Collaborators: `app`, `page.route`, `new Date(Date.now() + 3600000).toISOString`, `Date.now`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('browser IDE reveals a bounded password only after opening its local session', async ({ page }) => {
  await app(page, ['projects', 'platform'], true);
  await page.route('**/api/vms', (route) =>
    route.fulfill({ json: [{ ...vm, distro: 'debian', status: 'running', poweredOn: true }] }),
  );
  const expiresAt = new Date(Date.now() + 3600000).toISOString();
  await page.route('**/api/vms/*/next-features*', (route) => route.fulfill({
    json: {
      projectId: 'default', settings: {}, records: {}, executions: [],
      jobs: [{ id: 'browser-ide-job', action: 'next:authenticated-ide-preview',
        status: 'done', log: '', startedAt: new Date().toISOString(),
        result: { bytes: 100, sha256: 'b'.repeat(64) } }],
      capabilities: capabilityViews('next'), features: [],
    },
  }));
  await page.route('**/api/jobs/browser-ide-job/result*', (route) => route.fulfill({
    json: { jobId: 'browser-ide-job', result: { message: '浏览器 IDE 已启动',
      session: { status: 'running', hostPort: 49123, guestPort: 8080, expiresAt } } },
  }));
  const password = 'c'.repeat(64);
  let linkRequests = 0;
  await page.route('**/api/vms/*/browser-ide-link*', (route) => {
    linkRequests++;
    return route.fulfill({ json: { url: 'http://127.0.0.1:49123/', password, expiresAt } });
  });
  await page.context().route('http://127.0.0.1:49123/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>code-server login</h1>' }),
  );
  await page.reload();
  await page.getByRole('button', { name: '能力中心', exact: true }).click();
  await page.getByLabel('next 功能操作').selectOption('authenticated-ide-preview');
  await expect(page.getByText(password)).toHaveCount(0);
  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('button', { name: '打开浏览器 IDE' }).click();
  const popup = await popupPromise;
  await expect(popup.getByRole('heading', { name: 'code-server login' })).toBeVisible();
  await expect(page.getByText(password)).toBeVisible();
  expect(linkRequests).toBe(1);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: hardware compatibility check displays probed devices and current configuration on mobile
 * 协作入口 / Collaborators: `app`, `page.route`, `page.reload`, `page.getByRole('button', { name: '能力中心', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('hardware compatibility check displays probed devices and current configuration on mobile', async ({
  page,
}) => {
  await app(page, ['projects', 'platform'], true);
  await page.route('**/api/vms/*/next-features*', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { projectId: 'default', settings: {}, records: {}, executi… / route.fulfill({ json: { ready: true, executed: false, checkedAt: new Date().toIS…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { projectId: 'default', settings: {}, records: {}, executi… / route.fulfill({ json: { ready: true, executed: false, checkedAt: new Date().toIS…`).
   * 验证场景 / Scenario: hardware compatibility check displays probed devices and current configuration on mobile
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.fulfill`, `expect(route.request().postDataJSON()).toEqual`.
   */
  (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({
        json: {
          projectId: 'default',
          settings: {},
          records: {},
          executions: [],
          jobs: [],
          capabilities: [],
          features: [
            {
              id: 'hardware-compatibility',
              name: '硬件兼容矩阵',
              category: '虚拟硬件与固件',
              summary: '按宿主机能力生成矩阵',
              state: 'available',
            },
          ],
        },
      });
    expect(route.request().postDataJSON()).toEqual({ action: 'check', featureId: 'hardware-compatibility' });
    return route.fulfill({
      json: {
        ready: true,
        executed: false,
        checkedAt: new Date().toISOString(),
        qemuVersion: 'QEMU 11.1',
        host: { platform: 'win32', arch: 'x64' },
        probes: { devices: true, accelerators: true, machines: true },
        matrix: {
          devices: [
            {
              id: 'e1000',
              name: 'Intel e1000 网卡',
              available: false,
              evidence: 'QEMU -device help',
              reason: '未列出',
            },
          ],
          accelerators: [
            { id: 'whpx', name: 'WHPX 宿主加速器', available: true, evidence: '启动时暂停虚机探测' },
          ],
          machines: [{ id: 'q35', name: 'Q35 机器类型', available: true, evidence: 'QEMU -machine help' }],
        },
        current: {
          accelerator: 'whpx',
          networkCard: 'virtio-net-pci',
          selectedDevices: ['virtio-net-pci'],
          cpuTopology: null,
          memoryHotplug: null,
          compatible: true,
          issues: [],
        },
        limitation: '客户机驱动和应用行为未在此矩阵中验证。',
      },
    });
  });
  await page.reload();
  await page.getByRole('button', { name: '能力中心', exact: true }).click();
  const row = page.locator('.catalog-item').filter({ hasText: '硬件兼容矩阵' });
  await row.getByRole('button', { name: '检查' }).click();
  const matrix = page.getByRole('region', { name: '宿主硬件兼容矩阵' });
  await expect(matrix).toContainText('WHPX 宿主加速器');
  await expect(matrix).toContainText('Intel e1000 网卡');
  await expect(matrix).toContainText('配置与宿主探测相容');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: sandbox workbench creates isolated environments, executes, cancels and preserves logs after destruction
 * 协作入口 / Collaborators: `app`, `page.route`, `page.getByRole('button', { name: '沙箱工作台', exact: true }).click`, `page.getByRole`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('sandbox workbench creates isolated environments, executes, cancels and preserves logs after destruction', async ({
  page,
}) => {
  await app(page, ['sandbox']);
  let sandboxes: any[] = [],
    runs: any[] = [];
  await page.route('**/api/sandboxes', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
   * Result: No explicit result value; callers observe completion, state changes or an exception.
   * 验证场景 / Scenario: sandbox workbench creates isolated environments, executes, cancels and preserves logs after destruction
   * 协作入口 / Collaborators: `route.request().method`, `route.request`, `route.request().postDataJSON`, `expect(input.network).toBe`.
   */
  async (route) => {
    if (route.request().method() === 'POST') {
      const input = route.request().postDataJSON();
      expect(input.network).toBe('isolated');
      expect(input.storage).toBe('discard-on-stop');
      expect(input.onExpire).toBe('delete');
      expect(input.lifetimeMinutes).toBe(60);
      const created = {
        ...vm,
        ...input,
        name: input.name,
        expired: false,
        sandbox: {
          network: input.network,
          onExpire: input.onExpire,
          storage: input.storage,
          expiresAt: new Date(Date.now() + 3600000).toISOString(),
        },
      };
      sandboxes.push(created);
      await route.fulfill({ status: 201, json: created });
    } else await route.fulfill({ json: { sandboxes, runs } });
  });
  await page.route('**/api/vms/*/sandbox**', /**
   * 中文功能：改变测试状态或保存受控输入，为后续调用和故障分支安排条件。
   * English: Change test state or save controlled input to arrange conditions for later calls and fault branches.
   * 输入 / Inputs: route。
   * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
   * Result: No explicit result value; callers observe completion, state changes or an exception.
   * 验证场景 / Scenario: sandbox workbench creates isolated environments, executes, cancels and preserves logs after destruction
   * 状态影响 / State effects: `runs`, `sandboxes[0].status`, `sandboxes[0].poweredOn`, `sandboxes`, `runs[0].status`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request`, `request.url().endsWith`, `request.url`, `expect(request.postDataJSON().command).toBe`.
   */
  async (route) => {
    const request = route.request();
    if (request.url().endsWith('/run')) {
      expect(request.postDataJSON().command).toBe('printf sandbox-output');
      runs = [
        {
          id: 'test-job',
          vmId: vm.id,
          status: 'running',
          title: 'sandbox-demo · 沙箱命令',
          log: 'sandbox-output',
          startedAt: new Date().toISOString(),
        },
      ];
      sandboxes[0].status = 'running';
      sandboxes[0].poweredOn = true;
      await route.fulfill({ status: 202, json: runs[0] });
    } else {
      if (request.method() === 'DELETE') sandboxes = [];
      else {
        expect(request.postDataJSON().action).toBe('stop');
        sandboxes[0].status = 'stopped';
        sandboxes[0].poweredOn = false;
        runs[0].status = 'cancelled';
      }
      await route.fulfill({ json: { ok: true } });
    }
  });
  await page.getByRole('button', { name: '沙箱工作台', exact: true }).click();
  await expect(page.getByRole('heading', { name: '还没有沙箱' })).toBeVisible();
  await page.getByLabel('沙箱名称', { exact: true }).fill('sandbox-demo');
  await page.getByRole('combobox', { name: '磁盘写入策略', exact: true }).selectOption('discard-on-stop');
  await expect(page.getByText('每次沙箱停止都会丢弃本次磁盘改动', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: '创建沙箱', exact: true }).click();
  await expect(page.getByRole('heading', { name: '在 sandbox-demo 中执行' })).toBeVisible();
  await expect(page.getByText('临时 COW 工作区：此命令结束后丢弃磁盘改动', { exact: false })).toBeVisible();
  await page.getByRole('textbox', { name: 'Linux 命令', exact: true }).fill('printf sandbox-output');
  await page.getByRole('button', { name: '执行命令', exact: true }).click();
  await expect(page.getByLabel('操作日志')).toContainText('sandbox-output');
  await expect(page.getByRole('button', { name: '执行命令', exact: true })).toBeDisabled();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: 'artifacts/sandbox-desktop.png', fullPage: true });
  await page.getByRole('button', { name: '取消执行', exact: true }).click();
  await expect(page.locator('.job-block')).toContainText('已取消');
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: '销毁 sandbox-demo', exact: true }).click();
  await expect(page.getByRole('heading', { name: '还没有沙箱' })).toBeVisible();
  await expect(page.getByLabel('操作日志')).toContainText('sandbox-output');
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: sandbox page fits a phone and reports creation errors
 * 协作入口 / Collaborators: `page.setViewportSize`, `app`, `page.route`, `page.getByRole('button', { name: '沙箱工作台', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('sandbox page fits a phone and reports creation errors', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await app(page, ['sandbox']);
  await page.route('**/api/sandboxes', async (route) => {
    if (route.request().method() === 'POST')
      await route.fulfill({ status: 503, json: { error: '镜像尚未准备好' } });
    else await route.fulfill({ json: { sandboxes: [], runs: [] } });
  });
  await page.getByRole('button', { name: '沙箱工作台', exact: true }).click();
  await page.getByLabel('沙箱名称', { exact: true }).fill('sandbox-demo');
  await page.getByRole('button', { name: '创建沙箱', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('镜像尚未准备好');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(page.getByRole('navigation', { name: '主导航' }).locator('button').first()).toHaveCSS(
    'white-space',
    'nowrap',
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: 'artifacts/sandbox-mobile.png', fullPage: true });
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: retained execution details fit mobile screens with long commands and artifact names
 * 协作入口 / Collaborators: `page.setViewportSize`, `app`, `'long-output-'.repeat`, `'execution-report-'.repeat`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('retained execution details fit mobile screens with long commands and artifact names', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await app(page, ['sandbox']);
  const command = `printf ${'long-output-'.repeat(24)} > result.txt`;
  const name = 'execution-report-'.repeat(6) + '.txt';
  await page.route('**/api/sandboxes', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { sandboxes: [], runs: [ { id: 'retained-run', vmId: vm.id…`）。
   * Result: Return the branch-computed value (`route.fulfill({ json: { sandboxes: [], runs: [ { id: 'retained-run', vmId: vm.id…`).
   * 验证场景 / Scenario: retained execution details fit mobile screens with long commands and artifact names
   * 协作入口 / Collaborators: `route.fulfill`, `new Date().toISOString`, `'long-path/'.repeat`, `'a'.repeat`.
   */
  (route) =>
    route.fulfill({
      json: {
        sandboxes: [],
        runs: [
          {
            id: 'retained-run',
            vmId: vm.id,
            status: 'done',
            title: '沙箱命令',
            log: 'done',
            startedAt: new Date().toISOString(),
            execution: {
              command,
              cwd: '/workspace/' + 'long-path/'.repeat(8),
              timeoutSeconds: 300,
              requestedArtifacts: [name],
              outcome: 'success',
              exitCode: 0,
              timings: { bootMs: 3000, commandMs: 120, artifactsMs: 20, shutdownMs: 100, totalMs: 3240 },
              artifacts: [{ id: 'artifact', name, path: name, bytes: 10, sha256: 'a'.repeat(64) }],
            },
          },
        ],
      },
    }),
  );
  await page.getByRole('button', { name: '沙箱工作台', exact: true }).click();
  await expect(page.getByRole('heading', { name: '还没有沙箱' })).toBeVisible();
  await expect(page.getByLabel('执行命令', { exact: true })).toHaveText(command);
  await expect(page.getByRole('button', { name: '导出执行记录' })).toBeVisible();
  await expect(
    page.getByRole('button', { name: new RegExp(`下载 ${name.replaceAll('.', '\\.')}`) }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: 'artifacts/sandbox-record-mobile.png', fullPage: true });
});
