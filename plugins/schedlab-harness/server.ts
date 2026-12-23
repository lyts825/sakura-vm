/** 固定调度器：绑定本插件元数据、直接提供者和固定计算。 */
import type {PluginContext,PluginRoute} from '../../apps/controller/src/plugin-api.ts';
import {suiteAuthorize,suiteService,suiteRoute} from '../../apps/controller/src/suite-http.ts';
import {SchedlabHarness} from '../../apps/controller/src/seventh-domains.generated.ts';
import {requiredSeventhComputePort} from '../../apps/controller/src/seventh-compute-port-required.ts';
import {seventhSchemas} from '../../packages/contracts/src/contracts/seventh-http.ts';
import {schedlabRouteMetadata} from '../../packages/contracts/src/contracts/schedlab-routes.generated.ts';
import {services} from './services.ts';
import {services as peer0} from '../schedlab-spaces/services.ts';
import {services as peer1} from '../schedlab-rules/services.ts';
import {services as peer2} from '../schedlab-policies/services.ts';
import {services as peer3} from '../schedlab-workloads/services.ts';
import {services as peer4} from '../schedlab-scenarios/services.ts';
export {manifest} from './manifest.ts';
const schemas=seventhSchemas('schedlab-harness');
export async function activate(host:PluginContext){const service=new SchedlabHarness('schedlab-harness',host.capabilities.metadata.reference('state',()=>null),host.capabilities.metadata.reference('uploads',()=>null),suiteAuthorize(host),host.use(peer0.domain),{'schedlab-spaces':host.use(peer0.domain),'schedlab-rules':host.use(peer1.domain),'schedlab-policies':host.use(peer2.domain),'schedlab-workloads':host.use(peer3.domain),'schedlab-scenarios':host.use(peer4.domain)},requiredSeventhComputePort(host.system.optional('scheduleModelCompute')),host.signal,host.system.optional('schedulerProbeSessions'),host.system.optional('imageAssets'));host.provide(services.domain,suiteService(schemas,service));host.onDispose(()=>service.dispose());}
export const route=suiteRoute('schedlab-harness',schemas,services.domain,schedlabRouteMetadata['harness']);
export const httpHandlers:Record<string,PluginRoute>=Object.fromEntries(Object.keys(schemas).map(id=>[id,route]));
export const responseContracts=Object.fromEntries(Object.entries(schemas).map(([id,{response}])=>[id,{kind:'json' as const,statuses:[200],schema:response}]));
