import { definePlugin, pin } from '../../packages/contracts/src/plugin-protocol.ts';
import { mediaRoutes, mediaHttp } from '../../packages/contracts/src/contracts/media-routes.generated.ts';
export const manifest = definePlugin({
  id: 'media-exchange',
  name: '媒体资源交接',
  description: '固定媒体材料与配方，在专用副本解码、处理、核验并审阅交付。',
  category: 'development',
  experimental: true,
  requires: [
    pin('media-sources'),
    pin('media-inspect'),
    pin('media-recipes'),
    pin('media-workers'),
    pin('media-captions'),
    pin('media-collections'),
    pin('media-reviews'),
  ],
  optional: [],
  services: ['mediaExchange'],
  contributes: {
    tabs: [],
    developmentSections: [],
    managed: [],
    http: mediaHttp('exchange'),
    routes: mediaRoutes('exchange'),
  },
});
