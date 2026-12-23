import type { PluginPageProps } from '../../apps/web/src/plugin-client';
import { EvaluationStudioPanel } from '../../apps/web/src/EvaluationStudioPanel';
import '../../apps/web/src/plugin-fonts.css';
const Page = ({ request, token }: PluginPageProps) => (
  <EvaluationStudioPanel request={request} accessEpoch={token} />
);
export const pages = { 'model-evaluation': Page };
