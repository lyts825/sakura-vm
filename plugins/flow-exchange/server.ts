import type { PluginContext, PluginRoute } from '../../apps/controller/src/plugin-api.ts';
import { suiteAuthorize, suiteRoute, suiteService } from '../../apps/controller/src/suite-http.ts';
import { flowHttpSchemas } from '../../packages/contracts/src/contracts/flow-http.ts';
import { flowRouteMetadata } from '../../packages/contracts/src/contracts/flow-routes.generated.ts';
import { FlowExchange } from '../../apps/controller/src/flow-exchange.ts';
import { services } from './services.ts';
import { services as definitionsServices } from '../flow-definitions/services.ts';
import { services as inputsServices } from '../flow-inputs/services.ts';
import { services as connectorsServices } from '../flow-connectors/services.ts';
import { services as plansServices } from '../flow-plans/services.ts';
import { services as approvalsServices } from '../flow-approvals/services.ts';
import { services as journalServices } from '../flow-journal/services.ts';
import { services as runsServices } from '../flow-runs/services.ts';
import { services as timersServices } from '../flow-timers/services.ts';

import { suiteMaterialsPort } from '../../apps/controller/src/suite-materials-port.ts';
export { manifest } from './manifest.ts';
export async function activate(host: PluginContext) {
  const authorize = suiteAuthorize(host),
    meta = (name: string) => host.capabilities.metadata.reference(name, () => null);
  const service = new FlowExchange(
    meta('state'),
    meta('bytes'),
    meta('uploads'),
    authorize,
    suiteMaterialsPort(host.use(definitionsServices.definitions), host.use(inputsServices.inputs)),
    {
      'flow-definitions': host.use(definitionsServices.definitions),
      'flow-inputs': host.use(inputsServices.inputs),
      'flow-connectors': host.use(connectorsServices.connectors),
      'flow-plans': host.use(plansServices.plans),
      'flow-approvals': host.use(approvalsServices.approvals),
      'flow-journal': host.use(journalServices.journal),
      'flow-runs': host.use(runsServices.runs),
      'flow-timers': host.use(timersServices.timers),
    },
  );
  host.provide(services.exchange, suiteService(flowHttpSchemas.exchange, service));
  host.onDispose(() => service.close());
}
export const route = suiteRoute(
  'flow-exchange',
  flowHttpSchemas.exchange,
  services.exchange,
  flowRouteMetadata.exchange,
);
export const httpHandlers: Record<string, PluginRoute> = Object.fromEntries(
  Object.keys(flowHttpSchemas.exchange).map((id) => [id, route]),
);
export const responseContracts = Object.fromEntries(
  Object.entries(flowHttpSchemas.exchange).map(([id, { response }]) => [
    id,
    { kind: 'json' as const, statuses: [200], schema: response },
  ]),
);
