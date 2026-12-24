/** 汇总功能实现与验收状态，生成未完成功能清单文档；目录读取与报告生成本身不代表功能测试通过。
 * Summarize feature implementation and acceptance states into the unfinished-feature document; report generation itself does not prove feature tests passed. */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { featureCatalogView } from '../apps/controller/src/feature-suite.ts';
import { extendedFeatureCatalog } from '../apps/controller/src/extended-features.ts';
import { nextFeatureCatalog } from '../apps/controller/src/next-features.ts';

/** 把固定六列功能行转为字段对象，保持 ID、优先级和状态与目录一一对应。
 * Convert fixed six-column feature rows to named objects, preserving ID/priority/state correspondence. */
const convert = (rows: readonly (readonly string[])[]) =>
  rows.map(([id, name, category, priority, summary, state]) => ({
    id, name, category, priority, summary, state,
  }));
const groups = [
  { name: '第一批', file: 'apps/controller/src/feature-suite.ts', rows: featureCatalogView() },
  { name: '第二批', file: 'apps/controller/src/extended-features.ts', rows: convert(extendedFeatureCatalog) },
  { name: '第三批', file: 'apps/controller/src/next-features.ts', rows: convert(nextFeatureCatalog) },
];
const all = groups.flatMap((group) => group.rows);
const unfinished = all.filter((item) => item.state !== 'available');
/** 按给定状态筛选功能目录并返回条目数，用于报告汇总。
 * Count feature catalog entries matching the supplied state for report totals. */
const count = (rows: typeof all, state: string) => rows.filter((item) => item.state === state).length;

// Implementation and acceptance are independent: changing catalog state must
// never turn a deferred integration check or historical failure into a pass.
const acceptance = [
  {
    id: 'network-isolation',
    automatic: '已通过项目身份回执、网络释放、短时 SSH 会话退出和恢复期间取消等检查。',
    environment: 'Debian 12 的 X11 和 Wayland、Alpine 3.23.4 的 Wayland 通过冷启动恢复和停止清理。Alpine 的两个项目使用独立账号和网络命名空间，跨项目读取被拒绝。',
    scope: '项目独立网络命名空间、持久 UID 出站限制、托管入口归属和清理、重启恢复，以及完整只读状态检查。客户机管理员、其他 UID 和特权代理不在项目账号限制范围内。',
    verified: '[2.12.17](release-2.12.17.md) 的真实 Alpine 和 Ubuntu 24.04 客户机分别通过 5 项和 6 项检查，包括持久 UID、主目录、禁止执行挂载下的项目入口、取消清理、网络规则和冷启动。[2.12.18](release-2.12.18.md) 在 Debian 12 的 `/run` 禁止执行挂载下验证了项目桌面、X11 冷启动恢复、跨项目拒绝、独立窗口的 RFB 认证和清理。[2.12.20](release-2.12.20.md) 在 Alpine 3.23.4 和 Ubuntu 24.04.5 验证了项目桌面、跨项目访问拒绝、单应用窗口认证、目录映射和停止清理。',
    pending: '持续核对并发登录时的身份拒绝。本轮复现了 SSH 进程在校验中退出的情况，早期记录不足以确认所有历史拒绝的原因。',
    guide: 'project-network-isolation.md',
  },
  {
    id: 'ha-failover',
    automatic: '已通过见证重启、来源封锁、就绪与切流重试、目标写入保留和退役检查。',
    environment: '两台 Alpine 虚拟机和编译版见证服务完成本机接管演练。电源管理和流量端点由本机模拟。',
    scope: '本机故障接管、独立见证与 Redfish 隔离、精确副本启动、健康及切流、持久封锁与状态恢复、退出接管和自动回切。需要部署见证、目标、BMC 与流量端点。',
    verified: '[2.12.19](release-2.12.19.md) 验证首次接管时效、见证失联重试、关机复核、心跳乱序、退出确认、流量归属和回切。两台 Alpine 测试客户机验证了快照复制、见证重启、目标写入保留与持久退役，电源和流量控制端点由本机模拟。',
    pending: '独立物理第三节点、真实 BMC、健康与流量端点的完整故障及回切演练。',
    guide: 'ha-external-drill.md',
  },
  {
    id: 'clipboard-policy',
    automatic: '已通过规则上限、写入失败、收紧后断开连接，以及浏览器中的方向和持久化检查。',
    environment: 'Windows x64 和 x86 测试程序在私有窗口站通过 Win32、OLE、受控启动、重启和停用检查。Alpine 的 XWayland（Xlib、Qt）和原生 Wayland（Qt、GTK）通过双向文本传输、拒绝、恢复和停止清理。',
    scope: '网页和 noVNC、Windows x64/x86 Win32/OLE 及受控普通后代、显式启动的 Linux X11/Wayland 应用；支持方向、格式、大小、敏感文本和规则更新。既有未接入程序、受保护或打包应用与任意底层绕过不属于受管入口。',
    verified: '[2.12.16](release-2.12.16.md) 的 Windows x64 和 x86 原生组件在私有窗口站各通过 60 项 Win32/OLE 检查。[2.12.17](release-2.12.17.md) 在独立 Xvfb 和 Weston 环境分别通过 15 项和 21 项检查，另用受控传输验证规则乱序、重试和并发保存。[2.12.18](release-2.12.18.md) 从 Debian 12 项目桌面启动 X11 和 Wayland 应用，验证规则更新、停止清理、Wayland 目录映射和旧版资源升级。[2.12.20](release-2.12.20.md) 在 Ubuntu 的 Plasma X11 和 Alpine 的 XWayland 中验证 Xlib 与 Qt 之间的文本策略，两个发行版均验证了 Wayland 下 Qt 与 GTK 双向传输、拒绝、恢复与退出清理。',
    pending: '在获得授权的 Windows 商业应用与完整桌面环境中验证策略切换。Alpine 3.23.4 缺少独立 Plasma X11 会话入口。',
    guide: 'clipboard-policy.md',
  },
];

let output = `# 未完成功能清单\n\n根据当前工作区源码生成。最初基线为 \`c669881\`，其目录中有 200 条未完成记录。\n\n目前共 ${all.length} 条目录记录，其中 **${count(all, 'available')} 条已实现，${unfinished.length} 条实现未完成**（${count(all, 'planned')} 条规划、${count(all, 'experimental')} 条部分实现）。按标识去重后为 ${new Set(unfinished.map((item) => item.id)).size} 个未完成标识。不同条目的范围可能重叠。\n\n以上数字只统计源码目录中的实现状态。每条记录的自动化覆盖和实际环境验收需要单独核对。参见[实现记录](capability-completion.md)与[历史清单](feature-completion-history.md)。\n\n| 目录 | 总数 | 已实现 | 部分实现 | 规划 | 实现未完成 |\n| --- | ---: | ---: | ---: | ---: | ---: |\n`;
for (const group of groups)
  output += `| ${group.name} | ${group.rows.length} | ${count(group.rows, 'available')} | ${count(group.rows, 'experimental')} | ${count(group.rows, 'planned')} | ${group.rows.filter((item) => item.state !== 'available').length} |\n`;

output += '\n## 实现待办\n\n';
if (!unfinished.length) output += '当前目录中没有处于规划或部分实现状态的条目。\n';
for (const group of groups) {
  if (!group.rows.some((item) => item.state !== 'available')) continue;
  const source = await readFile(group.file, 'utf8');
  output += `\n### ${group.name}\n\n`;
  for (const item of group.rows.filter((item) => item.state !== 'available')) {
    const line = source.slice(0, source.indexOf("'" + item.id + "'")).split('\n').length;
    output += `- [ ] **${item.name}**（${item.priority} · ${item.state === 'planned' ? '规划' : '部分实现'}） · [\`${item.id}\`](../${group.file}#L${line}) — ${item.summary}\n`;
  }
}

// 将验证结果绑定到实际执行的版本，生成新目录时不自动更新验收结论。
// Keep evidence tied to the tested version even when the catalogue is regenerated.
const checkedRelease = '2.12.23';
output += `\n## 自动化验证与实际环境验收\n\n复核范围对应 ${checkedRelease} 版本。下表列出仍有环境限制的专项。历史验证保留原版本，不计入本次结果。\n\n`;
output += '| 专项 | 目录状态 | 自动化验证 | 实际环境验收 |\n| --- | --- | --- | --- |\n';
const checkedEntries = acceptance.map(entry => {
  const item = all.find(candidate => candidate.id === entry.id);
  if (!item) throw new Error(`Acceptance record has no catalog entry: ${entry.id}`);
  return { entry, item };
});
for (const { entry, item } of checkedEntries) {
  output += `| [${item.name}](${entry.guide}) | ${item.state === 'available' ? '已实现' : '仍待完成'} | ${entry.automatic} | ${entry.environment} |\n`;
}
output += '\n## 待验收项目与历史记录\n';
for (const { entry, item } of checkedEntries) {
  output += `\n### ${item.name}\n\n${entry.scope}\n\n- [ ] ${entry.pending}\n\n`;
  if (entry.verified) output += `**历史记录**　${entry.verified}\n`;
}
output += '\n## 运行环境\n\n- [ ] Windows 上的 Node.js 24.15.0 曾以 `0xC0000409` 退出。本轮验证了启动器记录原退出码、运行时和架构的行为，原生退出原因尚未确定。\n';
output += '\n执行 `npm run features:audit` 可重新生成此页。命令只读取功能目录和已登记的验证结论，不运行测试。\n';
await mkdir('development-docs/generated', { recursive: true });
await writeFile('development-docs/generated/unfinished-features.md', output);
console.log(`Unfinished implementation: ${unfinished.length}; implemented: ${count(all, 'available')}; catalog records: ${all.length}; deferred acceptance groups: ${acceptance.length}`);
