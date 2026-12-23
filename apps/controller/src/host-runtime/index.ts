/**
 * 模块职责：提供宿主资源治理单例及契约导出，确保各领域共享同一预算与清理目录。
 * Module purpose: Exports the shared host governor and contracts so all domains use the same budget and cleanup directory.
 */
import { HostRuntime } from './governor.ts';

/** One governor per Sakura host process. Importing it starts no worker or timer. */
export const hostRuntime = new HostRuntime();
export { HostRuntime, HOST_BUDGETS } from './governor.ts';
export type { ResourceRequest, ResourceRegistration, ResourceLease, Budget } from './governor.ts';
export { captureResourceContext, resourceContext, withResourceContext } from './context.ts';
export type { HostRuntimeView, ResourceIdentity, ResourceLane, ResourceView } from '../../../../packages/contracts/src/contracts/host-runtime.ts';
