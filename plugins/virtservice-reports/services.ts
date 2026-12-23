/** 模拟报告的独立版本服务引用。 */
import {serviceRef} from '../../apps/controller/src/service-ref.ts';
import {serviceContracts} from '../../apps/controller/src/service-contracts.ts';
export const services={domain:serviceRef('virtservice-reports','virtserviceReports',serviceContracts.VirtserviceReports)};
