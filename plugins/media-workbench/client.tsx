import type { PluginPageProps } from '../../apps/web/src/plugin-client';
import { MediaStudioPanel } from '../../apps/web/src/MediaStudioPanel';
import '../../apps/web/src/plugin-fonts.css';
const Page = ({ request, token }: PluginPageProps) => (
  <MediaStudioPanel request={request} accessEpoch={token} />
);
export const pages = { 'media-studio': Page };
