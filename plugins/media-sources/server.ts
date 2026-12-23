import type { PluginContext, PluginRoute } from '../../apps/controller/src/plugin-api.ts';
import { suiteAuthorize, suiteRoute, suiteService } from '../../apps/controller/src/suite-http.ts';
import { mediaHttpSchemas } from '../../packages/contracts/src/contracts/media-http.ts';
import { mediaRouteMetadata } from '../../packages/contracts/src/contracts/media-routes.generated.ts';
import { MediaSources } from '../../apps/controller/src/suite-media.ts';
import { services } from './services.ts';

export { manifest } from './manifest.ts';
export async function activate(host: PluginContext) {
  const authorize = suiteAuthorize(host),
    meta = (name: string) => host.capabilities.metadata.reference(name, () => null);
  const service = new MediaSources(meta('state'), meta('uploads'), authorize);
  host.onDispose(() => service.close());
  host.provide(services.sources, suiteService(mediaHttpSchemas.sources, service));
}
export const route = suiteRoute(
  'media-sources',
  mediaHttpSchemas.sources,
  services.sources,
  mediaRouteMetadata.sources,
);
export const httpHandlers: Record<string, PluginRoute> = Object.fromEntries(
  Object.keys(mediaHttpSchemas.sources).map((id) => [id, route]),
);
export const responseContracts = Object.fromEntries(
  Object.entries(mediaHttpSchemas.sources).map(([id, { response }]) => [
    id,
    { kind: 'json' as const, statuses: [200], schema: response },
  ]),
);
