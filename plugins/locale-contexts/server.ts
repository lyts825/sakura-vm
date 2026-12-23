/** 装配本插件拥有的材料与公开业务服务。 */
import type { PluginContext, PluginRoute } from '../../apps/controller/src/plugin-api.ts';
import { suiteAuthorize, suiteRoute, suiteService } from '../../apps/controller/src/suite-http.ts';
import { localeHttpSchemas } from '../../packages/contracts/src/contracts/locale-http.ts';
import { localeRouteMetadata } from '../../packages/contracts/src/contracts/locale-routes.generated.ts';
import { LocaleContexts } from '../../apps/controller/src/suite-locale.ts';
import { services } from './services.ts';
import { services as catalogsServices } from '../locale-catalogs/services.ts';

export { manifest } from './manifest.ts';
export async function activate(host: PluginContext) {
const authorize = suiteAuthorize(host), meta = (name: string) => host.capabilities.metadata.reference(name, () => null);
const service = new LocaleContexts(meta('state'), authorize, host.use(catalogsServices.catalogs));
host.provide(services.contexts, suiteService(localeHttpSchemas.contexts, service));host.onDispose(() => service.close());
}
export const route = suiteRoute('locale-contexts', localeHttpSchemas.contexts, services.contexts, localeRouteMetadata.contexts);
export const httpHandlers: Record<string, PluginRoute> = Object.fromEntries(Object.keys(localeHttpSchemas.contexts).map(id => [id, route]));
export const responseContracts = Object.fromEntries(Object.entries(localeHttpSchemas.contexts).map(([id, {response}]) => [id, {kind: 'json' as const, statuses: [200], schema: response}]));
