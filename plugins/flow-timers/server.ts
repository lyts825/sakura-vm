import type { PluginContext, PluginRoute } from '../../apps/controller/src/plugin-api.ts';
import { suiteAuthorize, suiteRoute, suiteService } from '../../apps/controller/src/suite-http.ts';
import { flowHttpSchemas } from '../../packages/contracts/src/contracts/flow-http.ts';
import { flowRouteMetadata } from '../../packages/contracts/src/contracts/flow-routes.generated.ts';
import { FlowTimers } from '../../apps/controller/src/flow-studio.ts';
import { services } from './services.ts';
import { services as definitionsServices } from '../flow-definitions/services.ts';
import { services as runsServices } from '../flow-runs/services.ts';

export { manifest } from './manifest.ts';
export async function activate(host: PluginContext) {
  const authorize = suiteAuthorize(host),
    meta = (name: string) => host.capabilities.metadata.reference(name, () => null);
  const service = new FlowTimers(
    meta('state'),
    authorize,
    host.use(definitionsServices.definitions),
    host.use(runsServices.runs),
  );
  host.provide(services.timers, suiteService(flowHttpSchemas.timers, service));
  host.onDispose(() => service.close());
}
export const route = suiteRoute(
  'flow-timers',
  flowHttpSchemas.timers,
  services.timers,
  flowRouteMetadata.timers,
);
export const httpHandlers: Record<string, PluginRoute> = Object.fromEntries(
  Object.keys(flowHttpSchemas.timers).map((id) => [id, route]),
);
export const responseContracts = Object.fromEntries(
  Object.entries(flowHttpSchemas.timers).map(([id, { response }]) => [
    id,
    { kind: 'json' as const, statuses: [200], schema: response },
  ]),
);
