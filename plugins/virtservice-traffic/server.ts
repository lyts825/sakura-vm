/** 请求证据：绑定本插件元数据、直接提供者和固定计算。 */
import type {PluginContext,PluginRoute} from '../../apps/controller/src/plugin-api.ts';
import {suiteAuthorize,suiteService,suiteRoute} from '../../apps/controller/src/suite-http.ts';
import {VirtserviceTraffic} from '../../apps/controller/src/seventh-domains.generated.ts';
import {requiredSeventhComputePort} from '../../apps/controller/src/seventh-compute-port-required.ts';
import {seventhSchemas} from '../../packages/contracts/src/contracts/seventh-http.ts';
import {virtserviceRouteMetadata} from '../../packages/contracts/src/contracts/virtservice-routes.generated.ts';
import {services} from './services.ts';
import {services as peer0} from '../virtservice-spaces/services.ts';
import {services as peer1} from '../virtservice-contracts/services.ts';
import {services as peer2} from '../virtservice-sessions/services.ts';
export {manifest} from './manifest.ts';
const schemas=seventhSchemas('virtservice-traffic');
export async function activate(host:PluginContext){const service=new VirtserviceTraffic('virtservice-traffic',host.capabilities.metadata.reference('state',()=>null),host.capabilities.metadata.reference('uploads',()=>null),suiteAuthorize(host),host.use(peer0.domain),{'virtservice-spaces':host.use(peer0.domain),'virtservice-contracts':host.use(peer1.domain),'virtservice-sessions':host.use(peer2.domain)},requiredSeventhComputePort(host.system.optional('multiServiceVirtualizationSessions')),host.signal);host.provide(services.domain,suiteService(schemas,service));host.onDispose(()=>service.dispose());}
export const route=suiteRoute('virtservice-traffic',schemas,services.domain,virtserviceRouteMetadata['traffic']);
export const httpHandlers:Record<string,PluginRoute>=Object.fromEntries(Object.keys(schemas).map(id=>[id,route]));
export const responseContracts=Object.fromEntries(Object.entries(schemas).map(([id,{response}])=>[id,{kind:'json' as const,statuses:[200],schema:response}]));
