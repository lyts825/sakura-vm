/** 装配独立领域；跨插件只调用声明服务。 Assemble one domain using declared services. */
import type { PluginContext } from '../../apps/controller/src/plugin-api.ts';
import { IntegrationRunners } from '../../apps/controller/src/integration-runners.ts';
import { flowIntegrationActions } from '../../apps/controller/src/flow-provider-actions.ts';
import { integrationRoute } from '../../apps/controller/src/integration-http.ts';
import { integrationResponseSchemas } from '../../packages/contracts/src/contracts/integration-http.ts';
import { services } from './services.ts';
import { services as specsServices } from '../integration-specs/services.ts';
import { services as scenariosServices } from '../integration-scenarios/services.ts';
import { services as mocksServices } from '../integration-mocks/services.ts';
import { services as environmentsServices } from '../integration-environments/services.ts';
import { services as fixturesServices } from '../integration-fixtures/services.ts';
import { services as assertionsServices } from '../integration-assertions/services.ts';

import { services as projectServices } from '../projects/services.ts';
export { manifest } from './manifest.ts';
export async function activate(host: PluginContext) {
  const meta = (name: string) => host.capabilities.metadata.reference(name, () => []);
  const deps = {
    specs: host.use(specsServices.specs),
    scenarios: host.use(scenariosServices.scenarios),
    mocks: host.use(mocksServices.mocks),
    environments: host.use(environmentsServices.environments),
    fixtures: host.use(fixturesServices.fixtures),
    assertions: host.use(assertionsServices.assertions),
  };
  const service = new IntegrationRunners(
    meta,
    deps,
    host.system.optional('imageAssets')!,
    host.system.optional('egressRules')!,
    host.system.optional('preparedWorkerSessions')!,
    host.vm,
    host.use(projectServices.workspaces),
  );
  await service.init();
  const actions = flowIntegrationActions(
    host.capabilities.metadata.reference('delegated-actions', () => null),
    service,
  );
  host.onDispose(() => actions.close());
  await actions.init();
  host.provide(services.actions, actions);
  host.provide(services.runners, service);
  host.registerJobs(service.jobs, () => {
    throw new Error('原请求不能重放，请创建新计划');
  });
  host.onDispose(() => service.close());
}
export const route = integrationRoute('runners', (host) => host.use(services.runners));
export const httpHandlers = { view: route, act: route };
export const responseContracts = Object.fromEntries(
  Object.entries(integrationResponseSchemas.runners).map(([id, schema]) => [
    id,
    { kind: 'json' as const, statuses: [200], media: 'application/json', schema },
  ]),
);
