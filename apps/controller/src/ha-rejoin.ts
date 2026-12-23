/** Identifies exactly the HA state an operator reviewed. This is not a credential. */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AppError } from '../../../packages/contracts/src/errors.ts';
import type { HaPromotion } from '../../../packages/contracts/src/contracts/vm.ts';

export const haRejoinKeySchema = z.string().regex(/^(local|witness|recovery):[a-f0-9-]{36}:[a-f0-9]{64}$/i);

export function haRejoinKey(kind: 'local' | 'witness' | 'recovery', vmId: string,
  fields: readonly (string | number | undefined)[]) {
  const digest = createHash('sha256').update(JSON.stringify([kind, vmId, ...fields])).digest('hex');
  return `${kind}:${vmId}:${digest}`;
}

export function localRejoinKey(id: string, promotion?: HaPromotion) {
  if (!promotion) return undefined;
  return haRejoinKey('local', promotion.remoteVmId, [id, promotion.peerId, promotion.targetHostId,
    promotion.transferId, promotion.snapshotId, promotion.sha256, promotion.fencedAt, promotion.status]);
}

export function requireHaRejoinKey(provided?: string, expected?: string) {
  if (!provided || provided !== expected)
    throw new AppError('退出确认缺失或接管记录已变化，请刷新并重新核对目标及写入数据', 409, 'HA_REJOIN_CHANGED');
}
