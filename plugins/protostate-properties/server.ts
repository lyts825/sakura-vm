/** 性质判断：绑定本插件元数据、直接提供者和固定计算。 */
import type {PluginContext,PluginRoute} from '../../apps/controller/src/plugin-api.ts';
import {suiteAuthorize,suiteService,suiteRoute} from '../../apps/controller/src/suite-http.ts';
import {ProtostateProperties} from '../../apps/controller/src/seventh-domains.generated.ts';
import {requiredSeventhComputePort} from '../../apps/controller/src/seventh-compute-port-required.ts';
import {seventhSchemas} from '../../packages/contracts/src/contracts/seventh-http.ts';
import {protostateRouteMetadata} from '../../packages/contracts/src/contracts/protostate-routes.generated.ts';
import {services} from './services.ts';
import {services as peer0} from '../protostate-spaces/services.ts';
import {services as peer1} from '../protostate-machines/services.ts';
import {services as peer2} from '../protostate-guards/services.ts';
import {services as peer3} from '../protostate-scenarios/services.ts';
import {services as peer4} from '../protostate-runs/services.ts';
import {services as peer5} from '../protostate-traces/services.ts';
export {manifest} from './manifest.ts';
const schemas=seventhSchemas('protostate-properties');
export async function activate(host:PluginContext){const service=new ProtostateProperties('protostate-properties',host.capabilities.metadata.reference('state',()=>null),host.capabilities.metadata.reference('uploads',()=>null),suiteAuthorize(host),host.use(peer0.domain),{'protostate-spaces':host.use(peer0.domain),'protostate-machines':host.use(peer1.domain),'protostate-guards':host.use(peer2.domain),'protostate-scenarios':host.use(peer3.domain),'protostate-runs':host.use(peer4.domain),'protostate-traces':host.use(peer5.domain)},requiredSeventhComputePort(host.system.optional('protocolScenarioSessions')),host.signal);host.provide(services.domain,suiteService(schemas,service));host.onDispose(()=>service.dispose());}
export const route=suiteRoute('protostate-properties',schemas,services.domain,protostateRouteMetadata['properties']);
export const httpHandlers:Record<string,PluginRoute>=Object.fromEntries(Object.keys(schemas).map(id=>[id,route]));
export const responseContracts=Object.fromEntries(Object.entries(schemas).map(([id,{response}])=>[id,{kind:'json' as const,statuses:[200],schema:response}]));
