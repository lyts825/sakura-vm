/**
 * 模块职责（中文）：实例配置、持久化记录和公开视图契约，同时校验创建、组织和高可用/迁移身份数据。
 * Module responsibility (English): VM configuration, persistent records and HA/migration identities.
 * 详细范围（中文）：公开入口包括 DiskEncryptionConfig, BOOT_TIMEOUT_MS, MigrationFingerprint, createSchema, VMConfig, VMStatus, DesktopView, Snapshot, organizationSchema, VMRecord, haPromotionSchema, HaPromotion, haWitnessEnrollmentSchema, HaWitnessEnrollment, haRetirementSchema, HaRetirement；职责覆盖实例配置、持久记录及高可用迁移身份，字段与行为边界由本文件类型、校验分支及清理流程共同定义
 * Detailed scope (English): Public entry points include DiskEncryptionConfig, BOOT_TIMEOUT_MS, MigrationFingerprint, createSchema, VMConfig, VMStatus, DesktopView, Snapshot, organizationSchema, VMRecord, haPromotionSchema, HaPromotion, haWitnessEnrollmentSchema, HaWitnessEnrollment, haRetirementSchema, HaRetirement. The scope covers VM configuration, persistent records and HA/migration identities. Types, validation branches and cleanup paths define its data/behavior boundaries
 */
import { z } from 'zod';
import type { DesktopPreferences } from '../desktop-preferences.ts';
import type { SandboxPolicy } from '../sandbox.ts';
import { hardwareSchema, hardwareIssues } from '../hardware.ts';
import { recoveryOriginSchema } from './domain-recovery.ts';
export type DiskEncryptionConfig = { format: 'luks'; secretName: string };
export const BOOT_TIMEOUT_MS = 270_000;
export type MigrationFingerprint = { recordHash: string; diskSize: number; diskMtimeMs: number };

export const createSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(32)
      .regex(/^[a-z][a-z0-9-]*$/, '名称以小写字母开头，仅含字母、数字和短横线'),
    memoryMiB: z.number().int().min(256).max(8192).default(512),
    cpus: z.number().int().min(1).max(8).default(2),
    diskGiB: z.number().int().min(2).max(128).default(8),
    storagePoolId: z
      .string()
      .regex(/^(default|[a-f0-9]{16})$/)
      .optional(),
    accelerator: z.enum(['auto', 'tcg', 'whpx']).default('auto'),
    firmware: z.enum(['bios', 'uefi']).optional(),
    distro: z.enum(['alpine', 'debian', 'ubuntu']).optional(),
    architecture: z.enum(['x86_64', 'aarch64']).optional(),
    template: z.enum(['none', 'node', 'python', 'rust']).optional(),
    hardware: hardwareSchema.optional(),
    forwards: z
      .array(
        z.object({
          name: z.string().trim().max(40).optional(),
          host: z.number().int().min(1024).max(65535),
          guest: z.number().int().min(1).max(65535),
        }),
      )
      .max(12)
      .default([]),
  })
  .strict()
  .superRefine(/**
   * 中文功能：在字段校验后汇总硬件组合、ARM64 平台组合及重复主机转发端口的问题。
   * English: After field validation, collect hardware-combination, ARM64-platform and duplicate host-forwarding-port issues.
   * 输入 / Inputs: v 为已经字段解析的 VM 配置 / the field-parsed VM configuration; ctx 为本次 Zod 问题收集上下文 / this parse's Zod issue context.
   * 结果与影响：无返回值；通过 ctx.addIssue 把错误关联到 hardware、distro、firmware、accelerator 或 forwards 字段，不创建 VM 或探测宿主。
   * Result and effects: Return no value; add field-associated issues through ctx.addIssue without creating a VM or probing the host.
   * 设计思路：单字段类型不能表达这些跨字段关系，故在 superRefine 一次收集；ARM64 当前声明要求 Debian、UEFI、非 WHPX，转发通过 Set 检查 host 唯一性。
   * Design: Individual field types cannot express these relationships, so superRefine collects them together. The current ARM64 declaration requires Debian, UEFI and a non-WHPX accelerator; a Set checks host-port uniqueness.
   */ (v, ctx) => {
    for (const message of hardwareIssues(v)) ctx.addIssue({ code: 'custom', message, path: ['hardware'] });
    if (v.architecture === 'aarch64') {
      if (v.distro !== 'debian')
        ctx.addIssue({ code: 'custom', message: 'ARM64 当前支持 Debian 12', path: ['distro'] });
      if (v.firmware !== 'uefi')
        ctx.addIssue({ code: 'custom', message: 'ARM64 需要 UEFI 固件', path: ['firmware'] });
      if (v.accelerator === 'whpx')
        ctx.addIssue({ code: 'custom', message: 'ARM64 在 Windows 上使用 TCG', path: ['accelerator'] });
    }
    if (new Set(v.forwards.map((p) => p.host)).size !== v.forwards.length)
      ctx.addIssue({ code: 'custom', message: '主机端口不能重复', path: ['forwards'] });
  });
export type VMConfig = z.infer<typeof createSchema>;
export type VMStatus = 'stopped' | 'starting' | 'running' | 'paused' | 'stopping' | 'error';
export type DesktopView = {
  status: 'unavailable' | 'not-installed' | 'installing' | 'starting' | 'stopped' | 'ready' | 'error';
  log: string;
  error?: string;
  preferences?: DesktopPreferences;
  projectId?: string;
  directory?: string;
  networkIsolation?: 'host' | 'private';
  bindingMismatch?: boolean;
  cleanupPending?: boolean;
};
export type Snapshot = {
  id: string;
  name: string;
  createdAt: string;
  note?: string;
  diskGiB?: number;
  pendingResize?: boolean;
  consistency?: 'offline' | 'filesystem' | 'vmstate';
  stateFingerprint?: string;
};
export const organizationSchema = z
  .object({
    group: z.string().trim().max(40).default(''),
    tags: z.array(z.string().trim().min(1).max(24)).max(12).default([]),
    favorite: z.boolean().default(false),
  })
  .strict();
export type VMRecord = VMConfig & {
  id: string;
  diskEncryption?: DiskEncryptionConfig;
  sandbox?: SandboxPolicy;
  /** 本体镜像资产创建的持久网络约束，不由通用配置更新降级。 */
  managedNetwork?: 'isolated' | 'nat';
  // Only the rescue executor creates these disposable guests. They cannot be restarted.
  rescueOf?: string;
  createdAt: string;
  snapshots: Snapshot[];
  // New disks use the serial readiness marker before the first SSH probe.
  // It remains optional so older records keep their existing startup path.
  bootstrapped?: boolean;
  lastUsedAt?: string;
  lastError?: string;
  organization?: z.infer<typeof organizationSchema>;
  pendingResize?: boolean;
  migrationOrigin?: {
    sourceHostId: string;
    transferId: string;
    targetName: string;
    sourceVmId?: string;
    snapshotId?: string;
    diskSha256?: string;
  };
  haPromotion?: HaPromotion;
  haReplicaActivation?: z.infer<typeof haReplicaActivationSchema>;
  haRetirement?: HaRetirement;
  haWitnessEnrollment?: HaWitnessEnrollment;
  liveMigrationFence?: LiveMigrationFence;
  liveMigrationOrigin?: LiveMigrationOrigin;
  // Snapshot clones retain an independent baseline disk for three-way workspace merges.
  branchOrigin?: { sourceVmId: string; snapshotId: string; createdAt: string };
  mergeOrigin?: {
    branchVmId: string;
    targetVmId: string;
    snapshotId: string;
    path: string;
    mergedAt: string;
    appliedFiles: number;
  };
};
export const haPromotionSchema = z
  .object({
    peerId: z.uuid(),
    targetHostId: z.uuid(),
    transferId: z.uuid(),
    remoteVmId: z.uuid(),
    snapshotId: z.uuid(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    fencedAt: z.iso.datetime(),
    status: z.enum(['fenced', 'accepted']),
    updatedAt: z.iso.datetime(),
    error: z.string().max(500).optional(),
  })
  .strict();
export type HaPromotion = z.infer<typeof haPromotionSchema>;
export const haWitnessEnrollmentSchema = z
  .object({
    targetHostId: z.uuid(),
    failureThreshold: z.number().int().min(2).max(10),
    registeredAt: z.iso.datetime(),
  })
  .strict();
export type HaWitnessEnrollment = z.infer<typeof haWitnessEnrollmentSchema>;
export const haRetirementSchema = z
  .object({
    sourceHostId: z.uuid(),
    transferId: z.uuid(),
    sourceVmId: z.uuid(),
    snapshotId: z.uuid(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    retiredAt: z.iso.datetime(),
  })
  .strict();
export type HaRetirement = z.infer<typeof haRetirementSchema>;

/** 只有同一份导入副本才能复用退役回执。 */
export function matchesHaRetirement(receipt: HaRetirement, replica: Omit<HaRetirement, 'retiredAt'>) {
  return haRetirementSchema.safeParse(receipt).success &&
    receipt.sourceHostId === replica.sourceHostId && receipt.sourceVmId === replica.sourceVmId &&
    receipt.transferId === replica.transferId && receipt.snapshotId === replica.snapshotId && receipt.sha256 === replica.sha256;
}

export const haReplicaActivationSchema = haRetirementSchema.omit({ retiredAt: true }).extend({
  remoteVmId: z.uuid(), writeAuthorizedAt: z.iso.datetime(),
}).strict();
export const liveMigrationCompletionSchema = z.object({
  version: z.literal(1),
  sourceVmId: z.uuid(), sourceHostId: z.uuid(), sourceProcessId: z.uuid(),
  targetHostId: z.uuid(), targetVmId: z.uuid(), transferId: z.uuid(), sessionId: z.uuid(),
  projectsDigest: z.string().regex(/^[a-f0-9]{64}$/),
  sourceStoppedAt: z.iso.datetime(), targetVerifiedAt: z.iso.datetime(), confirmedAt: z.iso.datetime(),
}).strict();
export const liveMigrationFenceIdentitySchema = z
  .object({
    targetHostId: z.uuid(),
    targetVmId: z.uuid(),
    transferId: z.uuid(),
    fencedAt: z.iso.datetime(),
    // Optional for records written before durable completion verification was introduced.
    peerId: z.uuid().optional(), sourceHostId: z.uuid().optional(), sessionId: z.uuid().optional(),
    projectsDigest: z.string().regex(/^[a-f0-9]{64}$/).optional(), sourceProcessId: z.uuid().optional(),
    origin: recoveryOriginSchema.optional(),
  })
  .strict();
export const liveMigrationFenceSchema = liveMigrationFenceIdentitySchema.extend({
  sourceStopped: z.object({ sourceProcessId: z.uuid(), stoppedAt: z.iso.datetime() }).strict().optional(),
  completion: liveMigrationCompletionSchema.optional(),
}).superRefine((fence, context) => {
  if (fence.sourceStopped && fence.sourceStopped.sourceProcessId !== fence.sourceProcessId)
    context.addIssue({ code: 'custom', path: ['sourceStopped'], message: '来源停止回执不属于原进程' });
  if (fence.completion) {
    const proof = fence.completion;
    if (!fence.peerId || !fence.sourceStopped ||
      proof.sourceStoppedAt !== fence.sourceStopped.stoppedAt ||
      ['sourceHostId', 'sourceProcessId', 'targetHostId', 'targetVmId', 'transferId', 'sessionId', 'projectsDigest']
        .some(key => proof[key as keyof typeof proof] !== fence[key as keyof typeof fence]))
      context.addIssue({ code: 'custom', path: ['completion'], message: '完成证明与原迁移票据不匹配' });
  }
});
export type LiveMigrationFence = z.infer<typeof liveMigrationFenceSchema>;
export const liveMigrationOriginSchema = z
  .object({
    sourceHostId: z.uuid(),
    sourceVmId: z.uuid(),
    transferId: z.uuid(),
    status: z.enum(['prepared', 'received', 'ready']),
    completionProtocol: z.literal(1).optional(),
    sessionId: z.uuid().optional(), projectsDigest: z.string().regex(/^[a-f0-9]{64}$/).optional(),
    prepareDigest: z.string().regex(/^[a-f0-9]{64}$/).optional(),
    prepareReceipt: z.object({
      targetVmId: z.uuid(), sessionId: z.uuid(), targetDiskNode: z.string().min(1).max(64),
      diskPort: z.number().int().min(1024).max(65535), statePort: z.number().int().min(1024).max(65535),
      completionProtocol: z.literal(1).optional(),
    }).strict().optional(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .strict().superRefine((origin, context) => {
    if (origin.prepareReceipt && (origin.prepareReceipt.sessionId !== origin.sessionId ||
        origin.prepareReceipt.completionProtocol !== origin.completionProtocol))
      context.addIssue({ code: 'custom', path: ['prepareReceipt'], message: '准备回执不属于原迁移会话' });
  });
export type LiveMigrationOrigin = z.infer<typeof liveMigrationOriginSchema>;
export type VMView = VMRecord & {
  configRevision?: string;
  activeAccelerator?: 'tcg' | 'whpx';
  memoryTargetMiB?: number;
  status: VMStatus;
  poweredOn: boolean;
  startedAt?: string;
  diskBytes: number;
};
