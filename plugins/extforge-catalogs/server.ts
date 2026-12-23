/** 目录预演：绑定本插件元数据、直接提供者和固定计算。 */
import type {PluginContext,PluginRoute} from '../../apps/controller/src/plugin-api.ts';
import {suiteAuthorize,suiteService,suiteRoute} from '../../apps/controller/src/suite-http.ts';
import {ExtforgeCatalogs} from '../../apps/controller/src/seventh-domains.generated.ts';
import {requiredSeventhComputePort} from '../../apps/controller/src/seventh-compute-port-required.ts';
import {seventhSchemas} from '../../packages/contracts/src/contracts/seventh-http.ts';
import {extforgeRouteMetadata} from '../../packages/contracts/src/contracts/extforge-routes.generated.ts';
import {services} from './services.ts';
import {services as peer0} from '../extforge-spaces/services.ts';
import {services as peer1} from '../extforge-manifests/services.ts';
import {services as peer2} from '../extforge-bundles/services.ts';
import {services as peer3} from '../extforge-reviews/services.ts';
export {manifest} from './manifest.ts';
const schemas=seventhSchemas('extforge-catalogs');
export async function activate(host:PluginContext){const service=new ExtforgeCatalogs('extforge-catalogs',host.capabilities.metadata.reference('state',()=>null),host.capabilities.metadata.reference('uploads',()=>null),suiteAuthorize(host),host.use(peer0.domain),{'extforge-spaces':host.use(peer0.domain),'extforge-manifests':host.use(peer1.domain),'extforge-bundles':host.use(peer2.domain),'extforge-reviews':host.use(peer3.domain)},requiredSeventhComputePort(host.system.optional('extensionTrialRuntime')),host.signal);host.provide(services.domain,suiteService(schemas,service));host.onDispose(()=>service.dispose());}
export const route=suiteRoute('extforge-catalogs',schemas,services.domain,extforgeRouteMetadata['catalogs']);
export const httpHandlers:Record<string,PluginRoute>=Object.fromEntries(Object.keys(schemas).map(id=>[id,route]));
export const responseContracts=Object.fromEntries(Object.entries(schemas).map(([id,{response}])=>[id,{kind:'json' as const,statuses:[200],schema:response}]));
