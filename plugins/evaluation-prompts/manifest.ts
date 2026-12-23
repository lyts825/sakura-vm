import { definePlugin, pin } from '../../packages/contracts/src/plugin-protocol.ts';
import { evaluationRoutes, evaluationHttp } from '../../packages/contracts/src/contracts/evaluation-routes.generated.ts';
export const manifest = definePlugin({
  id: 'evaluation-prompts',
  name: '固定提示词',
  description: '固定样例和评分依据，记录来源、许可、差异及单账户审阅。',
  category: 'development',
  experimental: true,
  requires: [pin('evaluation-datasets')],
  optional: [],
  services: ['evaluationPrompts'],
  contributes: {
    tabs: [],
    developmentSections: [],
    managed: [],
    http: evaluationHttp('prompts'),
    routes: evaluationRoutes('prompts'),
  },
});
