import type { PluginPageProps } from '../../apps/web/src/plugin-client';
import { LearningLabPanel } from '../../apps/web/src/LearningLabPanel';
import '../../apps/web/src/plugin-fonts.css';
const Page = ({ request, token }: PluginPageProps) => (
  <LearningLabPanel request={request} accessEpoch={token} authorized={!!token} />
);
export const pages = { 'learning-lab': Page };
