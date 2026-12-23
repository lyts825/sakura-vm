/** 模型解释：绑定本插件元数据、直接提供者和固定计算。 */
import type {PluginContext,PluginRoute} from '../../apps/controller/src/plugin-api.ts';
import {suiteAuthorize,suiteService,suiteRoute} from '../../apps/controller/src/suite-http.ts';
import {CtrainExplanations} from '../../apps/controller/src/seventh-domains.generated.ts';
import {requiredSeventhComputePort} from '../../apps/controller/src/seventh-compute-port-required.ts';
import {seventhSchemas} from '../../packages/contracts/src/contracts/seventh-http.ts';
import {ctrainRouteMetadata} from '../../packages/contracts/src/contracts/ctrain-routes.generated.ts';
import {services} from './services.ts';
import {services as peer0} from '../ctrain-spaces/services.ts';
import {services as peer1} from '../ctrain-datasets/services.ts';
import {services as peer2} from '../ctrain-runs/services.ts';
import {services as peer3} from '../ctrain-predictions/services.ts';
import {services as peer4} from '../ctrain-metrics/services.ts';
export {manifest} from './manifest.ts';
const schemas=seventhSchemas('ctrain-explanations');
export async function activate(host:PluginContext){const service=new CtrainExplanations('ctrain-explanations',host.capabilities.metadata.reference('state',()=>null),host.capabilities.metadata.reference('uploads',()=>null),suiteAuthorize(host),host.use(peer0.domain),{'ctrain-spaces':host.use(peer0.domain),'ctrain-datasets':host.use(peer1.domain),'ctrain-runs':host.use(peer2.domain),'ctrain-predictions':host.use(peer3.domain),'ctrain-metrics':host.use(peer4.domain)},requiredSeventhComputePort(host.system.optional('classicalTrainingSessions')),host.signal);host.provide(services.domain,suiteService(schemas,service));host.onDispose(()=>service.dispose());}
export const route=suiteRoute('ctrain-explanations',schemas,services.domain,ctrainRouteMetadata['explanations']);
export const httpHandlers:Record<string,PluginRoute>=Object.fromEntries(Object.keys(schemas).map(id=>[id,route]));
export const responseContracts=Object.fromEntries(Object.entries(schemas).map(([id,{response}])=>[id,{kind:'json' as const,statuses:[200],schema:response}]));
