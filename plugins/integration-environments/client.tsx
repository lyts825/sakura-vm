/** 独立插件页面入口。 Independent plugin panel. */
import type { FeatureProps } from '../../apps/web/src/feature-shared';
import { IntegrationLabPanel } from '../../apps/web/src/IntegrationLabPanel';
const Panel = (props: FeatureProps) => <IntegrationLabPanel request={props.request} section="environments" />;
export const developmentSections = { 'integration-environments': Panel };
