/** 统一订阅会话变更，并定义多个账户面板共享的视图字段。
 * Subscribe to session changes and share the account panels’ view types. */
import { useSyncExternalStore } from 'react';
import { controllerSession } from '../controller-session';

export type SharedVm = { id: string; name: string; status: string; distro?: string;
  cpus: number; memoryMiB: number; diskGiB: number };
export type UserView = { id: string; username: string; role: 'owner' | 'viewer' | 'member';
  vmIds: string[]; expiresAt: number | null; createdAt: string };
export type TerminalGrantView = { id: string; vmId: string; session: string; projectId?: string;
  terminalId?: string; expiresAt: number };

/** 生成当前端口的 localhost 首页地址。
 * Return the localhost home URL on this port. */
export const localhostUrl = () => `http://localhost:${location.port || '80'}/`;

/** 凭证替换或撤销时更新订阅者。
 * Notify subscribers on token replacement or revocation. */
export const useToken = () => useSyncExternalStore(controllerSession.subscribe, controllerSession.getToken);

/** 订阅当前登录主体和角色。
 * Subscribe to the active principal and role. */
export const usePrincipal = () => useSyncExternalStore(controllerSession.subscribe, controllerSession.getPrincipal);

/** 订阅账户登录模式。
 * Subscribe to account mode. */
export const useAccountMode = () => useSyncExternalStore(controllerSession.subscribe, controllerSession.getAccountMode);
