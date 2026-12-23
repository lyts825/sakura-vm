/** 所有者领域入口及固定依赖。 Explicit owner routes and pinned dependencies. */
import { definePlugin, pin } from '../../packages/contracts/src/plugin-protocol.ts';
import { knowledgeRoutes, knowledgeHttp } from '../../packages/contracts/src/contracts/knowledge-http.ts';
export const manifest = definePlugin({
  id: 'knowledge-documents',
  name: '模板文稿',
  description: '模板文稿：固定修订、当前许可和独立恢复。',
  category: 'development',
  requires: [pin('knowledge-sources'), pin('knowledge-entries'), pin('knowledge-evidence')],
  optional: [],
  services: ['knowledgeDocuments'],
  contributes: {
    tabs: [],
    developmentSections: [],
    managed: ['jobs'],
    http: knowledgeHttp('documents'),
    routes: knowledgeRoutes('documents'),
  },
});
