import { serviceRef } from '../../apps/controller/src/service-ref.ts';
import { serviceContracts } from '../../apps/controller/src/service-contracts.ts';
export const services = {
  collections: serviceRef('media-collections', 'mediaCollections', serviceContracts.MediaCollections),
};
