/** 装配数据能力，所有读写经过宿主准入。 */
import type { PluginContext, PluginRoute } from '../../apps/controller/src/plugin-api.ts';
import { sendJson } from '../../apps/controller/src/http-response.ts';
import { dataHttpAct } from '../../apps/controller/src/data-http.ts';
import { pluginResponseContracts } from '../../packages/contracts/src/contracts/plugin-route-responses.ts';
import { deliveryHttpScope, deliveryAuthorize } from '../../apps/controller/src/delivery-http.ts';
import { AppError } from '../../packages/contracts/src/errors.ts';
import { services } from './services.ts';
import { DataExperiments } from '../../apps/controller/src/data-experiments.ts';
export { manifest } from './manifest.ts';
import { services as transforms } from '../data-transforms/services.ts';
import { services as notebooks } from '../data-notebooks/services.ts';
export async function activate(host: PluginContext) {
  const authorize = deliveryAuthorize(host),
    meta = (name: string) => host.capabilities.metadata.reference(name, () => []);
  const service = new DataExperiments(
    meta('experiments'),
    host.use(transforms.transforms),
    host.use(notebooks.notebooks),
    authorize,
  );
  await service.init();
  host.provide(services.experiments, service);
  host.onDispose(() => service.close());
}
export const route: PluginRoute = async function (req, res, url, body, signal) {
  if (url.pathname !== '/api/data-experiments') return false;
  const scope = deliveryHttpScope(url),
    service = this.use(services.experiments);
  if (req.method === 'GET') {
    sendJson(res, await service.view(scope));
    return true;
  }
  if (req.method !== 'POST') return false;
  sendJson(res, await dataHttpAct(this, 'data-experiments', scope, service, await body(req, signal), signal));
  return true;
};
export const httpHandlers: Record<string, PluginRoute> = { view: route, act: route };
export const responseContracts = pluginResponseContracts('data-experiments');
