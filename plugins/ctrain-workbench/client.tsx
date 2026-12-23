/** 经典模型训练实验工作台按需加载。 */
import type {PluginPageProps} from '../../apps/web/src/plugin-client.tsx';
import {SeventhWorkbench} from '../../apps/web/src/SeventhWorkbench.tsx';
const Page=(props:PluginPageProps)=><SeventhWorkbench {...props} packId='classical-training-lab'/>;
export const pages={'classical-training-lab':Page};
