/** 地图复核：绑定本插件元数据、直接提供者和固定计算。 */
import type {PluginContext,PluginRoute} from '../../apps/controller/src/plugin-api.ts';
import {suiteAuthorize,suiteService,suiteRoute} from '../../apps/controller/src/suite-http.ts';
import {GeodeskReviews} from '../../apps/controller/src/seventh-domains.generated.ts';
import {requiredSeventhComputePort} from '../../apps/controller/src/seventh-compute-port-required.ts';
import {seventhSchemas} from '../../packages/contracts/src/contracts/seventh-http.ts';
import {geodeskRouteMetadata} from '../../packages/contracts/src/contracts/geodesk-routes.generated.ts';
import {services} from './services.ts';
import {services as peer0} from '../geodesk-spaces/services.ts';
import {services as peer1} from '../geodesk-validation/services.ts';
import {services as peer2} from '../geodesk-layers/services.ts';
import {services as peer3} from '../geodesk-runs/services.ts';
import {services as peer4} from '../geodesk-measures/services.ts';
import {services as peer5} from '../geodesk-styles/services.ts';
export {manifest} from './manifest.ts';
const schemas=seventhSchemas('geodesk-reviews');
export async function activate(host:PluginContext){const service=new GeodeskReviews('geodesk-reviews',host.capabilities.metadata.reference('state',()=>null),host.capabilities.metadata.reference('uploads',()=>null),suiteAuthorize(host),host.use(peer0.domain),{'geodesk-spaces':host.use(peer0.domain),'geodesk-validation':host.use(peer1.domain),'geodesk-layers':host.use(peer2.domain),'geodesk-runs':host.use(peer3.domain),'geodesk-measures':host.use(peer4.domain),'geodesk-styles':host.use(peer5.domain)},requiredSeventhComputePort(host.system.optional('vectorGeometryCompute')),host.signal);host.provide(services.domain,suiteService(schemas,service));host.onDispose(()=>service.dispose());}
export const route=suiteRoute('geodesk-reviews',schemas,services.domain,geodeskRouteMetadata['reviews']);
export const httpHandlers:Record<string,PluginRoute>=Object.fromEntries(Object.keys(schemas).map(id=>[id,route]));
export const responseContracts=Object.fromEntries(Object.entries(schemas).map(([id,{response}])=>[id,{kind:'json' as const,statuses:[200],schema:response}]));
