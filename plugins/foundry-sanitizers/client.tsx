import type { FeatureProps } from '../../apps/web/src/feature-shared';
import { FoundryPanel } from '../../apps/web/src/FoundryPanel';
const Panel = (props: FeatureProps) => <FoundryPanel {...props} section="sanitizers" />;
export const developmentSections = { 'foundry-sanitizers': Panel };
