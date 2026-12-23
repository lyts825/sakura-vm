/**
 * 模块职责：集中声明能力目录与参数校验规则，供界面展示及服务端执行前验证共同使用。
 * Module purpose: Declares the capability catalogue and parameter schemas shared by presentation and execution-time validation.
 */
import { z } from 'zod';
import type { CapabilityActionView } from '../../../packages/contracts/src/capability-actions.ts';
import { timeWindowSchema } from './automation-policy.ts';
import { cpuTopologySchema, deviceProfileSchema } from '../../../packages/contracts/src/hardware.ts';
import { reservationSchema } from './resource-policies.ts';
import { diskHealthThresholds } from './host-disk-health.ts';
import { powerPolicySchema } from './power-policy.ts';
import { networkEmulationShape } from './network-emulation.ts';
import { networkQuotaShape } from './network-quota.ts';
import { projectQuotaShape } from './project-quota.ts';
import { guestQuotaShape } from './guest-quota.ts';
import { egressPolicyShape } from './egress-policy.ts';
import { natHairpinShape } from './nat-hairpin.ts';
import { flamegraphOptions } from './flamegraph.ts';
import { ebpfProfileOptions } from './ebpf-profiler.ts';
import { coldMigrationInput, maintenanceDrainInput } from './cold-migration.ts';
import { snapshotReplicationInput } from './snapshot-replications.ts';
import { notebookInput } from './notebook-environments.ts';
import { browserIdeInput } from './browser-ide.ts';
import { storagePoolInput } from './storage-pools.ts';
import { tieringInput } from './storage-tiering.ts';
import { disasterRecoveryInput } from './disaster-recovery-drill.ts';
import { objectBackupInput } from './object-backup.ts';
import { wireGuardInput } from './wireguard-overlay.ts';
import { teamTemplateInput } from './team-templates.ts';
import { acmeInput } from './acme-renewal.ts';
import { processInteropInput } from './process-interop.ts';
import { sshAgentForwardInput } from './ssh-agent-forward.ts';
import { gpgAgentForwardInput } from './gpg-agent-forward.ts';
import { gpuAccelerationInput } from './gpu-acceleration.ts';
import { syscallProfileInput } from './syscall-profile.ts';
import { serviceMeshPolicy } from './service-mesh.ts';
import { gpuComputeInput } from './gpu-compute.ts';
import { passthroughDevice } from './device-passthrough-preview.ts';

export const relativePath = z
  .string()
  .min(1)
  .max(512)
  .refine(
    (value) =>
      !value.startsWith('/') &&
      !value.includes('\\') &&
      !value.includes(':') &&
      !value.split('/').includes('..') &&
      !/[\x00-\x1f]/.test(value),
    '需要项目内的相对路径',
  );
const label = z.string().trim().min(1).max(120);
const argv = z.array(z.string().max(4096)).min(1).max(80);
const timeout = z.number().int().min(1).max(1800).default(60);
const uuid = z.uuid();
const projectId = z
  .string()
  .regex(/^(default|[a-f0-9]{16})$/)
  .default('default');
const target = z.object({ vmId: uuid, projectId }).strict();
/**
 * 入口 / Entry: action.
 * 功能：在集中声明能力目录与参数校验规则中，执行此领域的具体处理步骤并返回其结果；本入口产生 `({ name, scope, schema: z.object(shape).strict(), example, note, requiresGuest, writes })` 供上层消费（`capability-definitions.ts`）。
 * Purpose: Executes the domain-specific processing steps and returns their outcome in `capability-definitions.ts`; this entry produces `({ name, scope, schema: z.object(shape).strict(), example, note, requiresGuest, writes })` for its caller. Module context: Declares the capability catalogue and parameter schemas shared by presentation and execution-time validation.
 * 处理：通过 `z.object().strict`, `z.object` 协调依赖；下列分支决定是否继续、返回或拒绝。
 * Processing: Coordinates its dependencies through `z.object().strict`, `z.object`; the branches below determine continuation, return or refusal.
 * 输入 / Inputs: name: string; scope: CapabilityActionView['scope']; shape: T; example: Record<string, unknown>; note: string; requiresGuest: default=true; writes: default=false
 * 输出 / Returns: `({ name, scope, schema: z.object(shape).strict(), example, note, requiresGuest, writes })`.
 * 副作用 / Effects: 此函数体没有直接状态赋值；所委派调用的 I/O 见其提供者契约 / no direct state assignment in this body; delegated I/O follows the provider contract.
 * 失败 / Failure: 无直接 throw；依赖调用仍可能抛出或拒绝，处理方式见本实现 / no direct throw; dependency calls may throw or reject as handled by this implementation.
 */
const action = <T extends z.ZodRawShape>(
  name: string,
  scope: CapabilityActionView['scope'],
  shape: T,
  example: Record<string, unknown>,
  note: string,
  requiresGuest = true,
  writes = false,
) => ({ name, scope, schema: z.object(shape).strict(), example, note, requiresGuest, writes });

export const capabilityDefinitions = {
  'gpu-compute-passthrough': action(
    'CUDA/ROCm 直通可见性', 'next', gpuComputeInput.shape,
    { provider: 'auto' },
    '读取客户机 nvidia-smi 或 rocminfo 的 GPU 列表及相应设备节点。仅检查可见性，不配置 PCI 直通，也不执行计算负载。',
    true, false,
  ),
  'pci-usb-passthrough': action(
    'PCI 与 USB 直通声明预览', 'next',
    { mode: z.enum(['status', 'preview']).default('status'),
      device: passthroughDevice.optional() },
    { mode: 'preview', device: { kind: 'usb', vendorId: 0x1234, productId: 0x5678 } },
    '校验 USB VID:PID 或 PCI BDF；PCI 在 Linux 上只读检查 IOMMU 组及 VFIO 驱动，Windows 报告不支持。不会连接设备；实际 USB 连接使用 USB 热插拔。',
    false, false,
  ),
  'vtpm-key-enrollment': action(
    'vTPM 密钥登记', 'next',
    { mode: z.enum(['status', 'save', 'remove']).default('status'),
      fingerprint: z.string().regex(/^[0-9a-f]{64}$/).optional(),
      label: z.string().trim().min(1).max(80).optional(),
      enrolledAt: z.iso.datetime().optional(),
      rotateAfterDays: z.number().int().min(1).max(3650).optional() },
    { mode: 'status' },
    '只保存公钥 SHA-256 指纹和轮换日期；save 需要 fingerprint、label、rotateAfterDays，remove 需要 fingerprint。不存储私钥，不验证 TPM 报价，也不创建虚拟 TPM。',
    false, true,
  ),
  'service-mesh': action(
    '服务网格边车', 'next',
    { mode: z.enum(['status', 'save', 'remove', 'start', 'stop']).default('status'),
      policy: serviceMeshPolicy.optional() },
    { mode: 'status' },
    '按项目保存固定环回 TCP Envoy 策略。save 需要名称、监听端口和上游端口；start 在运行中的客户机校验配置并启动，stop 停止当前项目边车，remove 删除策略。需要客户机已安装 Envoy 与 tmux；不会开放管理端口。',
    false, true,
  ),
  'syscall-profile': action(
    '系统调用隔离', 'extended', syscallProfileInput.shape,
    { mode: 'status' },
    'install 在客户机安装 Python 与 libseccomp 并实测过滤器。run 需要 command、confirmed=true，可选 restricted 或 networkless 策略；只约束这一次命令及其子进程，不更改客户机全局策略，也不隔离文件系统。',
    true, true,
  ),
  'gpu-acceleration': action(
    'GPU 与 3D 加速', 'suite', gpuAccelerationInput.shape,
    { mode: 'status' },
    '先在虚拟设备档案选择 Virtio GPU 或 VirGL，停机后应用并重启。status 检查客户机 DRM 与实际 Mesa 渲染器；install-mesa 为 VirGL 安装 Mesa EGL 工具并重新验证。',
    true, true,
  ),
  'ssh-agent-forward': action(
    'SSH Agent 转发', 'extended', sshAgentForwardInput.shape,
    { command: 'ssh-add -L', confirmed: true, timeoutSeconds: 60 },
    '命令使用当前项目账号、独立 home 和项目网络。每次提交均需明确命令及 confirmed=true，不能保存命令或沿用旧确认。请确认命令及其依赖可信；结束或取消后撤销本次转发并确认全部后代清理，私钥不会复制到客户机。',
    true, false,
  ),
  'gpg-agent-forward': action(
    'GPG Agent 转发', 'extended', gpgAgentForwardInput.shape,
    { command: 'gpg --no-autostart --version', confirmed: true, timeoutSeconds: 60 },
    '命令以当前项目账号访问宿主受限制的 extra socket，本次 GNUPGHOME 需要导入公钥。每次明确提交命令及 confirmed=true，不能保存或沿用旧确认。宿主连接当前支持 Windows x64 原生 GnuPG；签名与解密需确认命令及其依赖可信，结束后确认任务域、转发资源和账号票据清理。',
    true, false,
  ),
  'process-interop': action(
    'Windows/Linux 进程互操作', 'next', processInteropInput.shape,
    { mode: 'status' },
    'allow 登记固定 Windows EXE 与可选固定参数；install 在运行中的 Linux 实例安装 sakura-win。客户机只能按 programId 调用，不能传任意参数。remove 撤销单个程序，disable 撤销实例令牌。',
    false, true,
  ),
  'acme-renewal': action(
    'ACME 证书续期', 'next', acmeInput.shape,
    { mode: 'status' },
    '仅处理客户机中已有的 Certbot 续期配置。status 检查客户端和配置；save 保存 enabled 与 intervalHours（默认每 12 小时）；dry-run 使用测试 CA 验证；renew 执行实际续期。Certbot 退出码为零也可能表示尚未到续期时间。',
    false, true,
  ),
  'team-templates': action(
    '团队模板', 'next', teamTemplateInput.shape,
    { mode: 'list' },
    'capture 先 check 预览当前实例和项目，再用返回的 fingerprint 保存；create 先 check 查看模板，再以 templateId、fingerprint 和 targetName 创建独立实例。delete 也要求模板指纹。模板排除环境变量、私密配置、服务与命令及端口转发。',
    false, true,
  ),
  'wireguard-overlay': action(
    'WireGuard 覆盖网络', 'next', wireGuardInput.shape,
    { mode: 'status' },
    '保存经校验的覆盖网络地址、UDP 端口和对端配置；私钥仅放在当前实例的私密配置中。可生成密钥、启动或停止接口，客户机重新启动后自动恢复。默认路由不能由覆盖网络接管。',
    false, true,
  ),
  'object-backup': action(
    'S3/MinIO 备份目标', 'next', objectBackupInput.shape,
    { mode: 'status' },
    '保存对象存储目标并用私密配置引用访问密钥；可启用定期自动上传，或手动列出、上传、下载校验、恢复和删除远端备份。发布清单前重读远端数据并核对 SHA-256。',
    false, true,
  ),
  'project-quota': action(
    '项目磁盘配额', 'extended', projectQuotaShape,
    { mode: 'status', limitMiB: 512 },
    '为当前项目目录创建固定容量 ext4 卷，迁移现有文件并在客户机重启后自动挂载。apply 设置上限，grow 扩容，clear 将内容迁回普通目录；原始目录备份与镜像归档保留在客户机 /var/lib/sakura/project-quotas。要求目录位于 /workspace 且不与其他项目重叠。',
    true, true,
  ),
  'guest-quota': action(
    '客户机用户与目录配额', 'extended', guestQuotaShape,
    { mode: 'status', uid: 1000, hardMiB: 256 },
    '在当前项目的受限 ext4 目录卷中查看 Linux 用户配额，并按 UID 设置或清除硬上限。先启用项目磁盘配额；Alpine 安装 quota-tools，Debian/Ubuntu 安装 quota。Alpine 自动配置重启时的 quotaon。',
    true, true,
  ),
  'storage-pools': action(
    '存储池管理',
    'next',
    storagePoolInput.shape,
    { mode: 'list', name: '', path: '', poolId: 'default' },
    '注册本机目录为存储池，创建实例时选择池；停机后可校验并迁移实例目录。删除池前需迁出实例并清理旧副本。',
    false,
    true,
  ),
  'storage-tiering': action(
    'SSD/HDD 分层', 'next', tieringInput.shape,
    { mode: 'status' },
    '指定两个已注册池的热/冷角色，按实例最近使用时间预览或迁移；启用后按小时定期检查停机实例。',
    false, true,
  ),
  'disaster-recovery-drill': action(
    '灾备演练', 'next', disasterRecoveryInput.shape,
    { mode: 'status' },
    '选择已有备份，临时恢复并启动客户机，可检查指定路径和 SHA-256；结束后删除临时实例并记录耗时。',
    false, true,
  ),
  'authenticated-ide-preview': action(
    '认证浏览器 IDE',
    'next',
    browserIdeInput.shape,
    { mode: 'status', guestPort: 8080, hostPort: 8080, ttlMinutes: 60 },
    'Debian/Ubuntu 客户机可安装并启动 code-server。入口只转发到本机回环地址，随机密码通过单独接口取得，到期会停止会话。',
    false,
    true,
  ),
  'notebook-environment': action(
    'Jupyter/Marimo 环境',
    'next',
    notebookInput.shape,
    { mode: 'status', provider: 'jupyter', guestPort: 8888, hostPort: 8888 },
    '当前项目可安装并启动 JupyterLab 或 Marimo。start 自动安装缺少的工具，创建仅监听本机回环地址的端口映射；stop 关闭会话并移除由该功能创建的映射。访问链接通过单独的本机控制接口获取。',
    false,
    true,
  ),
  'cross-host-snapshots': action(
    '跨主机快照复制',
    'next',
    snapshotReplicationInput.shape,
    { peerId: '', snapshotId: '', targetName: 'snapshot-replica' },
    '停止实例后，把所选历史快照的磁盘和身份校验并传至已授权主机，作为独立实例导入。来源不变；持久回执可重试。快照 ID 可在快照页查看。',
    false,
    true,
  ),
  'maintenance-drain': action(
    '主机维护排空',
    'next',
    maintenanceDrainInput.shape,
    { peerId: '', confirmSourceRemoval: false, targetNames: {} },
    '在任意实例的能力中心检查本机全部实例。先停止所有实例并复制到同一已授权目标；逐台验证目标后再明确确认移除源实例。目标名称冲突或源实例变化时，可用 targetNames 按实例 ID 指定新目标名。',
    false,
    true,
  ),
  'cold-migration': action(
    '跨主机冷迁移',
    'next',
    coldMigrationInput.shape,
    { peerId: '', targetName: 'migrated-vm', confirmSourceRemoval: false,
      startTarget: false },
    '停止实例后，通过已配对且明确授权导入的主机传送校验后的完整实例包；队列保留重试标识。默认保留源实例。确认移除源实例时可要求目标自动接收启动请求，目标须另行授权启动。',
    false,
    true,
  ),
  'ebpf-profiler': action(
    'eBPF 内核性能分析',
    'next',
    ebpfProfileOptions.shape,
    { durationSeconds: 5, frequencyHz: 49 },
    '在运行中的客户机用 bpftrace 的 profile 探针采样内核调用栈，统计热点函数并下载完整报告。需要客户机安装 bpftrace，且内核与权限允许 eBPF。',
  ),
  flamegraph: action(
    '客户机性能火焰图',
    'next',
    flamegraphOptions.shape,
    { durationSeconds: 5, frequencyHz: 49 },
    '在运行中的客户机用 perf 对所有 CPU 采样调用栈，聚合为可下载的 SVG 火焰图。需要客户机安装 perf 并允许性能采样；最长 10 秒，最多分析 2000 次采样。',
  ),
  'network-emulation': action(
    '客户机延迟与丢包模拟',
    'next',
    networkEmulationShape,
    { mode: 'inspect', interface: 'eth0', delayMs: 50, jitterMs: 0, lossPercent: 0 },
    '检查客户机 tc 队列规则，预览指定网卡上的延迟、抖动和丢包参数；apply 实际设置 netem，clear 仅清除当前根 netem 规则。规则由 Linux 内核管理，客户机重启后需重新应用。',
    true,
    true,
  ),
  'network-quota': action(
    '客户机网络配额',
    'extended',
    networkQuotaShape,
    { mode: 'status', interface: 'eth0', egressKbps: 1024, burstKiB: 32, latencyMs: 200 },
    '使用 tc TBF 限制出站字节速率；可选地用 iptables/ip6tables 限制并发 TCP 连接与每秒新建 TCP 连接数（0 表示不限制）。只管理 Sakura 的规则，不覆盖其他根队列。客户机重启后需重新应用；不统计复用连接中的 HTTP 请求。',
    true,
    true,
  ),
  'egress-policy': action(
    '客户机出站目标白名单',
    'extended',
    egressPolicyShape,
    { mode: 'status', interface: 'eth0', allowedDestinations: ['10.0.2.2/32', '10.0.2.3/32'] },
    '在客户机指定网卡上限制新建 IPv4 出站连接，仅允许列出的地址或 CIDR；新建 IPv6 出站连接全部拒绝。现有连接和 DHCP 保持可用。需要 iptables/ip6tables；重启后需重新应用。',
    true,
    true,
  ),
  'nat-hairpin': action(
    'NAT 回流验证',
    'next',
    natHairpinShape,
    { mode: 'status' },
    '选择实例现有 TCP 转发的宿主端口，让客户机连接 QEMU 宿主网关 10.0.2.2 的对应端口，验证客户机→宿主→客户机回流。当前仅适用于本机 QEMU 用户网络；无需额外建立转发规则。',
    true,
    false,
  ),
  'power-aware-schedule': action(
    '宿主电源感知调度',
    'extended',
    { mode: z.enum(['inspect', 'save']).default('inspect'), policy: powerPolicySchema.optional() },
    {
      mode: 'inspect',
      policy: { enabled: false, allowBatteryStarts: false, minimumBatteryPercent: 30, stopBelowPercent: 0 },
    },
    '按实例保存电源策略。启用自动化调度后，依据交流电、电池电量限制计划开机；stopBelowPercent 大于零时在低电量下调用停止流程（请求关机，15 秒后仍未退出则结束虚拟机）。状态未知不关机，暂停自动开机；维护窗口内暂停操作，手动操作不受影响。',
    false,
    true,
  ),
  'host-disk-health': action(
    '主机数据磁盘健康报告',
    'next',
    diskHealthThresholds.shape,
    { minimumFreeGiB: 10, minimumFreePercent: 5, maximumTemperatureC: 70, maximumWearPercent: 90 },
    '读取数据目录所在卷及磁盘的 Windows 健康状态、容量、温度、寿命消耗和读写错误。设备或权限不提供计数器时明确显示未知；只读检查，可导出报告。',
    false,
  ),
  'network-diagnostics': action(
    'DNS、TCP、HTTPS 与路由诊断',
    'suite',
    {
      target: z
        .string()
        .trim()
        .min(1)
        .max(253)
        .regex(/^[A-Za-z0-9:][A-Za-z0-9.:-]*$/)
        .default('example.com'),
      port: z.number().int().min(1).max(65535).default(443),
      probes: z
        .array(z.enum(['dns', 'tcp', 'https', 'route']))
        .min(1)
        .max(4)
        .refine((values) => new Set(values).size === values.length, '检查项不能重复')
        .default(['dns', 'tcp', 'https', 'route']),
      timeout: z.number().int().min(1).max(30).default(10),
    },
    { target: 'example.com', port: 443, probes: ['dns', 'tcp', 'https', 'route'], timeout: 10 },
    '在客户机逐项执行 DNS 解析、TCP 连接、验证证书的 HTTPS HEAD 和实际路由查询。每项独立限时，任一失败则整体失败；返回地址、状态码、耗时及原因。不跟随重定向，不读取响应正文。',
  ),
  'availability-report': action(
    '实例可用性报告',
    'extended',
    { hours: z.number().min(1).max(720).default(24) },
    { hours: 24 },
    '基于自动化调度的持续采样，统计运行、停止、探测失败与未知时段。超过 90 秒的采集空白不算正常运行；显示观测覆盖率，可导出报告。需启用自动化调度来积累记录。',
    false,
  ),
  'global-dedup': action(
    '全局备份去重统计与清理',
    'next',
    {
      mode: z.enum(['inspect', 'collect']).default('inspect'),
    },
    { mode: 'inspect' },
    '统计本机全部实例的备份内容块、逻辑大小和共享节省量。collect 在校验全部清单引用后清理无引用块；被任何备份引用的内容均保留。',
    false,
    true,
  ),
  'audit-log': action(
    '审计日志链校验与导出',
    'extended',
    { limit: z.number().int().min(1).max(2000).default(200), allMachines: z.boolean().default(false) },
    { limit: 200, allMachines: false },
    '记录控制面写操作和后台任务的开始、结果，按 HMAC 链和独立封印检查篡改或截断。仅包含操作元数据；保护依赖本机审计密钥。',
    false,
  ),
  'otel-tracing': action(
    'OpenTelemetry 请求与任务链路',
    'next',
    { limit: z.number().int().min(10).max(2000).default(1000), allMachines: z.boolean().default(false) },
    { limit: 1000, allMachines: false },
    '从真实控制面写请求与后台任务事件生成 OTLP JSON，保留 trace/span 父子关系、时长和结果码；可下载导入采集器，不发送到外部服务。',
    false,
  ),
  'dependency-report': action(
    '依赖关系与更新报告',
    'suite',
    {
      manager: z.enum(['auto', 'npm', 'python']).default('auto'),
      updates: z.boolean().default(false),
      timeout,
    },
    { manager: 'auto', updates: false, timeout: 60 },
    '读取 npm 锁文件的直接与传递依赖图，或当前 Python 环境的安装元数据。updates 显式查询包源并列出可升级版本；不修改依赖。',
  ),
  'dependency-bot': action(
    '依赖升级机器人', 'next',
    {
      mode: z.enum(['status', 'scan', 'apply', 'recover', 'restore']).default('status'),
      allowMajor: z.boolean().default(false),
      planId: z.string().regex(/^[a-f0-9]{64}$/).optional(),
      revisionId: z.string().regex(/^[a-f0-9]{32}$/).optional(),
      timeout: z.number().int().min(10).max(300).default(60),
    },
    { mode: 'scan', allowMajor: false, timeout: 60 },
    '在当前单项目 npm package-lock 中扫描稳定版本更新；默认只列出同主版本候选。先运行 scan 审阅 planId，再用 apply 和相同的 allowMajor 应用。升级只生成清单和锁文件，不运行安装脚本；可用 revisionId 回退，意外中断后先 recover。',
    true, true,
  ),
  'runtime-matrix': action(
    '运行时版本管理',
    'suite',
    {
      mode: z.enum(['list', 'versions', 'install']).default('list'),
      runtime: z.enum(['go', 'java', 'dotnet', 'php']).default('go'),
      package: z
        .string()
        .regex(/^[a-z0-9][a-z0-9+._-]{0,100}$/)
        .optional(),
      version: z
        .string()
        .regex(/^[A-Za-z0-9][A-Za-z0-9.+:~_-]{0,100}$/)
        .optional(),
      timeout: z.number().int().min(30).max(1800).default(600),
    },
    { mode: 'list', runtime: 'go', timeout: 600 },
    '探测 Go、Java、.NET 和 PHP；versions 查询 apk/apt 实际包版本，install 需要明确 package 和 version，先模拟依赖变化再安装指定版本。',
    true,
    true,
  ),
  'reproducible-env': action(
    '环境锁定、校验与安装',
    'suite',
    {
      mode: z.enum(['capture', 'verify', 'install']).default('verify'),
      installSystem: z.boolean().default(false),
      timeout: z.number().int().min(30).max(1800).default(600),
    },
    { mode: 'verify', installSystem: false, timeout: 600 },
    '锁定 OS、架构、系统包精确版本、工具版本和项目依赖文件哈希；安装前校验锁文件，依赖使用 frozen/locked 模式。installSystem 显式安装精确系统包；不同发行版拒绝重建。',
    true,
    true,
  ),
  'resource-presets': action(
    '资源预设与宿主机推荐',
    'suite',
    {
      mode: z.enum(['list', 'save', 'delete', 'apply']).default('list'),
      name: label.optional(),
      workload: z.enum(['light', 'development', 'build', 'desktop']).default('development'),
      growDisk: z.boolean().default(false),
      preset: z
        .object({
          name: label,
          memoryMiB: z.number().int().min(256).max(8192),
          cpus: z.number().int().min(1).max(8),
          diskGiB: z.number().int().min(2).max(128),
        })
        .strict()
        .optional(),
    },
    { mode: 'list', workload: 'development' },
    '列出、保存、应用资源预设，按宿主 CPU、内存和发行版最低要求推荐资源。停止后应用；growDisk 显式扩容且不会缩小磁盘。',
    false,
    true,
  ),
  'cpu-topology': action(
    'CPU 拓扑与 NUMA',
    'extended',
    {
      mode: z.enum(['view', 'save', 'reset']).default('view'),
      topology: cpuTopologySchema.optional(),
    },
    { mode: 'view' },
    '停止后保存 sockets/cores/threads 与可选 NUMA 节点；启动参数实际应用并随实例包导出。NUMA 必须完整分配 CPU 与内存。',
    false,
    true,
  ),
  'device-profiles': action(
    '虚拟设备档案',
    'extended',
    {
      mode: z.enum(['list', 'save', 'apply', 'delete']).default('list'),
      name: label.optional(),
      profile: deviceProfileSchema.optional(),
    },
    { mode: 'list' },
    '保存和应用网卡、随机数、内存气球、磁盘缓存、TRIM 与 Virtio GPU/VirGL 设备组合；停止后应用，下次启动生效。',
    false,
    true,
  ),
  'resource-reservation': action(
    '资源预算与启动优先级',
    'extended',
    {
      mode: z.enum(['view', 'save']).default('view'),
      policy: reservationSchema.optional(),
    },
    { mode: 'view' },
    '限制运行实例的总 vCPU 和物理内存预算，并为宿主机预留内存。启动与热插拔均执行预算检查；计划启动按 priorities 从高到低。',
    false,
    true,
  ),
  ipv6: action(
    '客户机 IPv6',
    'extended',
    {
      mode: z.enum(['view', 'save']).default('view'),
      enabled: z.boolean().default(true),
    },
    { mode: 'view' },
    '停止后启用或关闭 QEMU 用户网络 IPv6；运行时读取客户机 IPv6 地址与路由。公网连通性取决于宿主网络。',
    false,
    true,
  ),
  'vcpu-hotplug': action(
    '在线添加 vCPU',
    'next',
    {
      mode: z.enum(['view', 'configure', 'add']).default('view'),
      maximum: z.number().int().min(1).max(8).default(8),
      target: z.number().int().min(1).max(8).optional(),
    },
    { mode: 'view' },
    'configure 在停止时预留插槽；TCG 模式下先用 view 检查客户机预留数量，再以 add 添加到 target 个 vCPU 并确认 Linux 上线。Debian 12 已通过真实虚拟机验证；不支持的内核和 WHPX 会在修改前拒绝。',
    false,
    true,
  ),
  'memory-hotplug': action(
    '在线添加内存',
    'next',
    {
      mode: z.enum(['view', 'configure', 'add']).default('view'),
      maximum: z.number().int().min(256).max(8192).default(8192),
      slots: z.number().int().min(1).max(8).default(4),
      target: z.number().int().min(256).max(8192).optional(),
    },
    { mode: 'view' },
    'configure 在停止时预留最大内存与插槽；TCG 模式下 add 添加 pc-dimm 并核验实际容量。需要客户机内核自动上线支持，按 128 MiB 对齐，仅支持增加；WHPX 拒绝在线修改。',
    false,
    true,
  ),
  'git-worktrees': action(
    'Git 工作树管理',
    'suite',
    {
      mode: z.enum(['list', 'create', 'open', 'remove']).default('list'),
      path: relativePath.optional(),
      directory: z.string().min(1).max(4096).optional(),
      ref: z
        .string()
        .regex(/^[A-Za-z0-9][A-Za-z0-9_./~^{}@-]{0,127}$/)
        .default('HEAD'),
      branch: z
        .string()
        .regex(/^[A-Za-z0-9][A-Za-z0-9_./-]{0,127}$/)
        .optional(),
      projectName: label.optional(),
    },
    { mode: 'list' },
    '列出真实 Git worktree；create 用项目内 path 创建，可指定新 branch；open 用列表中的 directory 打开为独立项目；remove 拒绝脏工作树和仍被项目引用的目录。',
    true,
    true,
  ),
  'crash-loop-guard': action(
    '启动失败熔断',
    'extended',
    { mode: z.enum(['status', 'reset']).default('status') },
    { mode: 'status' },
    '5 分钟内连续 5 次启动失败后拒绝再次启动；状态跨服务重启保存。客户机启动就绪后清零，停止实例后可手动重置。',
    false,
    true,
  ),
  'maintenance-windows': action(
    '自动任务维护窗口',
    'extended',
    {
      mode: z.enum(['view', 'save']).default('view'),
      enabled: z.boolean().default(false),
      windows: z.array(timeWindowSchema).max(32).default([]),
    },
    { mode: 'view' },
    '按时区与星期暂停新启动的计划启停、自动同步和定期备份；运行中的任务与手动操作继续。跨午夜窗口归属开始日。',
    false,
    true,
  ),
  'workspace-search': action(
    '跨实例与项目全文搜索',
    'suite',
    {
      query: z.string().min(1).max(256),
      caseSensitive: z.boolean().default(false),
      targets: z.array(target).max(32).default([]),
      limit: z.number().int().min(1).max(500).default(100),
    },
    { query: 'TODO', targets: [], caseSensitive: false, limit: 100 },
    '实时搜索所选实例与项目；targets 为空时遍历当前运行实例的全部项目。结果附实例、项目、文件和行号，失败目标单独列出。',
    false,
  ),
  'schema-panels': action(
    'Schema 表单目录',
    'next',
    {},
    {},
    '导出所有可执行功能的参数 Schema；各功能面板可展开参数表单，填写枚举、数值、开关和结构化参数。',
    false,
  ),
  'compliance-evidence': action(
    '操作证据导出',
    'next',
    {
      hours: z.number().int().min(1).max(8760).default(24),
    },
    { hours: 24 },
    '导出当前项目任务结果摘要、结果哈希和能力 Schema 指纹；不包含日志正文或凭据。',
    false,
  ),
  'proxy-pac': action(
    'PAC 代理规则生成',
    'next',
    {
      rules: z
        .array(
          z
            .object({
              domain: z.string().regex(/^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/),
              subdomains: z.boolean().default(true),
              proxy: z.string().regex(/^(DIRECT|(?:PROXY|HTTPS|SOCKS5) [A-Za-z0-9.-]+:[0-9]{1,5})$/),
            })
            .strict(),
        )
        .max(200),
      fallback: z.literal('DIRECT').default('DIRECT'),
    },
    {
      rules: [{ domain: 'example.com', subdomains: true, proxy: 'PROXY 127.0.0.1:8080' }],
      fallback: 'DIRECT',
    },
    '生成浏览器可用的 PAC 文件；严格匹配域名边界，按规则顺序选择代理。下载后可导入系统或浏览器。',
    false,
  ),
  'build-cache': action(
    '可校验构建缓存',
    'next',
    {
      mode: z.enum(['save', 'restore', 'inspect']),
      path: relativePath.default('dist'),
      inputs: z.array(relativePath).min(1).max(100),
      target: relativePath.optional(),
      namespace: label.default('default'),
    },
    { mode: 'save', path: 'dist', inputs: ['package-lock.json'], namespace: 'default' },
    '由输入文件哈希和命名空间生成缓存键，保存构建目录；恢复时校验每个文件，只写入新的目标目录。',
    true,
    true,
  ),
  'branch-preview': action(
    '分支预览工作区',
    'next',
    {
      mode: z.enum(['create', 'list', 'remove']).default('list'),
      ref: z
        .string()
        .regex(/^[A-Za-z0-9][A-Za-z0-9_./~^{}@-]{0,127}$/)
        .default('HEAD'),
      previewId: z.uuid().optional(),
    },
    { mode: 'list' },
    '创建独立 Git worktree 并记录提交；列出预览目录，清理时拒绝删除有未提交改动的工作树。',
    true,
    true,
  ),
  'onboarding-checklist': action(
    '项目入门清单',
    'next',
    {
      mode: z.enum(['list', 'add', 'complete', 'reopen', 'remove']).default('list'),
      member: label.default('本地用户'),
      title: label.optional(),
      stepId: z.uuid().optional(),
    },
    { mode: 'list', member: '本地用户' },
    '保存项目入门步骤及每位成员的完成时间；成员名称是本地记录标签，不代表身份认证。',
    true,
    true,
  ),
  'review-threads': action(
    '行级评审线程',
    'next',
    {
      mode: z.enum(['list', 'comment', 'reply', 'resolve', 'reopen']).default('list'),
      threadId: z.uuid().optional(),
      path: relativePath.optional(),
      line: z.number().int().positive().max(1000000).optional(),
      body: z.string().trim().min(1).max(12000).optional(),
      author: label.default('本地用户'),
    },
    { mode: 'list' },
    '与本地代码评审共用项目线程，支持行级评论、回复、解决和重新打开。',
    true,
    true,
  ),
  'patch-bundle': action(
    '补丁签名包',
    'extended',
    {
      mode: z.enum(['keygen', 'create', 'verify']),
      target: relativePath,
      from: z
        .string()
        .regex(/^[A-Za-z0-9][A-Za-z0-9_./~^{}@-]{0,127}$/)
        .optional(),
      to: z
        .string()
        .regex(/^[A-Za-z0-9][A-Za-z0-9_./~^{}@-]{0,127}$/)
        .default('HEAD'),
      privateKey: relativePath.optional(),
      publicKey: relativePath.optional(),
    },
    {
      mode: 'create',
      from: 'HEAD~1',
      to: 'HEAD',
      target: 'change.sakura-patch.json',
      privateKey: '.sakura/keys/patch.pem',
    },
    '使用 Ed25519 签名完整 Git 补丁；verify 必须指定独立受信任公钥，不能信任包内自带的密钥。',
    true,
    true,
  ),
  'format-lint': action(
    '格式化、检查与自动修复',
    'suite',
    {
      mode: z.enum(['lint', 'format', 'fix']),
      tool: z.enum(['auto', 'npm', 'ruff', 'cargo', 'go']).default('auto'),
      timeout,
    },
    { mode: 'lint', tool: 'auto', timeout: 60 },
    '统一执行项目脚本或语言工具；缺工具和检查失败都返回失败。',
    true,
    true,
  ),
  'environment-recreate': action(
    '按锁文件重建项目环境',
    'extended',
    {
      target: relativePath,
      timeout: z.number().int().min(1).max(1800).default(600),
    },
    { target: 'rebuilt-environment', timeout: 600 },
    '从当前 Git 提交导出到新目录，识别锁文件并实际安装依赖；保留原项目，失败保留新目录便于检查。',
    true,
    true,
  ),
  'editor-profiles': action(
    '编辑器连接档案',
    'extended',
    {
      editor: z.enum(['jetbrains', 'neovim', 'vscode']).default('neovim'),
    },
    { editor: 'neovim' },
    '导出所选项目的编辑器 SSH 档案；含私有项目的实例需先启用 IDE 插件并配置项目连接，使用专属身份与固定主机公钥。',
    false,
  ),
  'metrics-export': action(
    '指标导出',
    'extended',
    {
      format: z.enum(['prometheus', 'otlp-json']).default('prometheus'),
    },
    { format: 'prometheus' },
    '从真实客户机采样生成 Prometheus 文本或 OTLP JSON，可保存为文件。',
  ),
  'event-timeline': action(
    '事件关联时间线',
    'extended',
    {
      limit: z.number().int().min(1).max(500).default(100),
    },
    { limit: 100 },
    '关联当前实例的任务起止、失败和资源告警，按时间排序。',
    false,
  ),
  'activity-digest': action(
    '活动摘要',
    'next',
    {
      hours: z.number().int().min(1).max(8760).default(24),
    },
    { hours: 24 },
    '从任务和告警历史生成时段摘要、失败列表和耗时统计。',
    false,
  ),
  'slo-dashboard': action(
    '任务 SLO 仪表盘',
    'next',
    {
      targetPercent: z.number().gt(0).lte(100).default(99.9),
      hours: z.number().int().min(1).max(8760).default(24),
    },
    { targetPercent: 99.9, hours: 24 },
    '按已完成任务计算成功率、目标达成情况和失败预算；无样本时不推断可用性。',
    false,
  ),
  'error-budget': action(
    '任务错误预算',
    'next',
    {
      targetPercent: z.number().gt(0).lte(100).default(99.9),
      hours: z.number().int().min(1).max(8760).default(24),
    },
    { targetPercent: 99.9, hours: 24 },
    '按任务 SLO 计算允许失败数、已消耗预算及剩余预算。',
    false,
  ),
  'capacity-forecast': action(
    '宿主容量预测',
    'next',
    {
      memoryMiB: z.number().int().min(256).max(8192).default(1024),
      cpus: z.number().int().min(1).max(8).default(1),
      reservePercent: z.number().min(0).max(90).default(20),
    },
    { memoryMiB: 1024, cpus: 1, reservePercent: 20 },
    '依据宿主可用内存、CPU 及已运行实例资源，估算指定规格还能启动的实例数；不是未来负载承诺。',
    false,
  ),
  'anomaly-detection': action(
    '资源异常基线检测',
    'extended',
    {
      window: z.number().int().min(5).max(500).default(30),
      sigma: z.number().min(1).max(10).default(3),
    },
    { window: 30, sigma: 3 },
    '使用已有采样历史建立 CPU、内存及磁盘基线，返回最新点的偏差与异常原因。',
    false,
  ),
  'log-index': action(
    '任务日志索引',
    'next',
    {
      mode: z.enum(['build', 'search']).default('build'),
      query: z.string().min(1).max(256).optional(),
      limit: z.number().int().min(1).max(200).default(50),
    },
    { mode: 'build' },
    '索引当前实例与项目的持久任务日志，按文本检索并定位任务及日志行。',
    false,
    true,
  ),
  'test-sharding': action(
    '测试分片',
    'next',
    {
      mode: z.enum(['plan', 'run']).default('plan'),
      files: z.array(relativePath).min(1).max(20000),
      shards: z.number().int().min(1).max(16).default(2),
      argv: argv.optional(),
      timeout,
    },
    { mode: 'plan', files: ['tests/example.test.js'], shards: 2 },
    '按文件名稳定分片；run 要求 argv，{files} 展开为该片文件参数。各片有独立退出码、耗时和日志。',
    true,
    true,
  ),
  'directory-history': action(
    '目录版本与恢复',
    'suite',
    {
      mode: z.enum(['snapshot', 'list', 'diff', 'restore']),
      path: relativePath.default('src'),
      revision: z
        .string()
        .regex(/^[a-f0-9]{32}$/)
        .optional(),
      target: relativePath.optional(),
      label: label.default('目录版本'),
    },
    { mode: 'snapshot', path: 'src', label: '修改前' },
    '保存目录内容与哈希；diff 与当前目录比较；restore 恢复到新的目标目录，保留当前内容。',
    true,
    true,
  ),
  'disk-analyzer': action(
    '磁盘类型与目录分析',
    'suite',
    {
      path: relativePath.default('.'),
      depth: z.number().int().min(1).max(8).default(3),
    },
    { path: '.', depth: 3 },
    '返回目录树、文件类型占用、最大文件；不跟随符号链接。',
  ),
  'review-comments': action(
    '本地代码评审',
    'extended',
    {
      mode: z.enum(['list', 'comment', 'reply', 'resolve', 'reopen']).default('list'),
      threadId: z.uuid().optional(),
      path: relativePath.optional(),
      line: z.number().int().positive().max(1000000).optional(),
      body: z.string().trim().min(1).max(12000).optional(),
      author: label.default('本地用户'),
    },
    { mode: 'list' },
    '在当前项目保存文件行级线程、回复和解决状态；记录提交及文件哈希。',
    true,
    true,
  ),
  'command-forms': action(
    '命令参数表单',
    'extended',
    {
      mode: z.enum(['preview', 'run']).default('preview'),
      argv,
      fields: z
        .array(
          z
            .object({
              name: z.string().regex(/^[A-Z_][A-Z0-9_]{0,63}$/),
              label,
              type: z.enum(['string', 'integer', 'boolean', 'choice']).default('string'),
              required: z.boolean().default(true),
              choices: z.array(z.string()).max(100).optional(),
            })
            .strict(),
        )
        .max(40),
      values: z
        .record(z.string(), z.union([z.string().max(4096), z.number().int(), z.boolean()]))
        .default({}),
      timeout,
    },
    {
      mode: 'preview',
      argv: ['python3', '-m', 'pytest', '${TARGET}'],
      fields: [{ name: 'TARGET', label: '测试目录', type: 'string', required: true }],
      values: { TARGET: 'tests' },
    },
    '按声明生成字段并校验输入；占位符作为单个 argv 参数替换，命令不会经过 Shell。',
    true,
    true,
  ),
  'vm-dependency-start': action(
    '按依赖启动实例',
    'extended',
    {
      dependencies: z.record(uuid, z.array(uuid).max(32)),
      timeoutSeconds: z.number().int().min(1).max(900).default(300),
    },
    { dependencies: {} },
    '验证完整依赖图，按顺序等待每台实例就绪；失败即停止后续启动。',
    false,
    true,
  ),
  'environment-parity': action(
    '环境一致性报告',
    'extended',
    {
      targets: z.array(target).min(2).max(16),
    },
    { targets: [] },
    '实际读取每个目标的系统、工具版本及项目锁文件哈希，逐项比较，不收集环境变量值。',
    false,
  ),
  'test-matrix': action(
    '跨实例测试矩阵',
    'extended',
    {
      targets: z.array(target).min(1).max(16),
      argv,
      timeout,
    },
    { targets: [], argv: ['npm', 'test'], timeout: 60 },
    '在所选实例与项目中实际执行同一测试；保存每个目标的退出码、日志和耗时，任一失败即失败。',
    false,
    true,
  ),
  'cross-vm-copy': action(
    '跨实例文件复制',
    'extended',
    {
      source: relativePath,
      target: relativePath,
      targetVmId: uuid,
      targetProjectId: projectId,
    },
    { source: 'README.md', target: 'README.copy.md', targetVmId: '' },
    '通过 SFTP 流式复制普通文件，拒绝覆盖现有目标，并核对源文件变更与 SHA-256。',
    true,
    true,
  ),
  'network-topology': action(
    '客户机网络拓扑',
    'next',
    {},
    {},
    '读取真实接口、地址、路由和监听端口，连同实例端口转发生成拓扑。',
  ),
  'packet-capture': action(
    '脱敏数据包捕获',
    'extended',
    {
      interface: z.string().regex(/^(?:any|[a-zA-Z][a-zA-Z0-9_.-]{0,14})$/).default('eth0'),
      durationSeconds: z.number().int().min(1).max(20).default(5),
      maxPackets: z.number().int().min(1).max(200).default(100),
      protocol: z.enum(['any', 'tcp', 'udp', 'icmp']).default('any'),
      port: z.number().int().min(1).max(65535).optional(),
    },
    { interface: 'eth0', durationSeconds: 5, maxPackets: 100, protocol: 'any' },
    '在客户机使用 tcpdump 捕获限量数据包；报告仅含协议、时间桶和一次性匿名流标识，不保存原始载荷或 IP/MAC 地址。需要 tcpdump 与抓包权限。',
  ),
  'reverse-tunnel': action(
    '临时反向隧道',
    'extended',
    {
      mode: z.enum(['open', 'status', 'close']).default('status'),
      guestPort: z.number().int().min(1).max(65535).optional(),
      durationSeconds: z.number().int().min(10).max(600).default(300),
    },
    { mode: 'status' },
    '将客户机 127.0.0.1 上的 TCP 服务限时映射到宿主机 127.0.0.1 的随机端口；最多四个并发连接。关闭或到期即撤销。',
    false,
  ),
  'code-search-index': action(
    '代码搜索索引',
    'next',
    {
      mode: z.enum(['build', 'search']).default('build'),
      query: z.string().min(1).max(256).optional(),
      caseSensitive: z.boolean().default(false),
      limit: z.number().int().min(1).max(500).default(100),
    },
    { mode: 'build' },
    '建立项目文本索引；搜索返回文件、行号、内容及索引是否过期。',
    true,
    true,
  ),
  'language-server-catalog': action(
    '语言服务器目录',
    'next',
    {},
    {},
    '实际探测 TypeScript、Python、Rust、Go、Clang 等语言服务器位置与版本；没有服务器时报告缺失。',
  ),
  'pii-classification': action(
    '敏感数据分类',
    'next',
    {
      paths: z.array(relativePath).min(1).max(100),
    },
    { paths: ['README.md'] },
    '按规则扫描邮件、电话、IP、身份号码及常见密钥，仅返回类型、文件和行号，不返回匹配值。',
  ),
} as const;
export type CapabilityId = keyof typeof capabilityDefinitions;
/**
 * 入口 / Entry: hasCapability.
 * 功能：从当前输入或状态计算 `Object.hasOwn(capabilityDefinitions, id)`，供调用方后续验证或使用。
 * Purpose: Computes `Object.hasOwn(capabilityDefinitions, id)` from current inputs/state for the caller to validate or consume.
 * 输入 / Inputs: id: string
 * 输出 / Returns: id is CapabilityId；结果来自 / values from `Object.hasOwn(capabilityDefinitions, id)`.
 * 副作用 / Effects: 此函数体没有直接状态赋值；所委派调用的 I/O 见其提供者契约 / no direct state assignment in this body; delegated I/O follows the provider contract.
 */
export const hasCapability = (id: string): id is CapabilityId => Object.hasOwn(capabilityDefinitions, id);
/**
 * 入口 / Entry: capabilityViews.
 * 功能：从当前输入或状态计算 `Object.entries(capabilityDefinitions) .filter(([, value]) => value.scope === scope) .map(([id, value]) => ({ id, name: value.…`，供调用方后续验证或使用。
 * Purpose: Computes `Object.entries(capabilityDefinitions) .filter(([, value]) => value.scope === scope) .map(([id, value]) => ({ id, name: value.…` from current inputs/state for the caller to validate or consume.
 * 输入 / Inputs: scope: CapabilityActionView['scope']
 * 输出 / Returns: CapabilityActionView[]；结果来自 / values from `Object.entries(capabilityDefinitions) .filter(([, value]) => value.scope === scope) .map(([id, value]) => ({ id, name: value.…`.
 * 副作用 / Effects: 此函数体没有直接状态赋值；所委派调用的 I/O 见其提供者契约 / no direct state assignment in this body; delegated I/O follows the provider contract.
 */
export function capabilityViews(scope: CapabilityActionView['scope']): CapabilityActionView[] {
  return Object.entries(capabilityDefinitions)
    .filter(([, value]) => value.scope === scope)
    .map(([id, value]) => ({
      id,
      name: value.name,
      scope: value.scope,
      example: value.example,
      note: value.note,
      requiresGuest: value.requiresGuest,
      writes: value.writes,
      schema: z.toJSONSchema(value.schema) as Record<string, unknown>,
    }));
}
/**
 * 入口 / Entry: capabilityParameters.
 * 功能：把本层请求转交 `capabilityDefinitions[...].schema.parse`，沿用该实现的结果与失败路径。
 * Purpose: Delegates this request to `capabilityDefinitions[...].schema.parse` and propagates the provider result or rejection.
 * 输入 / Inputs: id: CapabilityId; input: unknown
 * 输出 / Returns: Record<string, unknown>；结果来自 / values from `capabilityDefinitions[id].schema.parse(input) as Record<string, unknown>`.
 * 副作用 / Effects: 此函数体没有直接状态赋值；所委派调用的 I/O 见其提供者契约 / no direct state assignment in this body; delegated I/O follows the provider contract.
 * 失败 / Failure: 无直接 throw；依赖调用仍可能抛出或拒绝，处理方式见本实现 / no direct throw; dependency calls may throw or reject as handled by this implementation.
 */
export function capabilityParameters(id: CapabilityId, input: unknown): Record<string, unknown> {
  return capabilityDefinitions[id].schema.parse(input) as Record<string, unknown>;
}
