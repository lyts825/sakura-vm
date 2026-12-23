/** 独立领域公共引用。 Independent domain service reference. */
import { serviceRef } from '../../apps/controller/src/service-ref.ts';
import { serviceContracts } from '../../apps/controller/src/service-contracts.ts';
export const services = {
  assertions: serviceRef(
    'integration-assertions',
    'integrationAssertions',
    serviceContracts.IntegrationAssertions,
  ),
};
