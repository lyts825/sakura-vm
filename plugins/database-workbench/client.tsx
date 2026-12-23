import type { PluginPageProps } from '../../apps/web/src/plugin-client';
import { DatabaseEvolutionPanel } from '../../apps/web/src/DatabaseEvolutionPanel';
import '../../apps/web/src/plugin-fonts.css';
const Page = ({ request, token }: PluginPageProps) => (
  <DatabaseEvolutionPanel request={request} accessEpoch={token} />
);
export const pages = { 'database-evolution': Page };
