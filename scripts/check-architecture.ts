/** 沿 TypeScript 导入图检查浏览器、服务、插件及网络边界，并核对打包脚本入口与受约束资源访问。
 * Inspect browser/service/plugin/network boundaries along the TypeScript import graph and verify packaged script entry points and constrained resource access. */
import { readdir, readFile } from 'node:fs/promises';
import { relative, resolve } from 'node:path';
import { isBuiltin } from 'node:module';
import ts from 'typescript';
import { networkBoundaryErrors } from './network-boundaries.ts';
import { resourceBoundaryErrors } from './resource-boundaries.ts';
import { pluginBoundaryErrors } from './plugin-boundaries.ts';
import { domainBoundaryErrors } from './domain-boundaries.ts';
import { moduleCandidates, moduleDependencies } from './module-dependencies.ts';

// Check eager value dependencies. Type imports and lazy plugin loading do not
// participate in module initialization and are deliberately excluded.
const roots = ['apps/controller/src', 'apps/web/src', 'packages/contracts/src', 'plugins'];
const files = (
  await Promise.all(
    roots.map(async (root) =>
      (await readdir(root, { recursive: true }))
        .filter((name) => /\.[cm]?[jt]sx?$/.test(name))
        .map((name) => resolve(root, name)),
    ),
  )
).flat();
const known = new Set(files);
/** 将源码绝对路径转为统一斜线的工作区相对诊断标签。
 * Format source paths as slash-normalized workspace-relative diagnostic labels. */
const label = (file: string) => relative(process.cwd(), file).replaceAll('\\', '/');
const graph = new Map<string, string[]>();
const runtimeGraph = new Map<string, string[]>();
const builtins = new Map<string, string[]>();
const unresolvedLoads = new Map<string, number[]>();
const errors: string[] = [];
const sources = new Map<string, ts.SourceFile>();
for (const file of files) {
  const source = ts.createSourceFile(file, await readFile(file, 'utf8'), ts.ScriptTarget.Latest, true);
  sources.set(file, source);
  const edges: string[] = [];
  const runtimeEdges: string[] = [];
  const nodeImports: string[] = [];
  const unresolved: number[] = [];
  for (const { specifier, eager, node } of moduleDependencies(source)) {
    if (!specifier) {
      unresolved.push(source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1);
      continue;
    }
    if (!specifier.startsWith('.')) {
      if (isBuiltin(specifier)) nodeImports.push(specifier);
      continue;
    }
    const target = moduleCandidates(file, specifier).find(candidate => known.has(candidate));
    if (!target) continue;
    runtimeEdges.push(target);
    if (eager) edges.push(target);
  }
  graph.set(file, edges);
  runtimeGraph.set(file, runtimeEdges);
  builtins.set(file, nodeImports);
  unresolvedLoads.set(file, unresolved);
}

// Follow client helper modules as well as entry points, so an intermediate
// plugin module cannot hide a browser-to-server dependency.
const browserVisited = new Set<string>();
/** 遍历浏览器运行时导入闭包，避免重复并报告 Node builtin 与服务端代码依赖。
 * Walk the browser runtime dependency closure once and report Node builtins/server-code imports. */
function visitBrowser(file: string) {
  if (browserVisited.has(file)) return;
  browserVisited.add(file);
  for (const line of unresolvedLoads.get(file) || [])
    errors.push(`${label(file)}:${line}: browser module dependencies must use statically declared paths`);
  for (const specifier of builtins.get(file) || [])
    errors.push(`${label(file)}: browser dependency on ${specifier}`);
  for (const target of runtimeGraph.get(file) || []) {
    if (label(target).startsWith('apps/controller/src/'))
      errors.push(`${label(file)}: browser runtime dependency on ${label(target)}`);
    else visitBrowser(target);
  }
}
for (const file of files) {
  const name = label(file);
  if (name.startsWith('apps/web/src/') || name.startsWith('packages/contracts/src/') || /^plugins\/[^/]+\/client\.tsx?$/.test(name))
    visitBrowser(file);
}

let next = 0;
const index = new Map<string, number>(),
  low = new Map<string, number>();
const stack: string[] = [],
  active = new Set<string>();
/** 用 Tarjan 索引/低链接与活动栈计算导入强连通分量，报告多节点或自环依赖。
 * Compute import strongly connected components with Tarjan indices/lowlinks/active stack, reporting cycles/self-loops. */
function visit(file: string) {
  index.set(file, next);
  low.set(file, next++);
  stack.push(file);
  active.add(file);
  for (const target of graph.get(file) || []) {
    if (!index.has(target)) {
      visit(target);
      low.set(file, Math.min(low.get(file)!, low.get(target)!));
    } else if (active.has(target)) low.set(file, Math.min(low.get(file)!, index.get(target)!));
  }
  if (low.get(file) !== index.get(file)) return;
  const component: string[] = [];
  let current: string;
  do {
    current = stack.pop()!;
    active.delete(current);
    component.push(label(current));
  } while (current !== file);
  if (component.length > 1 || graph.get(file)?.includes(file))
    errors.push(`Circular value dependencies: ${component.sort().join(', ')}`);
}
for (const file of files) if (!index.has(file)) visit(file);
// Unlike the initialization graph, network ownership also covers lazy imports,
// plugin server helpers, JS helpers, and every script shipped in the release.
const networkVisited = new Set<string>();
/** 从受约束源码递归检查网络导入，跳过已有独立校验的依赖/编译产物，并核实发行脚本实际闭包。
 * Recursively check source network imports, excluding independently checked dependencies/bundles and validating actual release-script closure. */
async function visitNetwork(file: string) {
  // Dependencies and generated bundles have their own adapter/build checks.
  // Scanning the compiled network core would also erase its source boundary.
  if (/^(?:\.vendor|\.sakura-server|\.sakura-witness|node_modules)\//.test(label(file))) return;
  if (networkVisited.has(file)) return;
  networkVisited.add(file);
  let source = sources.get(file);
  if (!source) {
    const code = await readFile(file, 'utf8').catch((error) => {
      // Linux reports ENOTDIR when a candidate appends /index.ts to an asset file.
      if (error.code === 'ENOENT' || error.code === 'EISDIR' || error.code === 'ENOTDIR') return undefined;
      throw error;
    });
    if (code === undefined) return;
    source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
    sources.set(file, source);
  }
  errors.push(...networkBoundaryErrors(label(file), source));
  errors.push(...resourceBoundaryErrors(label(file), source));
  errors.push(...pluginBoundaryErrors(label(file), source));
  errors.push(...domainBoundaryErrors(label(file), source));
  for (const { specifier } of moduleDependencies(source)) {
    if (!specifier?.startsWith('.')) continue;
    const candidates = moduleCandidates(file, specifier);
    const knownTarget = candidates.find((candidate) => sources.has(candidate));
    if (knownTarget) await visitNetwork(knownTarget);
    else
      for (const candidate of new Set(candidates)) {
        if (!/\.[cm]?[jt]sx?$/.test(candidate)) continue;
        await visitNetwork(candidate);
        if (sources.has(candidate)) break;
      }
  }
}
for (const file of files)
  if (label(file).startsWith('apps/controller/src/') || /^plugins\/[^/]+\/server\./.test(label(file)))
    await visitNetwork(file);
// Read the packaging list, so a newly shipped helper cannot be forgotten here.
const packaging = await readFile('scripts/package-release.mjs', 'utf8').catch((error) => {
  if (error.code === 'ENOENT') return '';
  throw error;
});
const releaseScripts = new Set([
  'setup.mjs',
  'cli.mjs',
  'development-cli.mjs',
  'native-open.mjs',
  'self-update.mjs',
  'launch.mjs',
  'ha-witness.ts',
]);
const packageSource = ts.createSourceFile('package-release.mjs', packaging, ts.ScriptTarget.Latest, true);
/** 从源码字符串常量收集固定 mjs 发行入口名，供安装布局依赖核对。
 * Collect fixed mjs release-entry names from source string literals for install-layout checks. */
function packagedScripts(node: ts.Node) {
  if (ts.isStringLiteralLike(node) && /^[a-z][a-z0-9-]*\.mjs$/.test(node.text)) releaseScripts.add(node.text);
  ts.forEachChild(node, packagedScripts);
}
packagedScripts(packageSource);
for (const name of releaseScripts) await visitNetwork(resolve('scripts', name));
if (errors.length) throw new Error(errors.join('\n'));
console.log(
  `Architecture verified: ${files.length} modules, no eager value dependency cycles, browser/server, domain dependency or managed-resource boundary violations.`,
);
