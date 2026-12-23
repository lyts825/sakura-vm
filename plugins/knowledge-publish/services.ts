/** 独立服务引用。 Versioned domain service reference. */
import { serviceRef } from '../../apps/controller/src/service-ref.ts';
import { serviceContracts } from '../../apps/controller/src/service-contracts.ts';
export const services = {
  actions: serviceRef('knowledge-publish', 'knowledgeActions', serviceContracts.KnowledgeActions),
  publish: serviceRef('knowledge-publish', 'knowledgePublish', serviceContracts.KnowledgePublish),
};
