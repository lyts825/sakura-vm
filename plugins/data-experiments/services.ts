/** 独立版本的数据服务引用。 */
import { serviceRef } from '../../apps/controller/src/service-ref.ts';
import { serviceContracts } from '../../apps/controller/src/service-contracts.ts';
export const services = {
  experiments: serviceRef('data-experiments', 'dataExperiments', serviceContracts.DataExperiments),
};
