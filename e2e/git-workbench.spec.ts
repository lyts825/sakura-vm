/**
 * 模块职责：浏览器回归模块，围绕 `git-workbench` 组织输入、可观察结果与失败边界；用例标题和断言定义最终验收条件。
 * Module: Browser regression for `git-workbench`. Arrange inputs, observable results and failure boundaries; case titles and assertions define acceptance.
 * 阅读方式：先看本模块的情景与夹具，再沿具名辅助函数、受控接口和复杂回调阅读；测试替身与模型不构成真实资源隔离的证明。
 * Reading guide: Start with cases/fixtures, then follow named helpers, controlled interfaces and complex callbacks. Test substitutes and models do not attest real resource isolation.
 * 重点情景 / Key scenarios: Git conflict choices show deleted and retained sides and submit reviewed index tokens; remote controls select the upstream, submit explicit targets and stay busy before polling catches up.
 */
import { expect, test, type Page } from '@playwright/test';
import type { GitChange } from '../packages/contracts/src/git';
import type { JobView } from '../apps/controller/src/jobs';

const vmId = '11111111-1111-4111-8111-111111111111';

/**
 * 中文功能：装配本组用例的受控依赖和可观察状态，返回用例需要的操作入口。
 * English: Assemble controlled dependencies and observable state for this suite, returning the operations used by its cases.
 * 输入 / Inputs: page: Page。
 * 结果：返回受控对象，公开字段包括 `state, submissions, cancelled, staleJobs, finish, refresh`；各分支以实际返回对象为准。
 * Result: Return a controlled object exposing fields such as `state, submissions, cancelled, staleJobs, finish, refresh`; the actual branch determines its shape.
 * 协作入口 / Collaborators: `['origin', 'upstream'].flatMap`, `page.route`, `page.goto`, `page.getByRole('tab', { name: 'Git', exact: true }).click`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
async function workbench(page: Page) {
  const state = {
    projectId: 'default',
    repository: true,
    branch: 'local-topic',
    detached: false,
    hasCommits: true,
    branches: ['local-topic'],
    history: [],
    changes: [] as GitChange[],
    conflicts: [] as string[],
    operation: null as string | null,
    remotes: ['origin', 'upstream'].flatMap((name) =>
      ['(fetch)', '(push)'].map((kind) => ({ name, kind, url: `https://example.test/${name}.git` })),
    ),
    upstream: { name: 'upstream/release', remote: 'upstream', branch: 'release' },
    divergence: [0, 1],
    job: null as JobView | null,
  };
  const submissions: { value: any; project: string | null }[] = [];
  const cancelled: string[] = [];
  let retainOldJob = false;
  let latestJob: JobView;
  await page.route('**/api/**', /**
   * 中文功能：提供本组用例使用的执行、请求或启动入口，按受控状态生成结果、事件或失败。
   * English: Provide the execution, request or launch entry used by this suite, producing results, events or failures from controlled state.
   * 输入 / Inputs: route。
   * 结果：返回分支计算值（`route.fulfill({ json: { enabled: false, session: { configured: false, enabled: f… / route.fulfill({ status: 202, json: latestJob })`），以 Promise 交付。
   * Result: Return the branch-computed value (`route.fulfill({ json: { enabled: false, session: { configured: false, enabled: f… / route.fulfill({ status: 202, json: latestJob })`) through a Promise.
   * 状态影响 / State effects: `latestJob`, `state.job`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
   * 协作入口 / Collaborators: `route.request().url`, `route.request`, `route.fulfill`, `path.endsWith`.
   */
  async (route) => {
    const url = new URL(route.request().url()),
      path = url.pathname;
    if (path === '/api/access/status') return route.fulfill({ json: { enabled: false,
      session: { configured: false, enabled: false, locked: false, idleMinutes: 15,
        retryAfterSeconds: 0 } } });
    if (path.endsWith('/git')) {
      if (route.request().method() === 'POST') {
        submissions.push({ value: route.request().postDataJSON(), project: url.searchParams.get('project') });
        latestJob = {
          id: `job-${submissions.length}`,
          status: 'running',
          action: submissions.at(-1)!.value.action,
          log: '',
          // Distinct jobs can share a timestamp; the accepted id must still win over an old poll.
          startedAt: '2026-01-01T00:00:00.000Z',
        };
        if (!retainOldJob) state.job = latestJob;
        return route.fulfill({ status: 202, json: latestJob });
      }
      if (url.searchParams.has('choices'))
        return route.fulfill({ json: {
          path: url.searchParams.get('choices'), base: null,
          ours: { mode: '100644', oid: 'a'.repeat(40) }, theirs: null,
          worktree: 'file', expectedIndex: 'b'.repeat(64), expectedWorktree: 'c'.repeat(64),
        } });
      if (url.searchParams.has('path'))
        return route.fulfill({ json: { diff: 'file difference', truncated: false } });
      return route.fulfill({ json: state });
    }
    if (path.includes('/jobs/') && path.endsWith('/cancel')) {
      cancelled.push(path);
      state.job = { ...latestJob, status: 'cancelled', error: '操作已取消' };
      return route.fulfill({ json: { ok: true } });
    }
    const data =
      path === '/api/bootstrap'
        ? { token: 'test-token' }
        : path === '/api/vms'
          ? [
              {
                id: vmId,
                name: 'Git VM',
                memoryMiB: 512,
                cpus: 2,
                diskGiB: 8,
                accelerator: 'auto',
                distro: 'alpine',
                template: 'none',
                forwards: [],
                snapshots: [],
                status: 'running',
                poweredOn: true,
                createdAt: new Date().toISOString(),
              },
            ]
          : path === '/api/system'
            ? { plugins: ['projects', 'git'], version: 'test', nativeHost: true }
            : path.endsWith('/projects')
              ? { active: 'default', projects: [{ id: 'default', name: '默认项目' }] }
              : {};
    return route.fulfill({ json: data });
  });
  await page.goto('/');
  await page.getByRole('tab', { name: 'Git', exact: true }).click();
  await expect(page.getByRole('heading', { name: '远程同步' })).toBeVisible();
  return {
    state,
    submissions,
    cancelled,
    /**
     * 中文功能：改变测试状态或保存受控输入，为后续调用和故障分支安排条件。
     * English: Change test state or save controlled input to arrange conditions for later calls and fault branches.
     * 输入 / Inputs: 无 / none。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 状态影响 / State effects: `retainOldJob`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
     */
    staleJobs: () => {
      retainOldJob = true;
    },
    /**
     * 中文功能：改变测试状态或保存受控输入，为后续调用和故障分支安排条件。
     * English: Change test state or save controlled input to arrange conditions for later calls and fault branches.
     * 输入 / Inputs: status: JobView['status']; error: string。
     * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
     * Result: No explicit result value; callers observe completion, state changes or an exception.
     * 状态影响 / State effects: `state.job`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
     */
    finish: (status: JobView['status'], error?: string) => {
      state.job = { ...latestJob, status, error };
    },
    /**
     * 中文功能：完成本组用例中的受控步骤；效果通过调用记录、状态或断言观察。
     * English: Perform a controlled step in this suite; its effects are observed through call records, state or assertions.
     * 输入 / Inputs: 无 / none。
     * 结果：返回分支计算值（`page.getByRole('button', { name: '刷新 Git', exact: true }).click()`）。
     * Result: Return the branch-computed value (`page.getByRole('button', { name: '刷新 Git', exact: true }).click()`).
     * 协作入口 / Collaborators: `page.getByRole('button', { name: '刷新 Git', exact: true }).click`, `page.getByRole`.
     */
    refresh: () => page.getByRole('button', { name: '刷新 Git', exact: true }).click(),
  };
}

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: Git conflict choices show deleted and retained sides and submit reviewed index tokens
 * 状态影响 / State effects: `f.state.changes`, `f.state.conflicts`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
 * 协作入口 / Collaborators: `workbench`, `f.refresh`, `page.getByRole('button', { name: '选择版本 deleted.txt' }).click`, `page.getByRole`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('Git conflict choices show deleted and retained sides and submit reviewed index tokens', async ({ page }) => {
  const f = await workbench(page);
  f.state.changes = [{ path: 'deleted.txt', index: 'U', worktree: 'U' }];
  f.state.conflicts = ['deleted.txt'];
  await f.refresh();
  await page.getByRole('button', { name: '选择版本 deleted.txt' }).click();
  await expect(page.getByRole('heading', { name: '选择冲突版本：deleted.txt' })).toBeVisible();
  await expect(page.getByRole('button', { name: /采用传入版本（删除）/ })).toBeVisible();
  await page.getByRole('button', { name: /采用传入版本（删除）/ }).click();
  await expect.poll(() => f.submissions.at(-1)?.value).toEqual({
    action: 'resolve-choice', path: 'deleted.txt', choice: 'theirs',
    expectedIndex: 'b'.repeat(64), expectedWorktree: 'c'.repeat(64),
  });
  f.finish('done');
  await f.refresh();
  await expect(page.getByRole('heading', { name: '选择冲突版本：deleted.txt' })).toBeHidden();
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: remote controls select the upstream, submit explicit targets and stay busy before polling catches up
 * 协作入口 / Collaborators: `workbench`, `expect(page.getByRole('combobox', { name: '远程仓库', exact: true })).toHaveVal…`, `expect`, `page.getByRole`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('remote controls select the upstream, submit explicit targets and stay busy before polling catches up', async ({
  page,
}) => {
  const f = await workbench(page);
  await expect(page.getByRole('combobox', { name: '远程仓库', exact: true })).toHaveValue('upstream');
  await expect(page.getByLabel('目标远程分支')).toHaveValue('release');
  f.staleJobs();
  await page.getByRole('button', { name: '获取更新', exact: true }).click();
  await expect
    .poll(() => f.submissions)
    .toEqual([{ value: { action: 'fetch', remote: 'upstream' }, project: 'default' }]);
  await expect(page.getByRole('button', { name: '推送当前分支', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: '获取更新', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: '取消 Git 任务', exact: true })).toBeVisible();
  f.finish('done');
  await f.refresh();
  await expect(page.getByRole('button', { name: '快进拉取', exact: true })).toBeEnabled();
  await page.getByRole('combobox', { name: '远程仓库', exact: true }).selectOption('origin');
  await expect(page.getByLabel('目标远程分支')).toHaveValue('local-topic');
  await page.getByLabel('目标远程分支').fill('review/topic');
  await f.refresh();
  await expect(page.getByLabel('目标远程分支')).toHaveValue('review/topic');
  await page.getByRole('button', { name: '推送当前分支', exact: true }).click();
  await expect
    .poll(() => f.submissions.at(-1)?.value)
    .toEqual({ action: 'push', remote: 'origin', branch: 'review/topic' });
  f.finish('error', '推送被拒绝：远程分支包含本地尚未整合的提交。请获取更新并手动整合分叉后重试。');
  await f.refresh();
  await expect(page.getByRole('alert').filter({ hasText: '推送被拒绝' })).toBeVisible();
  await expect(page.getByRole('button', { name: '推送当前分支', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: '快进拉取', exact: true }).click();
  await expect
    .poll(() => f.submissions.at(-1)?.value)
    .toEqual({ action: 'pull', remote: 'origin', branch: 'review/topic' });
  await page.getByRole('button', { name: '取消 Git 任务', exact: true }).click();
  await expect.poll(() => f.cancelled).toEqual(['/api/jobs/job-3/cancel']);
  await expect(page.getByText('操作已取消', { exact: true })).toBeVisible();
});

/**
 * 中文功能：执行该回归情景的输入安排、业务调用和断言，核对下述场景的实际结果。
 * English: Arrange inputs, invoke the subject and assert actual results for the regression scenario below.
 * 输入 / Inputs: { page, }。
 * 结果：没有显式结果值；调用者观察执行完成、状态变化或异常。
 * Result: No explicit result value; callers observe completion, state changes or an exception.
 * 验证场景 / Scenario: conflicts, unfinished operations, dirty work and detached or unborn branches explain blocked actions
 * 状态影响 / State effects: `f.state.changes`, `f.state.conflicts`, `f.state.operation`, `f.state.detached`, `f.state.branch`；仅以实际赋值及本组夹具归属为准 / Follow the assignments and ownership of this fixture.
 * 协作入口 / Collaborators: `workbench`, `page.getByRole`, `f.refresh`, `expect(page.getByRole('alert').filter({ hasText: '未解决的文件冲突' })).toContainTe…`.
 * 设计思路：按源码中的等待顺序推进受控步骤，测试可在各异步边界安排响应、取消或状态变化。
 * Design: Advance controlled steps in the source await order, allowing responses, cancellation or state changes to be arranged at asynchronous boundaries.
 */
test('conflicts, unfinished operations, dirty work and detached or unborn branches explain blocked actions', async ({
  page,
}) => {
  const f = await workbench(page);
  const pull = page.getByRole('button', { name: '快进拉取', exact: true });
  const push = page.getByRole('button', { name: '推送当前分支', exact: true });
  const fetch = page.getByRole('button', { name: '获取更新', exact: true });
  f.state.changes = [{ path: 'conflict.txt', index: 'U', worktree: 'U' }];
  f.state.conflicts = ['conflict.txt'];
  f.state.operation = 'MERGE_HEAD';
  await f.refresh();
  await expect(page.getByRole('alert').filter({ hasText: '未解决的文件冲突' })).toContainText('conflict.txt');
  await expect(page.getByRole('button', { name: '标记已解决（暂存）', exact: true })).toBeVisible();
  await expect(pull).toBeDisabled();
  await expect(push).toBeDisabled();
  await expect(fetch).toBeEnabled();
  await page.getByLabel('提交说明').fill('resolve');
  await expect(page.getByRole('button', { name: '提交暂存改动', exact: true })).toBeDisabled();
  f.state.changes = [];
  f.state.conflicts = [];
  await f.refresh();
  await expect(page.getByRole('heading', { name: 'Git 操作尚未结束' })).toBeVisible();
  await expect(push).toBeDisabled();
  f.state.operation = null;
  f.state.changes = [{ path: 'new.txt', index: '?', worktree: '?' }];
  await f.refresh();
  await expect(pull).toBeDisabled();
  await expect(push).toBeEnabled();
  f.state.changes = [];
  f.state.detached = true;
  f.state.branch = '(detached HEAD)';
  await f.refresh();
  await expect(page.getByText('detached HEAD：请先切换到本地分支再拉取或推送。')).toBeVisible();
  await expect(push).toBeDisabled();
  f.state.detached = false;
  f.state.hasCommits = false;
  f.state.branch = 'main';
  await f.refresh();
  await expect(page.getByText('请先创建首次提交，再拉取或推送。')).toBeVisible();
  await expect(pull).toBeDisabled();
  f.state.hasCommits = true;
  f.state.divergence = [1, 2];
  await f.refresh();
  await expect(page.getByRole('alert').filter({ hasText: '历史已分叉' })).toBeVisible();
  f.state.remotes = [];
  await f.refresh();
  await expect(fetch).toBeDisabled();
  await expect(push).toBeDisabled();
});
