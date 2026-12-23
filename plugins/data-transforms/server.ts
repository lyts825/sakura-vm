/** 装配数据能力，所有读写经过宿主准入。 */
import type { PluginContext, PluginRoute } from '../../apps/controller/src/plugin-api.ts';
import { sendJson } from '../../apps/controller/src/http-response.ts';
import { dataHttpAct } from '../../apps/controller/src/data-http.ts';
import { pluginResponseContracts } from '../../packages/contracts/src/contracts/plugin-route-responses.ts';
import { deliveryHttpScope, deliveryAuthorize } from '../../apps/controller/src/delivery-http.ts';
import { AppError } from '../../packages/contracts/src/errors.ts';
import { services } from './services.ts';
import { DataTransforms } from '../../apps/controller/src/data-transforms.ts';
export { manifest } from './manifest.ts';
import { services as runtime } from '../data-runtime/services.ts';
import { services as datasets } from '../data-datasets/services.ts';
import { services as artifacts } from '../delivery-artifacts/services.ts';
export async function activate(host: PluginContext) {
  const authorize = deliveryAuthorize(host),
    meta = (name: string) => host.capabilities.metadata.reference(name, () => []);
  const service = new DataTransforms(
    meta('queries'),
    meta('evidence'),
    host.use(artifacts.artifacts),
    host.use(runtime.runtime),
    host.use(datasets.datasets),
    authorize,
  );
  host.provide(services.transforms, service);
  host.onDispose(() => service.close());
}
export const route: PluginRoute = async function (req, res, url, body, signal) {
  if (url.pathname !== '/api/data-transforms') return false;
  const scope = deliveryHttpScope(url),
    service = this.use(services.transforms);
  if (req.method === 'GET') {
    sendJson(res, await service.view(scope));
    return true;
  }
  if (req.method !== 'POST') return false;
  sendJson(res, await dataHttpAct(this, 'data-transforms', scope, service, await body(req, signal), signal));
  return true;
};
export const httpHandlers: Record<string, PluginRoute> = { view: route, act: route };
export const responseContracts = pluginResponseContracts('data-transforms');
