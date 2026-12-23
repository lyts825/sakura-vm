/** 人工纠错：绑定本插件元数据、直接提供者和固定计算。 */
import type {PluginContext,PluginRoute} from '../../apps/controller/src/plugin-api.ts';
import {suiteAuthorize,suiteService,suiteRoute} from '../../apps/controller/src/suite-http.ts';
import {DextractCorrections} from '../../apps/controller/src/seventh-domains.generated.ts';
import {requiredSeventhComputePort} from '../../apps/controller/src/seventh-compute-port-required.ts';
import {seventhSchemas} from '../../packages/contracts/src/contracts/seventh-http.ts';
import {dextractRouteMetadata} from '../../packages/contracts/src/contracts/dextract-routes.generated.ts';
import {services} from './services.ts';
import {services as peer0} from '../dextract-spaces/services.ts';
import {services as peer1} from '../dextract-pages/services.ts';
import {services as peer2} from '../dextract-ocr/services.ts';
import {services as peer3} from '../dextract-tables/services.ts';
import {services as peer4} from '../dextract-fields/services.ts';
import {services as peer5} from '../dextract-checks/services.ts';
export {manifest} from './manifest.ts';
const schemas=seventhSchemas('dextract-corrections');
export async function activate(host:PluginContext){const service=new DextractCorrections('dextract-corrections',host.capabilities.metadata.reference('state',()=>null),host.capabilities.metadata.reference('uploads',()=>null),suiteAuthorize(host),host.use(peer0.domain),{'dextract-spaces':host.use(peer0.domain),'dextract-pages':host.use(peer1.domain),'dextract-ocr':host.use(peer2.domain),'dextract-tables':host.use(peer3.domain),'dextract-fields':host.use(peer4.domain),'dextract-checks':host.use(peer5.domain)},requiredSeventhComputePort(host.system.optional('documentExtractionSessions')),host.signal);host.provide(services.domain,suiteService(schemas,service));host.onDispose(()=>service.dispose());}
export const route=suiteRoute('dextract-corrections',schemas,services.domain,dextractRouteMetadata['corrections']);
export const httpHandlers:Record<string,PluginRoute>=Object.fromEntries(Object.keys(schemas).map(id=>[id,route]));
export const responseContracts=Object.fromEntries(Object.entries(schemas).map(([id,{response}])=>[id,{kind:'json' as const,statuses:[200],schema:response}]));
