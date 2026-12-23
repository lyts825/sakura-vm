import { serviceRef } from '../../apps/controller/src/service-ref.ts';
import { serviceContracts } from '../../apps/controller/src/service-contracts.ts';
export const services = {
  assessments: serviceRef(
    'learning-assessments',
    'learningAssessments',
    serviceContracts.LearningAssessments,
  ),
};
