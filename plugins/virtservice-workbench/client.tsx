/** 多服务模拟工作室工作台按需加载。 */
import type {PluginPageProps} from '../../apps/web/src/plugin-client.tsx';
import {SeventhWorkbench} from '../../apps/web/src/SeventhWorkbench.tsx';
const Page=(props:PluginPageProps)=><SeventhWorkbench {...props} packId='service-virtualization-studio'/>;
export const pages={'service-virtualization-studio':Page};
