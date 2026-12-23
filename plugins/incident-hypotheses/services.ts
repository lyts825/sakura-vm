/** 固定领域版本的服务引用。 */
import { serviceRef } from '../../apps/controller/src/service-ref.ts';
import { serviceContracts } from '../../apps/controller/src/service-contracts.ts';
export const services = {
  hypotheses: serviceRef('incident-hypotheses', 'incidentHypotheses', serviceContracts.IncidentHypotheses),
};
