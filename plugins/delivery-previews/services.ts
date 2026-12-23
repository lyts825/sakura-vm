/** 候选预览的独立版本公共服务引用。
 * Expose this plugin through its independently versioned public service contract. */
import { serviceRef } from '../../apps/controller/src/service-ref.ts';
import { serviceContracts } from '../../apps/controller/src/service-contracts.ts';
export const services = {
  previews: serviceRef('delivery-previews', 'previews', serviceContracts.DeliveryPreviews),
};
