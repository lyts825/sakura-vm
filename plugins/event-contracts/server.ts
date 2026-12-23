import type { PluginContext, PluginRoute } from '../../apps/controller/src/plugin-api.ts';
import { suiteAuthorize, suiteRoute, suiteService } from '../../apps/controller/src/suite-http.ts';
import { eventHttpSchemas } from '../../packages/contracts/src/contracts/event-http.ts';
import { eventRouteMetadata } from '../../packages/contracts/src/contracts/event-routes.generated.ts';
import { EventContracts } from '../../apps/controller/src/suite-event.ts';
import { services } from './services.ts';

export { manifest } from './manifest.ts';
export async function activate(host: PluginContext) {
  const authorize = suiteAuthorize(host),
    meta = (name: string) => host.capabilities.metadata.reference(name, () => null);
  const service = new EventContracts(
    meta('state'),
    meta('uploads'),
    authorize,
    host.system.optional('imageAssets')!,
  );
  host.onDispose(() => service.close());
  host.provide(services.contracts, suiteService(eventHttpSchemas.contracts, service));
}
export const route = suiteRoute(
  'event-contracts',
  eventHttpSchemas.contracts,
  services.contracts,
  eventRouteMetadata.contracts,
);
export const httpHandlers: Record<string, PluginRoute> = Object.fromEntries(
  Object.keys(eventHttpSchemas.contracts).map((id) => [id, route]),
);
export const responseContracts = Object.fromEntries(
  Object.entries(eventHttpSchemas.contracts).map(([id, { response }]) => [
    id,
    { kind: 'json' as const, statuses: [200], schema: response },
  ]),
);
