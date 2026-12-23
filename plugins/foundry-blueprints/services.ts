/** 工坊领域的版本化公共服务引用。 */
import { serviceRef } from '../../apps/controller/src/service-ref.ts';
import { serviceContracts } from '../../apps/controller/src/service-contracts.ts';
export const services = {
  foundryBlueprints: serviceRef(
    'foundry-blueprints',
    'foundryBlueprints',
    serviceContracts.FoundryBlueprints,
  ),
};
