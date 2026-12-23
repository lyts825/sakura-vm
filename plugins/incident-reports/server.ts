/** 装配本插件拥有的领域对象，经宿主代理保留实际消费者及来源授权。 */
import type { PluginContext, PluginRoute } from '../../apps/controller/src/plugin-api.ts';
import { suiteAuthorize, suiteRoute, suiteService } from '../../apps/controller/src/suite-http.ts';
import { incidentHttpSchemas } from '../../packages/contracts/src/contracts/incident-http.ts';
import { incidentRouteMetadata } from '../../packages/contracts/src/contracts/incident-routes.generated.ts';
import { IncidentReports } from '../../apps/controller/src/suite-incident-reports.ts';
import { services } from './services.ts';
import { services as casesServices } from '../incident-cases/services.ts';
import { services as reviewsServices } from '../incident-reviews/services.ts';

export { manifest } from './manifest.ts';
export async function activate(host: PluginContext) {
  const authorize = suiteAuthorize(host),
    meta = (name: string) => host.capabilities.metadata.reference(name, () => null);
  const service = new IncidentReports(
    meta('state'),
    authorize,
    host.use(casesServices.cases),
    host.use(reviewsServices.reviews),
  );
  host.onDispose(() => service.close());
  host.provide(services.reports, suiteService(incidentHttpSchemas.reports, service));
}
export const route = suiteRoute(
  'incident-reports',
  incidentHttpSchemas.reports,
  services.reports,
  incidentRouteMetadata.reports,
);
export const httpHandlers: Record<string, PluginRoute> = Object.fromEntries(
  Object.keys(incidentHttpSchemas.reports).map((id) => [id, route]),
);
export const responseContracts = Object.fromEntries(
  Object.entries(incidentHttpSchemas.reports).map(([id, { response }]) => [
    id,
    { kind: 'json' as const, statuses: [200], schema: response },
  ]),
);
