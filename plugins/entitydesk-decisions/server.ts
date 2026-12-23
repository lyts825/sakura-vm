/** 人工裁决：绑定本插件元数据、直接提供者和固定计算。 */
import type {PluginContext,PluginRoute} from '../../apps/controller/src/plugin-api.ts';
import {suiteAuthorize,suiteService,suiteRoute} from '../../apps/controller/src/suite-http.ts';
import {EntitydeskDecisions} from '../../apps/controller/src/seventh-domains.generated.ts';
import {requiredSeventhComputePort} from '../../apps/controller/src/seventh-compute-port-required.ts';
import {seventhSchemas} from '../../packages/contracts/src/contracts/seventh-http.ts';
import {entitydeskRouteMetadata} from '../../packages/contracts/src/contracts/entitydesk-routes.generated.ts';
import {services} from './services.ts';
import {services as peer0} from '../entitydesk-spaces/services.ts';
import {services as peer1} from '../entitydesk-sources/services.ts';
import {services as peer2} from '../entitydesk-candidates/services.ts';
import {services as peer3} from '../entitydesk-constraints/services.ts';
import {services as peer4} from '../entitydesk-clusters/services.ts';
export {manifest} from './manifest.ts';
const schemas=seventhSchemas('entitydesk-decisions');
export async function activate(host:PluginContext){const service=new EntitydeskDecisions('entitydesk-decisions',host.capabilities.metadata.reference('state',()=>null),host.capabilities.metadata.reference('uploads',()=>null),suiteAuthorize(host),host.use(peer0.domain),{'entitydesk-spaces':host.use(peer0.domain),'entitydesk-sources':host.use(peer1.domain),'entitydesk-candidates':host.use(peer2.domain),'entitydesk-constraints':host.use(peer3.domain),'entitydesk-clusters':host.use(peer4.domain)},requiredSeventhComputePort(host.system.optional('entityMatchingCompute')),host.signal);host.provide(services.domain,suiteService(schemas,service));host.onDispose(()=>service.dispose());}
export const route=suiteRoute('entitydesk-decisions',schemas,services.domain,entitydeskRouteMetadata['decisions']);
export const httpHandlers:Record<string,PluginRoute>=Object.fromEntries(Object.keys(schemas).map(id=>[id,route]));
export const responseContracts=Object.fromEntries(Object.entries(schemas).map(([id,{response}])=>[id,{kind:'json' as const,statuses:[200],schema:response}]));
