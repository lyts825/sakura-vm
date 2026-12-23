/** 图分析档案：绑定本插件元数据、直接提供者和固定计算。 */
import type {PluginContext,PluginRoute} from '../../apps/controller/src/plugin-api.ts';
import {suiteAuthorize,suiteService,suiteRoute} from '../../apps/controller/src/suite-http.ts';
import {GraphdeskReports} from '../../apps/controller/src/seventh-domains.generated.ts';
import {requiredSeventhComputePort} from '../../apps/controller/src/seventh-compute-port-required.ts';
import {seventhSchemas} from '../../packages/contracts/src/contracts/seventh-http.ts';
import {graphdeskRouteMetadata} from '../../packages/contracts/src/contracts/graphdesk-routes.generated.ts';
import {services} from './services.ts';
import {services as peer0} from '../graphdesk-spaces/services.ts';
import {services as peer1} from '../graphdesk-projections/services.ts';
import {services as peer2} from '../graphdesk-runs/services.ts';
import {services as peer3} from '../graphdesk-comparisons/services.ts';
import {services as peer4} from '../graphdesk-annotations/services.ts';
import {services as peer5} from '../graphdesk-views/services.ts';
export {manifest} from './manifest.ts';
const schemas=seventhSchemas('graphdesk-reports');
export async function activate(host:PluginContext){const service=new GraphdeskReports('graphdesk-reports',host.capabilities.metadata.reference('state',()=>null),host.capabilities.metadata.reference('uploads',()=>null),suiteAuthorize(host),host.use(peer0.domain),{'graphdesk-spaces':host.use(peer0.domain),'graphdesk-projections':host.use(peer1.domain),'graphdesk-runs':host.use(peer2.domain),'graphdesk-comparisons':host.use(peer3.domain),'graphdesk-annotations':host.use(peer4.domain),'graphdesk-views':host.use(peer5.domain)},requiredSeventhComputePort(host.system.optional('relationGraphCompute')),host.signal);host.provide(services.domain,suiteService(schemas,service));host.onDispose(()=>service.dispose());}
export const route=suiteRoute('graphdesk-reports',schemas,services.domain,graphdeskRouteMetadata['reports']);
export const httpHandlers:Record<string,PluginRoute>=Object.fromEntries(Object.keys(schemas).map(id=>[id,route]));
export const responseContracts=Object.fromEntries(Object.entries(schemas).map(([id,{response}])=>[id,{kind:'json' as const,statuses:[200],schema:response}]));
