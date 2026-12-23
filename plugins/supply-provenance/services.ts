/** 独立版本领域服务引用。 */
import { serviceRef } from '../../apps/controller/src/service-ref.ts';
import { serviceContracts } from '../../apps/controller/src/service-contracts.ts';
export const services = {
  provenance: serviceRef('supply-provenance', 'supplyProvenance', serviceContracts.SupplyProvenance),
};
