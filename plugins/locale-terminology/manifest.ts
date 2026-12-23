/** 本地化的独立对象与领域入口。 */
import { definePlugin, pin } from '../../packages/contracts/src/plugin-protocol.ts';
import { localeRoutes, localeHttp } from '../../packages/contracts/src/contracts/locale-routes.generated.ts';
export const manifest = definePlugin({ id: 'locale-terminology', name: '本地化术语', description: '本地化术语：固定源文、人工编辑与可核对的语言交付。', category: 'development', experimental: true,
requires: [pin('locale-catalogs')], optional: [], services: ['localeTerminology'],
contributes: { tabs: [], developmentSections: [], managed: [], http: localeHttp('terminology'), routes: localeRoutes('terminology') }});
