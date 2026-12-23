/** 装配独立持久领域服务，停用时核销原任务。 Compose one persistent domain and drain owned work. */
import type { PluginContext, PluginRoute } from '../../apps/controller/src/plugin-api.ts';
import { knowledgeAuthorize, knowledgeRoute, knowledgeService } from '../../apps/controller/src/knowledge-http.ts';
import { knowledgeHttpSchemas } from '../../packages/contracts/src/contracts/knowledge-http.ts';
import { KnowledgeSources } from '../../apps/controller/src/knowledge-sources.ts';
import { services } from './services.ts';
import { services as files } from '../files/services.ts';
export { manifest } from './manifest.ts';
export async function activate(host: PluginContext) {
  const authorize = knowledgeAuthorize(host),
    meta = (name: string, fallback: unknown = []) =>
      host.capabilities.metadata.reference(name, () => fallback);
  const service = new KnowledgeSources(
    meta('state', null),
    meta('plans'),
    authorize,
    host.use(files.capture),
  );
  host.provide(services.sources, knowledgeService('sources', service));
  host.onDispose(() => service.close());
}
export const route = knowledgeRoute('sources', services.sources);
export const httpHandlers: Record<string, PluginRoute> = Object.fromEntries(
  Object.keys(knowledgeHttpSchemas.sources).map((id) => [id, route]),
);
export const responseContracts = Object.fromEntries(
  Object.entries(knowledgeHttpSchemas.sources).map(([id, { response }]) => [
    id,
    { kind: 'json' as const, statuses: [200], schema: response },
  ]),
);
