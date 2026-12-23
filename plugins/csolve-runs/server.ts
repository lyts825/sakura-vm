/** 求解任务：绑定本插件元数据、直接提供者和固定计算。 */
import type {PluginContext,PluginRoute} from '../../apps/controller/src/plugin-api.ts';
import {suiteAuthorize,suiteService,suiteRoute} from '../../apps/controller/src/suite-http.ts';
import {CsolveRuns} from '../../apps/controller/src/seventh-domains.generated.ts';
import {requiredSeventhComputePort} from '../../apps/controller/src/seventh-compute-port-required.ts';
import {seventhSchemas} from '../../packages/contracts/src/contracts/seventh-http.ts';
import {csolveRouteMetadata} from '../../packages/contracts/src/contracts/csolve-routes.generated.ts';
import {services} from './services.ts';
import {services as peer0} from '../csolve-spaces/services.ts';
import {services as peer1} from '../csolve-variables/services.ts';
import {services as peer2} from '../csolve-domains/services.ts';
import {services as peer3} from '../csolve-constraints/services.ts';
import {services as peer4} from '../csolve-objectives/services.ts';
import {services as peer5} from '../csolve-scenarios/services.ts';
export {manifest} from './manifest.ts';
const schemas=seventhSchemas('csolve-runs');
export async function activate(host:PluginContext){const service=new CsolveRuns('csolve-runs',host.capabilities.metadata.reference('state',()=>null),host.capabilities.metadata.reference('uploads',()=>null),suiteAuthorize(host),host.use(peer0.domain),{'csolve-spaces':host.use(peer0.domain),'csolve-variables':host.use(peer1.domain),'csolve-domains':host.use(peer2.domain),'csolve-constraints':host.use(peer3.domain),'csolve-objectives':host.use(peer4.domain),'csolve-scenarios':host.use(peer5.domain)},requiredSeventhComputePort(host.system.optional('constraintSolveSessions')),host.signal);host.provide(services.domain,suiteService(schemas,service));host.onDispose(()=>service.dispose());}
export const route=suiteRoute('csolve-runs',schemas,services.domain,csolveRouteMetadata['runs']);
export const httpHandlers:Record<string,PluginRoute>=Object.fromEntries(Object.keys(schemas).map(id=>[id,route]));
export const responseContracts=Object.fromEntries(Object.entries(schemas).map(([id,{response}])=>[id,{kind:'json' as const,statuses:[200],schema:response}]));
