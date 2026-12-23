/** 本领域版本化服务引用。 */
import { serviceRef } from '../../apps/controller/src/service-ref.ts';
import { serviceContracts } from '../../apps/controller/src/service-contracts.ts';
export const services = { appTargets: serviceRef('app-targets', 'appTargets', serviceContracts.AppTargets) };
