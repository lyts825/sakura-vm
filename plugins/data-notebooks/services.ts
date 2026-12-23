/** 独立版本的数据服务引用。 */
import { serviceRef } from '../../apps/controller/src/service-ref.ts';
import { serviceContracts } from '../../apps/controller/src/service-contracts.ts';
export const services = {
  notebooks: serviceRef('data-notebooks', 'dataNotebooks', serviceContracts.DataNotebooks),
};
