import { definePlugin, pin } from '../../packages/contracts/src/plugin-protocol.ts';
import { flowRoutes, flowHttp } from '../../packages/contracts/src/contracts/flow-routes.generated.ts';
export const manifest = definePlugin({
  id: 'flow-journal',
  name: '流程事件',
  description: '固定流程图、具体阶段批准、原提供者回执及不可执行的历史交接。',
  category: 'development',
  experimental: true,
  requires: [pin('flow-definitions'), pin('flow-inputs')],
  optional: [],
  services: ['flowJournal'],
  contributes: {
    tabs: [],
    developmentSections: [],
    managed: [],
    http: flowHttp('journal'),
    routes: flowRoutes('journal'),
  },
});
