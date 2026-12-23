/** 独立的版本服务引用。 */
import { serviceRef } from '../../apps/controller/src/service-ref.ts';
import { serviceContracts } from '../../apps/controller/src/service-contracts.ts';
export const services = { catalogs: serviceRef('locale-catalogs', 'localeCatalogs', serviceContracts.LocaleCatalogs) };
