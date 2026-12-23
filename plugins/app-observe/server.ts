/** 装配独立领域服务并通过严格契约处理请求。 */
import type { PluginContext, PluginRoute } from '../../apps/controller/src/plugin-api.ts';
import { sendJson } from '../../apps/controller/src/http-response.ts';
import { httpRouteRequests } from '../../apps/controller/src/http-route-requests.ts';
import { pluginResponseContracts } from '../../packages/contracts/src/contracts/plugin-route-responses.ts';
import { appIdSchema } from '../../packages/contracts/src/contracts/app-runtime.ts';
import { appAuthorize } from '../../apps/controller/src/app-http.ts';
import { AppObserve } from '../../apps/controller/src/app-observe.ts';
import { services } from './services.ts';
import { services as targetServices } from '../app-targets/services.ts';
import { services as projectServices } from '../projects/services.ts';
import { services as healthServices } from '../service-health/services.ts';
export { manifest } from './manifest.ts';
export async function activate(host: PluginContext) {
  const authorize = appAuthorize(host);
  const metadata = (name: string) =>
    host.capabilities.metadata.reference(name, () => ({ schemaVersion: 1, rows: [] }));
  const service = new AppObserve(
    metadata('observations'),
    host.vm,
    host.use(targetServices.appTargets),
    host.use(projectServices.workspaces),
    host.use(healthServices.health),
    authorize,
  );
  host.provide(services.appObserve, service);
  service.init();
  host.onDispose(() => service.close());
}
export const route: PluginRoute = async function (req, res, url, body, signal) {
  if (url.pathname !== '/api/app-observe') return false;
  const appId = url.searchParams.get('appId') || undefined;
  if (appId) appIdSchema.parse(appId);
  const service = this.use(services.appObserve);
  if (req.method === 'GET') {
    sendJson(res, await service.view(appId));
    return true;
  }
  if (req.method !== 'POST') return false;
  const input = httpRouteRequests['app-observe.act'].parse(await body(req, signal));
  sendJson(res, await service.act(appIdSchema.parse(appId), input));
  return true;
};
export const httpHandlers: Record<string, PluginRoute> = { view: route, act: route };
export const responseContracts = pluginResponseContracts('app-observe');
