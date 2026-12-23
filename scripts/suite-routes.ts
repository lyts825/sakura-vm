import { learningHttpSchemas } from '../packages/contracts/src/contracts/learning-http.ts';
import { mediaHttpSchemas } from '../packages/contracts/src/contracts/media-http.ts';
import { flowHttpSchemas } from '../packages/contracts/src/contracts/flow-http.ts';
import { eventHttpSchemas } from '../packages/contracts/src/contracts/event-http.ts';
import { evaluationHttpSchemas } from '../packages/contracts/src/contracts/evaluation-http.ts';
import { databaseHttpSchemas } from '../packages/contracts/src/contracts/database-http.ts';
import { browserHttpSchemas } from '../packages/contracts/src/contracts/browser-http.ts';
/** 从逐方法校验器生成轻量清单元数据；--check 阻止过期的读写策略进入构建。 */
import { readFile, writeFile } from 'node:fs/promises';
import { supplyHttpSchemas } from '../packages/contracts/src/contracts/supply-http.ts';
import { localeHttpSchemas } from '../packages/contracts/src/contracts/locale-http.ts';
import { incidentHttpSchemas } from '../packages/contracts/src/contracts/incident-http.ts';
import { seventhHttpSchemas } from '../packages/contracts/src/contracts/seventh-http.ts';
import seventhCatalog from '../packages/contracts/src/seventh-catalog.json';
const suites = { ...seventhHttpSchemas, learning: learningHttpSchemas, media: mediaHttpSchemas, flow: flowHttpSchemas, event: eventHttpSchemas, browser: browserHttpSchemas, database: databaseHttpSchemas, evaluation: evaluationHttpSchemas, supply: supplyHttpSchemas, locale: localeHttpSchemas, incident: incidentHttpSchemas };
const roots: Record<string,string> = {
  ...Object.fromEntries(seventhCatalog.map(p=>[p.prefix,p.root.slice(p.prefix.length+1)])),
  flow: 'definitions',
  media: 'sources',
  learning: 'courses',
  event: 'contracts',
  browser: 'targets',
  database: 'sources',
  evaluation: 'datasets',
  supply: 'sources',
  locale: 'catalogs',
  incident: 'cases',
};
for (const [prefix, domain] of Object.entries(roots)) {
  const domains = suites[prefix as keyof typeof suites] as Record<string, Record<string, unknown>>;
  const methods = domains[domain];
  if (!methods || !('createWorkspace' in methods) || !('hostCapacity' in methods))
    throw new Error(`Suite root capacity contract is missing: ${prefix}-${domain}`);
}
const checking = process.argv.includes('--check');
// 新二十包共用的控制方法仅保存一次；成员仍从同一严格方法表生成完整声明。
const seventhPrefixes=new Set(seventhCatalog.map(pack=>pack.prefix));
const seventhMembers=Object.values(seventhHttpSchemas).flatMap(domains=>Object.entries(domains).filter(([name])=>name!=='exchange').map(([,methods])=>Object.fromEntries(Object.entries(methods).map(([name,value])=>[name,value.read]))));
const seventhBase=Object.fromEntries(Object.entries(seventhMembers[0]).filter(([name,read])=>seventhMembers.every(methods=>Object.hasOwn(methods,name)&&methods[name]===read)));
const baseSource='/** 由 scripts/suite-routes.ts 生成的共同控制策略；成员展开后仍保留完整路由。 */\nexport const seventhRouteBase='+JSON.stringify(seventhBase,null,2)+' as const;\n';
const baseTarget=new URL('../packages/contracts/src/contracts/seventh-routes-base.generated.ts',import.meta.url);
if(checking){if((await readFile(baseTarget,'utf8')).replaceAll('\r\n','\n')!==baseSource)throw new Error('Seventh route base is stale');}else await writeFile(baseTarget,baseSource);
const registrySource =
  '/** 由 scripts/suite-routes.ts 生成的轻量领域路由索引。 */\n' +
  Object.keys(suites)
    .map((prefix) => `import { ${prefix}RouteMetadata } from './${prefix}-routes.generated.ts';`)
    .join('\n') +
  '\nexport const suiteRouteRegistry = {\n' +
  Object.keys(suites)
    .map((prefix) => `  ${prefix}: ${prefix}RouteMetadata,`)
    .join('\n') +
  '\n} as const;\nexport const suiteRootRegistry = ' +
  JSON.stringify(
    Object.fromEntries(Object.entries(roots).map(([prefix, domain]) => [prefix, prefix + '-' + domain])),
    null,
    2,
  ) +
  ' as const;\n';
const registryTarget = new URL('../packages/contracts/src/contracts/suite-routes.registry.generated.ts', import.meta.url);
if (checking) {
  if ((await readFile(registryTarget, 'utf8')).replaceAll('\r\n', '\n') !== registrySource)
    throw new Error('Suite route registry is stale');
} else await writeFile(registryTarget, registrySource);
for (const [prefix, domains] of Object.entries(suites)) {
  const metadata = Object.fromEntries(
    Object.entries(domains as Record<string, Record<string, { read: boolean }>>).map(([domain, methods]) => [
      domain,
      Object.fromEntries(Object.entries(methods).map(([method, schema]) => [method, schema.read])),
    ]),
  );
  const shared=seventhPrefixes.has(prefix),literal=shared?'{' +Object.entries(metadata).map(([domain,methods])=>JSON.stringify(domain)+':'+(domain==='exchange'?JSON.stringify(methods):'{...seventhRouteBase,'+Object.entries(methods).filter(([name])=>!Object.hasOwn(seventhBase,name)).map(([name,read])=>JSON.stringify(name)+':'+read).join(',')+'}')).join(',')+'}':JSON.stringify(metadata,null,2);
  const source = `/** 由 scripts/suite-routes.ts 生成，禁止手工修改。 */\nimport { suiteRoutes, suiteHttp } from '../suite-routes.ts';\n${shared?"import { seventhRouteBase } from './seventh-routes-base.generated.ts';\n":''}export const ${prefix}RouteMetadata = ${literal} as const;\nexport type ${prefix[0].toUpperCase() + prefix.slice(1)}RouteDomain = keyof typeof ${prefix}RouteMetadata;\nexport const ${prefix}Routes = (domain: ${prefix[0].toUpperCase() + prefix.slice(1)}RouteDomain) => suiteRoutes('${prefix}', domain, ${prefix}RouteMetadata[domain]);\nexport const ${prefix}Http = (domain: ${prefix[0].toUpperCase() + prefix.slice(1)}RouteDomain) => suiteHttp('${prefix}', domain);\n`;
  const target = new URL(`../packages/contracts/src/contracts/${prefix}-routes.generated.ts`, import.meta.url);
  if (checking) {
    if ((await readFile(target, 'utf8')).replaceAll('\r\n', '\n') !== source)
      throw new Error(`Suite route metadata is stale: ${prefix}`);
  } else await writeFile(target, source);
}
const commands = Object.fromEntries(
  Object.entries(suites).map(([prefix, domains]) => [
    prefix,
    Object.fromEntries(
      Object.entries(domains as Record<string, Record<string, unknown>>).map(([domain, methods]) => [
        domain,
        Object.keys(methods).map((method) =>
          method.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase()),
        ),
      ]),
    ),
  ]),
);
const commandSource = `/** 由 scripts/suite-routes.ts 生成的固定 CLI 动作；禁止手工修改。 */\nexport const suiteCommands = Object.freeze(${JSON.stringify(commands, null, 2)});\n`;
const commandTarget = new URL('./suite-commands.generated.mjs', import.meta.url);
if (checking) {
  if ((await readFile(commandTarget, 'utf8')).replaceAll('\r\n', '\n') !== commandSource)
    throw new Error('Suite CLI commands are stale');
} else await writeFile(commandTarget, commandSource);
console.log(
  `Suite route metadata ${checking ? 'verified' : 'generated'}: ${Object.keys(suites).join(', ')}.`,
);
