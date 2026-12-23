/** 只保存项目身份、运行回执与归档。调用方负责按项目串行化读写。
 * Persist project identities, run receipts and archives. Callers serialize access per project. */
import { join } from 'node:path';
import { z } from 'zod';
import { AppError } from '../../../packages/contracts/src/errors.ts';
import { vmDir } from './paths.ts';
import { readStore, writeStore } from './local-store.ts';
import { projectIdSchema } from './project-catalog.ts';
import { projectIdentitySchema, projectIdentityRunSchema, projectIdentityNetworkSchema } from './project-identity.ts';
import { sshAgentResourceSchema } from './ssh-agent-scope.ts';
import { gpgAgentResourceSchema } from './gpg-agent-scope.ts';

// 按存储时的字段顺序比较两份结构化回执。
// Compare structured receipts in their stored field order.
export const sameReceipt = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
// 按运行类型确定应核对的控制组名称。
// Derive the expected cgroup name from the run owner.
export const scopeName = (owner: ProjectRunOwner) => owner.kind === 'ssh' ? owner.cgroupName! :
  `sakura-${owner.kind === 'terminal' ? 'identity' : owner.kind}-${owner.runId}`;

export const bindingSchema = z.object({ directory: z.string().min(1), networkIsolation: z.enum(['host', 'private']) }).strict();
export const ownerSchema = z.object({ kind: z.enum(['task', 'main', 'service', 'terminal', 'ssh']), runId: z.uuid(), bootId: z.uuid(),
  cgroupName: z.string().regex(/^(openrc\.sakura-ssh-(default|[a-f0-9]{16})|system\.slice\/sakura-ssh-(default|[a-f0-9]{16})\.service)$/).optional(),
}).strict().refine(value => (value.kind === 'ssh') === Boolean(value.cgroupName));
export type ProjectRunOwner = z.infer<typeof ownerSchema>;
export const terminalSchema = z.object({ name: z.string().regex(/^sakura-terminal-(default|[a-f0-9]{16})-[a-z0-9-]{1,48}$/),
  persistent: z.boolean() }).strict();
export const cacheTransferSchema = z.object({ stageId: z.uuid(), manager: z.enum(['npm', 'pip']),
  build: z.string().regex(/^[a-f0-9]{64}$/), phase: z.enum(['pending', 'closed']) }).strict();
export type ProjectTaskResourceDescriptor = Omit<z.infer<typeof cacheTransferSchema>, 'phase'>;

const entrySchema = z.object({ version: z.literal(1), projectId: projectIdSchema, identity: projectIdentitySchema,
  runId: z.uuid(), owner: ownerSchema, sha256: z.string().regex(/^[a-f0-9]{64}$/),
  phase: z.enum(['intent', 'active', 'closed']), run: projectIdentityRunSchema.nullable(),
  cacheTransfer: cacheTransferSchema.optional(),
  sshAgent: sshAgentResourceSchema.optional(),
  gpgAgent: gpgAgentResourceSchema.optional(),
  terminal: terminalSchema.optional(),
  retirement: z.object({ reason: z.literal('guest-reboot'), bootId: z.uuid() }).strict().optional() }).strict()
  .superRefine((value, ctx) => {
    if (value.projectId !== value.identity.projectId || value.runId !== value.owner.runId ||
        (value.owner.kind === 'ssh' && !['openrc.sakura-ssh-' + value.projectId,
          'system.slice/sakura-ssh-' + value.projectId + '.service'].includes(value.owner.cgroupName!)) ||
        (Boolean(value.terminal) !== (value.owner.kind === 'terminal')) ||
        (value.terminal && !value.terminal.name.startsWith('sakura-terminal-' + value.projectId + '-')) ||
        (value.run && (value.run.runId !== value.runId || value.run.mode !== (value.owner.kind === 'terminal' ? 'independent' : 'inherit-current') ||
          value.run.projectId !== value.projectId || value.run.identityId !== value.identity.identityId ||
          value.run.registryId !== value.identity.registryId || value.run.revision !== value.identity.revision ||
          value.run.bootId !== value.owner.bootId || value.run.cgroupName !== scopeName(value.owner))) ||
        (value.phase === 'active' && !value.run) ||
        ((value.sshAgent || value.gpgAgent) && value.owner.kind !== 'task') ||
        (value.sshAgent && value.gpgAgent) || (value.cacheTransfer && value.owner.kind !== 'task') ||
        (value.cacheTransfer?.phase === 'closed' && value.phase !== 'closed') ||
        (value.retirement && (value.phase !== 'closed' || value.retirement.bootId === value.owner.bootId)) ||
        (value.phase === 'closed' && value.run?.phase === 'active' && !value.retirement))
      ctx.addIssue({ code: 'custom', message: '项目账号运行记录不完整' });
  });
export type Entry = z.infer<typeof entrySchema>;
export const networkLeaseSchema = z.object({ version: z.literal(1), phase: z.literal('pending'), releaseId: z.uuid(),
  network: projectIdentityNetworkSchema }).strict();
export const networkReleaseIntentSchema = z.object({ version: z.literal(1), releaseId: z.uuid(), bootId: z.uuid(),
  identity: projectIdentitySchema, lease: networkLeaseSchema.nullable() }).strict().superRefine((value, ctx) => {
  if (value.lease && (value.identity.networkIsolation !== 'private' ||
      value.lease.releaseId !== value.releaseId || value.lease.network.bootId !== value.bootId ||
      (['projectId', 'identityId', 'registryId', 'revision'] as const).some(key =>
        value.lease!.network[key] !== value.identity[key])))
    ctx.addIssue({ code: 'custom', message: '项目网络核销身份不完整' });
});
export type ProjectNetworkReleaseIntent = z.infer<typeof networkReleaseIntentSchema>;
const networkReleaseStateSchema = z.object({ intent: networkReleaseIntentSchema,
  phase: z.enum(['intent', 'pending', 'released']) }).strict();
const journalSchema = z.object({ version: z.literal(1), projectId: projectIdSchema,
  identity: projectIdentitySchema.nullable(),
  pending: z.object({ kind: z.enum(['ensure', 'rebind']), binding: bindingSchema }).strict().nullable(),
  networkRelease: networkReleaseStateSchema.nullable().optional(),
  runs: z.array(entrySchema).max(1024) }).strict().superRefine((value, ctx) => {
    if ((value.identity && value.identity.projectId !== value.projectId) ||
        value.runs.some(run => run.projectId !== value.projectId) ||
        new Set(value.runs.map(run => run.runId)).size !== value.runs.length ||
        (value.pending?.kind === 'rebind' && !value.identity) ||
        (value.networkRelease && (value.networkRelease.intent.identity.projectId !== value.projectId ||
          (value.networkRelease.phase !== 'released' && !sameReceipt(value.networkRelease.intent.identity, value.identity)))))
      ctx.addIssue({ code: 'custom', message: '项目账号登记记录不完整' });
  });
type Journal = z.infer<typeof journalSchema>;

export class ProjectRunJournal {
  // 默认把登记和归档都存放在所属实例目录。
  // Keep both the register and its archives under the VM unless a root is supplied.
  constructor(private readonly rootDirectory?: string) {}

  // 校验项目标识后定位当前登记文件。
  // Resolve the current register using a checked project ID.
  file(vmId: string, id: string) {
    return join(this.rootDirectory || vmDir(vmId), 'project-identities', projectIdSchema.parse(id) + '.json');
  }

  // 仅在文件缺失时返回空登记，格式或归属错误都阻止继续操作。
  // Start empty only for a missing file and reject malformed or misplaced state.
  async read(vmId: string, id: string) {
    try {
      const value = journalSchema.parse(await readStore(this.file(vmId, id), (): Journal => ({
        version: 1, projectId: id, identity: null, pending: null, runs: [] })));
      if (value.projectId !== id) throw new Error('wrong project');
      return value;
    } catch {
      throw new AppError('项目账号主机登记无法核对，保留原记录', 409, 'PROJECT_IDENTITY_HOST_CHANGED');
    }
  }

  // 按运行与网络约束校验整份登记，再原子替换。
  // Validate the complete run and network state before atomic replacement.
  save(vmId: string, id: string, value: Journal) {
    return writeStore(this.file(vmId, id), journalSchema.parse(value));
  }

  // 按项目和运行标识定位单份结束回执。
  // Address a closed receipt by validated project and run IDs.
  private archiveFile(vmId: string, id: string, runId: string) {
    return join(this.rootDirectory || vmDir(vmId), 'project-identities', projectIdSchema.parse(id),
      'closed-runs', z.uuid().parse(runId) + '.json');
  }

  // 读取结束回执，区分不存在和内容不可信。
  // Distinguish a missing archive from an invalid closed receipt.
  async archived(vmId: string, id: string, runId: string): Promise<Entry | null> {
    try {
      const absent = Symbol('archive absent');
      const value = await readStore<unknown>(this.archiveFile(vmId, id, runId), () => absent);
      if (value === absent) return null;
      const entry = entrySchema.parse(value);
      if (entry.projectId !== id || entry.runId !== runId || entry.phase !== 'closed') throw new Error('wrong archive');
      return entry;
    } catch {
      throw new AppError('项目账号历史记录无法核对，保留原记录', 409, 'PROJECT_IDENTITY_HOST_CHANGED');
    }
  }

  // 先保存并核对可归档的结束回执，再从当前登记移除，保留未完成的缓存交接。
  // Archive closed runs before trimming the register and retain pending cache transfers.
  async compact(vmId: string, id: string, journal: Journal) {
    if (journal.runs.length < 1024) return;
    const closed = journal.runs.filter(run => run.phase === 'closed' && run.cacheTransfer?.phase !== 'pending').slice(0, 512);
    if (!closed.length)
      throw new AppError('项目账号未确认的运行记录达到上限，请先完成所属运行清理', 409, 'PROJECT_IDENTITY_HOST_LIMIT');
    // 先把完整 closed 回执写成持久墓碑再从有界日志移除；部分归档失败保留原日志。
    // 已归档的 UUID 仍参与准入检查，不能被再次用于新的执行。
    for (const entry of closed) {
      const prior = await this.archived(vmId, id, entry.runId);
      if (prior && !sameReceipt(prior, entry))
        throw new AppError('项目账号历史记录与原运行不符', 409, 'PROJECT_IDENTITY_HOST_CHANGED');
      if (!prior) await writeStore(this.archiveFile(vmId, id, entry.runId), entrySchema.parse(entry));
      if (!sameReceipt(await this.archived(vmId, id, entry.runId), entry))
        throw new AppError('项目账号历史记录写入未确认', 503, 'PROJECT_IDENTITY_HOST_CHANGED');
    }
    const retired = new Set(closed.map(run => run.runId));
    journal.runs = journal.runs.filter(run => !retired.has(run.runId));
    await this.save(vmId, id, journal);
  }
}
