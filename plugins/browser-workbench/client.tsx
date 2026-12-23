import type {PluginPageProps} from '../../apps/web/src/plugin-client';
import {BrowserLabPanel} from '../../apps/web/src/BrowserLabPanel';
import '../../apps/web/src/plugin-fonts.css';
const Page=({request,token}:PluginPageProps)=><BrowserLabPanel request={request} accessEpoch={token}/>;
export const pages={'browser-lab':Page};
