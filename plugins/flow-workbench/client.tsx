import type { PluginPageProps } from '../../apps/web/src/plugin-client';
import { FlowStudioPanel } from '../../apps/web/src/FlowStudioPanel';
import '../../apps/web/src/plugin-fonts.css';
const Page = ({ request, token }: PluginPageProps) => (
  <FlowStudioPanel request={request} accessEpoch={token} />
);
export const pages = { 'flow-studio': Page };
