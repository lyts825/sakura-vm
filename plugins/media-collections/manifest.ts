import { definePlugin, pin } from '../../packages/contracts/src/plugin-protocol.ts';
import { mediaRoutes, mediaHttp } from '../../packages/contracts/src/contracts/media-routes.generated.ts';
export const manifest = definePlugin({
  id: 'media-collections',
  name: '资源集合',
  description: '固定媒体材料与配方，在专用副本解码、处理、核验并审阅交付。',
  category: 'development',
  experimental: true,
  requires: [pin('media-sources'), pin('media-workers'), pin('media-captions')],
  optional: [],
  services: ['mediaCollections'],
  contributes: {
    tabs: [],
    developmentSections: [],
    managed: [],
    http: mediaHttp('collections'),
    routes: mediaRoutes('collections'),
  },
});
