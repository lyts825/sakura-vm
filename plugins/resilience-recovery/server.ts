/** 装配独立领域服务；每个消费者通过 broker 取得自己的能力。 Assemble independent domains through consumer-bound broker handles. */
import type { PluginContext } from '../../apps/controller/src/plugin-api.ts';
import { ResilienceRecovery } from '../../apps/controller/src/resilience-recovery.ts';
import { resilienceAuthorize } from '../../apps/controller/src/resilience-store.ts';
import { resilienceHttp } from '../../apps/controller/src/resilience-http.ts';
import { service } from './services.ts';
import { service as fixtures } from '../resilience-fixtures/services.ts';
import { service as probes } from '../resilience-probes/services.ts';
import { service as guard } from '../resilience-guard/services.ts';
export { manifest } from './manifest.ts';
export async function activate(host: PluginContext) {
  const authorize = resilienceAuthorize(host.signal),
    meta = host.capabilities.metadata.reference('index', () => null);
  const supervision = host.system.optional('drillSupervision');
  if (!supervision) throw new Error('演练本体监管尚未装配');

  const value = new ResilienceRecovery(
    meta,
    host.use(guard),
    host.use(fixtures),
    supervision,
    host.use(probes),
    authorize,
  );

  host.provide(service, value);
}
const handlers = resilienceHttp('recovery', (host) => {
  const s = host.use(service);
  return {
    preview: (i) => s.preview(i.scope, i.runId, i.strategy),
    apply: (i) => s.apply(i.scope, i.id, i.digest),
  };
});
export const { route, httpHandlers, responseContracts } = handlers;
