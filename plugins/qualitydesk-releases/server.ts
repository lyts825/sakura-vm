/** 批次放行：绑定本插件元数据、直接提供者和固定计算。 */
import type {PluginContext,PluginRoute} from '../../apps/controller/src/plugin-api.ts';
import {suiteAuthorize,suiteService,suiteRoute} from '../../apps/controller/src/suite-http.ts';
import {QualitydeskReleases} from '../../apps/controller/src/seventh-domains.generated.ts';
import {requiredSeventhComputePort} from '../../apps/controller/src/seventh-compute-port-required.ts';
import {seventhSchemas} from '../../packages/contracts/src/contracts/seventh-http.ts';
import {qualitydeskRouteMetadata} from '../../packages/contracts/src/contracts/qualitydesk-routes.generated.ts';
import {services} from './services.ts';
import {services as peer0} from '../qualitydesk-spaces/services.ts';
import {services as peer1} from '../qualitydesk-partitions/services.ts';
import {services as peer2} from '../qualitydesk-runs/services.ts';
import {services as peer3} from '../qualitydesk-findings/services.ts';
import {services as peer4} from '../qualitydesk-reconciliation/services.ts';
import {services as peer5} from '../qualitydesk-exceptions/services.ts';
export {manifest} from './manifest.ts';
const schemas=seventhSchemas('qualitydesk-releases');
export async function activate(host:PluginContext){const service=new QualitydeskReleases('qualitydesk-releases',host.capabilities.metadata.reference('state',()=>null),host.capabilities.metadata.reference('uploads',()=>null),suiteAuthorize(host),host.use(peer0.domain),{'qualitydesk-spaces':host.use(peer0.domain),'qualitydesk-partitions':host.use(peer1.domain),'qualitydesk-runs':host.use(peer2.domain),'qualitydesk-findings':host.use(peer3.domain),'qualitydesk-reconciliation':host.use(peer4.domain),'qualitydesk-exceptions':host.use(peer5.domain)},requiredSeventhComputePort(host.system.optional('batchQualityCompute')),host.signal);host.provide(services.domain,suiteService(schemas,service));host.onDispose(()=>service.dispose());}
export const route=suiteRoute('qualitydesk-releases',schemas,services.domain,qualitydeskRouteMetadata['releases']);
export const httpHandlers:Record<string,PluginRoute>=Object.fromEntries(Object.keys(schemas).map(id=>[id,route]));
export const responseContracts=Object.fromEntries(Object.entries(schemas).map(([id,{response}])=>[id,{kind:'json' as const,statuses:[200],schema:response}]));
