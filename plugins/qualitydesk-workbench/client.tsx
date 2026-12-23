/** 数据质量工作室工作台按需加载。 */
import type {PluginPageProps} from '../../apps/web/src/plugin-client.tsx';
import {SeventhWorkbench} from '../../apps/web/src/SeventhWorkbench.tsx';
const Page=(props:PluginPageProps)=><SeventhWorkbench {...props} packId='data-quality-studio'/>;
export const pages={'data-quality-studio':Page};
