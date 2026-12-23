/** 组装服务器运行资源、动态入口和原生辅助清单，协调各 prepare 步骤以形成完整安装布局。
 * Coordinate native/guest/static asset preparation and describe packaged resources for installed service startup. */
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import './prepare-monitor.mjs';
import './prepare-linux-clipboard.mjs';
import './prepare-wayland-clipboard.mjs';
import './prepare-single-app.mjs';
import './prepare-project-identity.mjs';
import './prepare-ssh-agent.mjs';
import './prepare-gpg-agent.mjs';
import { prepareGpgAgentHostAssets } from './build-gpg-agent-host.mjs';
import { writeControllerLaunchManifest } from './release-manifest.mjs';

const root = process.cwd();
const target = join(root, '.sakura-server', 'assets');
await mkdir(target, { recursive: true });
await writeControllerLaunchManifest(root);
// Both Sans subsets share one license; preserve all three upstream font licenses in the runtime.
const fontLicenses = join(root, 'dist', 'licenses', 'fonts');
await mkdir(fontLicenses, { recursive: true });
for (const file of ['sakura-sans-ui-OFL.txt', 'sakura-serif-ui-OFL.txt', 'sakura-mono-OFL.txt'])
  await cp(join(root, 'apps/web/src', 'assets', 'fonts', file), join(fontLicenses, file));
await cp(join(root, 'apps/controller/src/compute-worker.mjs'), join(target, 'compute-worker.mjs'));
// 数据任务通过 import.meta.url 定位客户机工作器，发行包须与服务器入口同目录。
await cp(join(root, 'apps/controller/src/data-worker.py'), join(root, '.sakura-server/data-worker.py'));
// 固定工具与解析器按相邻 URL 加载；源码和已编译入口必须一起交付。
for (const file of ['integration-http-worker.py', 'drill-guest.py', 'drill-watchdog.cs', 'core-drill-validation-controller.mjs', 'suite-execution-guardian.py', 'suite-browser-worker.py', 'suite-database-worker.py', 'suite-event-worker.py', 'suite-media-worker.py', 'suite-learning-worker.py'])
  await cp(join(root, 'apps/controller/src', file), join(root, '.sakura-server', file));
// 动态插件计算模块位于 assets/，其 import.meta.url 必须解析到同目录的固定解析器。
await cp(join(root, 'apps/controller/src', 'knowledge-worker.mjs'), join(target, 'knowledge-worker.mjs'));
await cp(join(root, 'apps/controller/src', 'browser-pixels-worker.mjs'), join(target, 'browser-pixels-worker.mjs'));
if (process.platform === 'win32') {
  await import('./resilience-build-watchdog.mjs');
  await cp(join(root, '.tools', 'resilience'), join(target, 'resilience'), { recursive: true });
  await cp(join(root, 'apps/controller/src', 'drill-watchdog.cs'), join(target, 'resilience', 'drill-watchdog.cs'));
}
await cp(join(root, 'apps/controller/src/network/worker.mjs'), join(target, 'network-worker.mjs'));
await cp(join(root, 'apps/controller/src/network/bounded-qmp-policy.mjs'), join(target, 'bounded-qmp-policy.mjs'));
await cp(join(root, 'apps/controller/src/network/parent-exec.py'), join(target, 'network-parent-exec.py'));
await mkdir(join(root, '.sakura-server/docs'), { recursive: true });
for (const file of ['network-runtime.md', 'delegated-actions.md', 'incident-capture.md', 'browser-lab.md', 'database-evolution.md', 'model-evaluation.md', 'event-lab.md', 'flow-studio.md', 'media-studio.md', 'learning-lab.md', 'suite-execution.md', 'release-2.8.0.md', 'release-2.8.1.md'])
  await cp(join(root, 'docs', file), join(root, '.sakura-server/docs', file));
const networkSources = [
  'scripts/qemu-tools.mjs',
  'apps/controller/src/network-entry.ts',
  'apps/controller/src/network/core.ts',
  'apps/controller/src/network/index.ts',
  'apps/controller/src/network/fetch.ts',
  'apps/controller/src/network/host-pool.ts',
  'apps/controller/src/network/vm-backend.ts',
  'apps/controller/src/network/worker.mjs',
  'apps/controller/src/network/bounded-qmp-policy.mjs',
  'apps/controller/src/network/parent-exec.py',
];
/** 读取指定资源并返回相对文件名、字节长度和 SHA-256，供打包来源清单校验。
 * Read the resource and return relative name/byte length/SHA-256 for packaged-source manifests. */
const describe = async (base, file) => {
  const bytes = await readFile(join(base, file));
  return { file, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
};
await writeFile(join(target, 'compute-runtime.json'), JSON.stringify({ version: 1,
  files: await Promise.all(['compute-task.js', 'assets/compute-worker.mjs'].map((file) => describe(join(root, '.sakura-server'), file))),
  sources: await Promise.all(['apps/controller/src/compute-task.ts', 'apps/controller/src/compute-worker.mjs', 'apps/controller/src/file-preview.ts',
    'apps/controller/src/file-preview-runtime.ts', 'apps/controller/src/compute-runtime.ts', 'apps/controller/src/suite-supply-analysis.ts', 'apps/controller/src/suite-locale-analysis.ts', 'apps/controller/src/suite-incident-analysis.ts', 'apps/controller/src/suite-incident-redaction.ts',
    'packages/contracts/src/contracts/supply-audit.ts', 'packages/contracts/src/contracts/locale-studio.ts', 'packages/contracts/src/contracts/incident-desk.ts', 'packages/contracts/src/contracts/incident-snapshots.ts', 'packages/contracts/src/contracts/cleanup-plan.ts', 'packages/contracts/src/contracts/resilience-lab.ts', 'packages/contracts/src/contracts/image-assets.ts', 'packages/contracts/src/contracts/drill-supervision.ts', 'packages/contracts/src/contracts/suite-common.ts', 'packages/contracts/src/suite-json.ts',
    'packages/contracts/src/errors.ts'].map((file) => describe(root, file))),
}, null, 2) + '\n');
await writeFile(
  join(target, 'network-runtime.json'),
  JSON.stringify(
    {
      version: 1,
      files: await Promise.all(
        ['network-entry.js', 'assets/network-worker.mjs', 'assets/bounded-qmp-policy.mjs', 'assets/network-parent-exec.py'].map((file) =>
          describe(join(root, '.sakura-server'), file),
        ),
      ),
      sources: await Promise.all(networkSources.map((file) => describe(root, file))),
    },
    null,
    2,
  ) + '\n',
);
await prepareGpgAgentHostAssets();
await cp(join(root, 'native', 'gpg-agent', 'windows-relay.cpp'), join(target, 'gpg-agent-host-source.cpp'));
const witnessDocs = join(root, '.sakura-witness', 'docs');
const witnessScripts = join(root, '.sakura-witness', 'scripts');
await mkdir(witnessDocs, { recursive: true });
await mkdir(witnessScripts, { recursive: true });
for (const file of [
  'ha-failover-check.md',
  'ha-external-drill.md',
  'ha-witness-maintenance.md',
  'snapshot-replications.md',
  'host-peers.md',
  'cold-migration.md',
  'maintenance-drain.md',
  'fleet-policy-rollout.md',
  'feature-rollouts.md',
  'self-update.md',
  'ha-witness-config.example.json',
])
  await cp(join(root, 'docs', file), join(witnessDocs, file));
await cp(
  join(root, 'scripts', 'ha-witness.service.example'),
  join(witnessScripts, 'ha-witness.service.example'),
);
if (process.platform === 'win32')
  await cp(join(root, '.tools', 'native-clipboard'), join(target, 'native-clipboard'), { recursive: true });
await cp(join(root, 'apps/controller/src', 'engineering-runner.py'), join(target, 'engineering-runner.py'));
await cp(join(root, 'apps/controller/src', 'secure-erase.py'), join(target, 'secure-erase.py'));
await cp(
  join(root, 'apps/controller/src', 'dependency-download-broker.py'),
  join(target, 'dependency-download-broker.py'),
);
await cp(join(root, 'apps/controller/src', 'project-repository-broker.py'), join(target, 'project-repository-broker.py'));
await cp(
  join(root, '.vendor', 'posixloom', 'dist', 'src', 'core', 'assets', 'state-report.sh'),
  join(target, 'state-report.sh'),
);
