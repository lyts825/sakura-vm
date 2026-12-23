/** 插件独立工作台入口。 */
import type { FeatureProps } from '../../apps/web/src/feature-shared';
import { DataPanel } from '../../apps/web/src/DataLabPanel';
const Panel = (props: FeatureProps) => <DataPanel {...props} section="experiments" />;
export const developmentSections = { 'data-experiments': Panel };
