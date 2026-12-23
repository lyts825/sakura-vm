/**
 * 模块职责：保留旧服务端模型导出入口，实际模型、错误及路径契约来自各自权威模块。
 * Module purpose: Preserves legacy model exports while contracts, errors and paths remain owned by their authoritative modules.
 */
// Compatibility facade. New consumers import contracts and host paths directly.
export * from '../../../packages/contracts/src/contracts/vm.ts';
export { AppError } from '../../../packages/contracts/src/errors.ts';
export { checkedId, guestPath } from '../../../packages/contracts/src/paths.ts';
export { ROOT, DATA, VM_ROOT, IMAGE, PORT, vmDir, setVmStorageRoot } from './paths.ts';
export { desktopPreferencesSchema, defaultDesktopPreferences } from '../../../packages/contracts/src/desktop-preferences.ts';
export type { DesktopPreferences } from '../../../packages/contracts/src/desktop-preferences.ts';
