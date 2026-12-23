/** 指标定义：绑定本插件元数据、直接提供者和固定计算。 */
import type {PluginContext,PluginRoute} from '../../apps/controller/src/plugin-api.ts';
import {suiteAuthorize,suiteService,suiteRoute} from '../../apps/controller/src/suite-http.ts';
import {TrialplanOutcomes} from '../../apps/controller/src/seventh-domains.generated.ts';
import {requiredSeventhComputePort} from '../../apps/controller/src/seventh-compute-port-required.ts';
import {seventhSchemas} from '../../packages/contracts/src/contracts/seventh-http.ts';
import {trialplanRouteMetadata} from '../../packages/contracts/src/contracts/trialplan-routes.generated.ts';
import {services} from './services.ts';
import {services as peer0} from '../trialplan-spaces/services.ts';
import {services as peer1} from '../trialplan-questions/services.ts';
import {services as peer2} from '../trialplan-populations/services.ts';
export {manifest} from './manifest.ts';
const schemas=seventhSchemas('trialplan-outcomes');
export async function activate(host:PluginContext){const service=new TrialplanOutcomes('trialplan-outcomes',host.capabilities.metadata.reference('state',()=>null),host.capabilities.metadata.reference('uploads',()=>null),suiteAuthorize(host),host.use(peer0.domain),{'trialplan-spaces':host.use(peer0.domain),'trialplan-questions':host.use(peer1.domain),'trialplan-populations':host.use(peer2.domain)},requiredSeventhComputePort(host.system.optional('controlledExperimentCompute')),host.signal);host.provide(services.domain,suiteService(schemas,service));host.onDispose(()=>service.dispose());}
export const route=suiteRoute('trialplan-outcomes',schemas,services.domain,trialplanRouteMetadata['outcomes']);
export const httpHandlers:Record<string,PluginRoute>=Object.fromEntries(Object.keys(schemas).map(id=>[id,route]));
export const responseContracts=Object.fromEntries(Object.entries(schemas).map(([id,{response}])=>[id,{kind:'json' as const,statuses:[200],schema:response}]));
