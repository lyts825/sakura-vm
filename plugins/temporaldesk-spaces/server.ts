/** 时间空间：绑定本插件元数据、直接提供者和固定计算。 */
import type {PluginContext,PluginRoute} from '../../apps/controller/src/plugin-api.ts';
import {suiteAuthorize,suiteService,suiteRoute} from '../../apps/controller/src/suite-http.ts';
import {TemporaldeskSpaces} from '../../apps/controller/src/seventh-domains.generated.ts';
import {requiredSeventhComputePort} from '../../apps/controller/src/seventh-compute-port-required.ts';
import {seventhSchemas} from '../../packages/contracts/src/contracts/seventh-http.ts';
import {temporaldeskRouteMetadata} from '../../packages/contracts/src/contracts/temporaldesk-routes.generated.ts';
import {services} from './services.ts';

export {manifest} from './manifest.ts';
const schemas=seventhSchemas('temporaldesk-spaces');
export async function activate(host:PluginContext){const service=new TemporaldeskSpaces('temporaldesk-spaces',host.capabilities.metadata.reference('state',()=>null),host.capabilities.metadata.reference('uploads',()=>null),suiteAuthorize(host),undefined,{},requiredSeventhComputePort(host.system.optional('temporalSeriesCompute')),host.signal);host.provide(services.domain,suiteService(schemas,service));host.onDispose(()=>service.dispose());}
export const route=suiteRoute('temporaldesk-spaces',schemas,services.domain,temporaldeskRouteMetadata['spaces']);
export const httpHandlers:Record<string,PluginRoute>=Object.fromEntries(Object.keys(schemas).map(id=>[id,route]));
export const responseContracts=Object.fromEntries(Object.entries(schemas).map(([id,{response}])=>[id,{kind:'json' as const,statuses:[200],schema:response}]));
