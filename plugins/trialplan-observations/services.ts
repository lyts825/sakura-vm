/** 观测材料的独立版本服务引用。 */
import {serviceRef} from '../../apps/controller/src/service-ref.ts';
import {serviceContracts} from '../../apps/controller/src/service-contracts.ts';
export const services={domain:serviceRef('trialplan-observations','trialplanObservations',serviceContracts.TrialplanObservations)};
