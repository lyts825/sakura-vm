/** 独立公共服务引用。 Independent public service reference. */
import { serviceRef } from '../../apps/controller/src/service-ref.ts';
import { serviceContracts } from '../../apps/controller/src/service-contracts.ts';
export const service = serviceRef('resilience-runs', 'resilienceRuns', serviceContracts.ResilienceRuns);
export const actionsService = serviceRef('resilience-runs', 'resilienceActions', serviceContracts.ResilienceActions);
