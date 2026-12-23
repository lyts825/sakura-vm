import type { PluginContext, PluginRoute } from '../../apps/controller/src/plugin-api.ts';
import { suiteAuthorize, suiteRoute, suiteService } from '../../apps/controller/src/suite-http.ts';
import { learningHttpSchemas } from '../../packages/contracts/src/contracts/learning-http.ts';
import { learningRouteMetadata } from '../../packages/contracts/src/contracts/learning-routes.generated.ts';
import { LearningProgress } from '../../apps/controller/src/suite-learning.ts';
import { services } from './services.ts';
import { services as coursesServices } from '../learning-courses/services.ts';
import { services as sessionsServices } from '../learning-sessions/services.ts';
export { manifest } from './manifest.ts';
export async function activate(host: PluginContext) {
  const authorize = suiteAuthorize(host),
    meta = (name: string) => host.capabilities.metadata.reference(name, () => null);
  const service = new LearningProgress(
    'learning-progress',
    meta('state'),
    authorize,
    host.use(coursesServices.courses),
    {
      'learning-courses': host.use(coursesServices.courses),
      'learning-sessions': host.use(sessionsServices.sessions),
    },
  );
  host.onDispose(() => service.close());
  host.provide(services.progress, suiteService(learningHttpSchemas.progress, service));
}
export const route = suiteRoute(
  'learning-progress',
  learningHttpSchemas.progress,
  services.progress,
  learningRouteMetadata.progress,
);
export const httpHandlers: Record<string, PluginRoute> = Object.fromEntries(
  Object.keys(learningHttpSchemas.progress).map((id) => [id, route]),
);
export const responseContracts = Object.fromEntries(
  Object.entries(learningHttpSchemas.progress).map(([id, { response }]) => [
    id,
    { kind: 'json' as const, statuses: [200], schema: response },
  ]),
);
