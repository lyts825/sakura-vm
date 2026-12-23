import type { PluginPageProps } from '../../apps/web/src/plugin-client';
import { EventLabPanel } from '../../apps/web/src/EventLabPanel';
import '../../apps/web/src/plugin-fonts.css';
const Page = ({ request, token }: PluginPageProps) => (
  <EventLabPanel request={request} accessEpoch={token} authorized={!!token} />
);
export const pages = { 'event-lab': Page };
