/** 装配独立持久领域服务，停用时核销原任务。 Compose one persistent domain and drain owned work. */
import type { PluginContext, PluginRoute } from '../../apps/controller/src/plugin-api.ts';
import { knowledgeAuthorize, knowledgeRoute, knowledgeService } from '../../apps/controller/src/knowledge-http.ts';
import { knowledgeHttpSchemas } from '../../packages/contracts/src/contracts/knowledge-http.ts';
import { KnowledgeEvidence } from '../../apps/controller/src/knowledge-evidence.ts';
import { services } from './services.ts';
import { services as sources } from '../knowledge-sources/services.ts';
import { services as extract } from '../knowledge-extract/services.ts';
export { manifest } from './manifest.ts';
export async function activate(host: PluginContext) {
  const authorize = knowledgeAuthorize(host),
    meta = (name: string, fallback: unknown = []) =>
      host.capabilities.metadata.reference(name, () => fallback);
  const service = new KnowledgeEvidence(
    meta('citations'),
    host.use(sources.sources),
    host.use(extract.extract),
    authorize,
  );
  host.provide(services.evidence, knowledgeService('evidence', service));
  host.onDispose(() => service.close());
}
export const route = knowledgeRoute('evidence', services.evidence);
export const httpHandlers: Record<string, PluginRoute> = Object.fromEntries(
  Object.keys(knowledgeHttpSchemas.evidence).map((id) => [id, route]),
);
export const responseContracts = Object.fromEntries(
  Object.entries(knowledgeHttpSchemas.evidence).map(([id, { response }]) => [
    id,
    { kind: 'json' as const, statuses: [200], schema: response },
  ]),
);
