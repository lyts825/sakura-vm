/** 独立领域公共引用。 Independent domain service reference. */
import { serviceRef } from '../../apps/controller/src/service-ref.ts';
import { serviceContracts } from '../../apps/controller/src/service-contracts.ts';
export const services = {
  fixtures: serviceRef('integration-fixtures', 'integrationFixtures', serviceContracts.IntegrationFixtures),
};
