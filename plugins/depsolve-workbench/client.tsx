/** 依赖求解工作室工作台按需加载。 */
import type {PluginPageProps} from '../../apps/web/src/plugin-client.tsx';
import {SeventhWorkbench} from '../../apps/web/src/SeventhWorkbench.tsx';
const Page=(props:PluginPageProps)=><SeventhWorkbench {...props} packId='dependency-resolution-studio'/>;
export const pages={'dependency-resolution-studio':Page};
