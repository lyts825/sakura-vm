/** 汇总功能实现与验收状态，生成未完成功能清单文档；目录读取与报告生成本身不代表功能测试通过。
 * Summarize feature implementation and acceptance states into the unfinished-feature document; report generation itself does not prove feature tests passed. */
import { readFile, writeFile } from 'node:fs/promises';
import { featureCatalogView } from '../server/feature-suite.ts';
import { extendedFeatureCatalog } from '../server/extended-features.ts';
import { nextFeatureCatalog } from '../server/next-features.ts';

/** 把固定六列功能行转为字段对象，保持 ID、优先级和状态与目录一一对应。
 * Convert fixed six-column feature rows to named objects, preserving ID/priority/state correspondence. */
const convert = (rows: readonly (readonly string[])[]) =>
  rows.map(([id, name, category, priority, summary, state]) => ({
    id, name, category, priority, summary, state,
  }));
const groups = [
  { name: '第一批', file: 'server/feature-suite.ts', rows: featureCatalogView() },
  { name: '第二批', file: 'server/extended-features.ts', rows: convert(extendedFeatureCatalog) },
  { name: '第三批', file: 'server/next-features.ts', rows: convert(nextFeatureCatalog) },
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
    scope: '项目独立网络命名空间、持久 UID 出站限制、托管入口归属和清理、重启恢复，以及完整只读状态检查。客户机管理员、其他 UID 和特权代理不在项目账号限制范围内。',
    verified: '[2.12.17](release-2.12.17.md) 的真实 Alpine 和 Ubuntu 24.04 客户机分别通过 5 项和 6 项检查，包括持久 UID、主目录、禁止执行挂载下的项目入口、取消清理、网络规则和冷启动。[2.12.18](release-2.12.18.md) 在 Debian 12 的 `/run` 禁止执行挂载下验证了项目桌面、X11 冷启动恢复、跨项目拒绝、独立窗口的 RFB 认证和清理。[2.12.20](release-2.12.20.md) 在 Alpine 3.23.4 和 Ubuntu 24.04.5 验证了项目桌面、跨项目访问拒绝、单应用窗口认证、目录映射和停止清理。',
    pending: 'Debian 和 Alpine 各有过桌面身份校验拒绝，具体原因仍待核实。已增加固定错误码，保持原校验要求。',
    guide: 'project-network-isolation.md',
  },
  {
    id: 'ha-failover',
    scope: '本机故障接管、独立见证与 Redfish 隔离、精确副本启动、健康及切流、持久封锁与状态恢复、退出接管和自动回切。需要部署见证、目标、BMC 与流量端点。',
    verified: '[2.12.19](release-2.12.19.md) 验证首次接管时效、见证失联重试、关机复核、心跳乱序、退出确认、流量归属和回切。两台 Alpine 测试客户机验证了快照复制、见证重启、目标写入保留与持久退役，电源和流量控制端点由本机模拟。',
    pending: '独立物理第三节点、真实 BMC、健康与流量端点的完整故障及回切演练。',
    guide: 'ha-external-drill.md',
  },
  {
    id: 'clipboard-policy',
    scope: '网页和 noVNC、Windows x64/x86 Win32/OLE 及受控普通后代、显式启动的 Linux X11/Wayland 应用；支持方向、格式、大小、敏感文本和规则更新。既有未接入程序、受保护或打包应用与任意底层绕过不属于受管入口。',
    verified: '[2.12.16](release-2.12.16.md) 的 Windows x64 和 x86 原生组件在私有窗口站各通过 60 项 Win32/OLE 检查。[2.12.17](release-2.12.17.md) 在独立 Xvfb 和 Weston 环境分别通过 15 项和 21 项检查，另用受控传输验证规则乱序、重试和并发保存。[2.12.18](release-2.12.18.md) 从 Debian 12 项目桌面启动 X11 和 Wayland 应用，验证规则更新、停止清理、Wayland 目录映射和旧版资源升级。[2.12.20](release-2.12.20.md) 在 Ubuntu 的 Plasma X11 和 Alpine 的 XWayland 中验证 Xlib 与 Qt 之间的文本策略，两个发行版均验证了 Wayland 下 Qt 与 GTK 双向传输、拒绝、恢复与退出清理。',
    pending: 'Windows 商业应用及完整桌面集成。实测的 Alpine 3.23.4 没有独立 Plasma X11 会话入口，X11 应用通过 XWayland 验证。',
    guide: 'clipboard-policy.md',
  },
];

let output = `# 未完成功能清单\n\n根据当前工作区源码生成。最初基线为 \`c669881\`，其目录中有 200 条未完成记录。\n\n目前共 ${all.length} 条目录记录，其中 **${count(all, 'available')} 条已实现，${unfinished.length} 条实现未完成**（${count(all, 'planned')} 条规划、${count(all, 'experimental')} 条部分实现）。按标识去重后为 ${new Set(unfinished.map((item) => item.id)).size} 个未完成标识；不同条目仍有范围重叠。\n\n实现完成表示目录描述范围内已有实际功能流程，不代表所有环境已经验收或安装依赖。各专项按实际执行结果记录；下方待验收项目不会计为测试通过。实际改动见 [本轮实现记录](capability-completion.md)，原失败和历史验证见 [历史清单](feature-completion-history.md)。\n\n| 目录 | 总数 | 已实现 | 部分实现 | 规划 | 实现未完成 |\n| --- | ---: | ---: | ---: | ---: | ---: |\n`;
for (const group of groups)
  output += `| ${group.name} | ${group.rows.length} | ${count(group.rows, 'available')} | ${count(group.rows, 'experimental')} | ${count(group.rows, 'planned')} | ${group.rows.filter((item) => item.state !== 'available').length} |\n`;

output += '\n## 实现待办\n\n';
if (!unfinished.length) output += '目录声明范围内无剩余实现待办。后续测试发现的缺陷仍需修复。\n';
for (const group of groups) {
  if (!group.rows.some((item) => item.state !== 'available')) continue;
  const source = await readFile(group.file, 'utf8');
  output += `\n### ${group.name}\n\n`;
  for (const item of group.rows.filter((item) => item.state !== 'available')) {
    const line = source.slice(0, source.indexOf("'" + item.id + "'")).split('\n').length;
    output += `- [ ] **${item.name}**（${item.priority} · ${item.state === 'planned' ? '规划' : '部分实现'}） · [\`${item.id}\`](../${group.file}#L${line}) — ${item.summary}\n`;
  }
}

output += '\n## 本轮收尾范围与待验收\n\n已执行的专项注明版本与范围；待验收项目保持未勾选。旧版本的成功记录不能代替当前构建验收。\n';
for (const entry of acceptance) {
  const item = all.find((candidate) => candidate.id === entry.id);
  if (!item) throw new Error(`Acceptance record has no catalog entry: ${entry.id}`);
  output += `\n### ${item.name}\n\n- 实现状态：${item.state === 'available' ? '已实现' : '仍待完成'}。\n- 范围：${entry.scope}\n`;
  if (entry.verified) output += `- 已验证：${entry.verified}\n`;
  output += `- [ ] 待验收：${entry.pending}\n- 使用与部署：[相关文档](${entry.guide})。\n`;
}
output += '\n重新生成：`npm run features:audit`。该命令只读取目录并生成文档，不运行功能测试。\n';
await writeFile('docs/unfinished-features.md', output);
console.log(`Unfinished implementation: ${unfinished.length}; implemented: ${count(all, 'available')}; catalog records: ${all.length}; deferred acceptance groups: ${acceptance.length}`);
