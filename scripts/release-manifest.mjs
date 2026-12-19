/** 发行清单读写与核实：拒绝链接和特殊文件，以有序逐文件摘要绑定允许的安装入口及包版本。
 * Enumerate allowed release files, reject links/special objects and generate/verify deterministic size/hash/version fingerprints. */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { cp, lstat, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { release as kernelRelease } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';

const legacyReleaseEntries = [
  '.sakura-server', 'dist', 'browser-extension', 'scripts', 'package.json',
  'package-lock.json', 'README.md',
];
export const releaseEntries = [...legacyReleaseEntries, '.sakura-witness'];

/** 仅用于可在版本列表直接显示的固定提示。不得带入路径、文件内容或系统错误详情。 */
export class ReleaseValidationError extends Error {}

const gpgWorkPrefix = /^\.sakura-server\/assets\/\.gpg-agent-host-/i;
const gpgWorkDirectory = /^\.sakura-server\/assets\/\.gpg-agent-host-(previous|stage)-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** 在全新副本中单独创建 Windows 中继目录，使两个文件继承受限权限。
 * Create the Windows relay separately in each new copy. Keep historical releases without a relay compatible. */
export async function copyReleaseEntry(root, output, entry, filter) {
  if (!releaseEntries.includes(entry)) throw new Error('发行入口无效');
  const source = join(root, entry), destination = join(output, entry);
  const options = { recursive: true, errorOnExist: true, force: false, filter };
  if (entry !== '.sakura-server' || process.platform !== 'win32') return cp(source, destination, options);

  const assets = join(source, 'assets'), relay = join(assets, 'gpg-agent-host');
  for (const path of [source, assets, relay]) {
    let info;
    try { info = await lstat(path); }
    catch (error) { if (error.code === 'ENOENT') return cp(source, destination, options); throw error; }
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('GPG 发行资源目录无效');
  }
  const { gpgAssetDirectory } = await import('./gpg-asset-directory.mjs');
  // cp 要求目标尚不存在。先排除中继，再向新建的受限目录独占复制文件。
  await cp(source, destination, {
    ...options,
    filter: path => relative(relay, path) !== '' && (!filter || filter(path)),
  });
  const folder = join(destination, 'assets', 'gpg-agent-host');
  await gpgAssetDirectory(output, folder, true);
  for (const name of await readdir(relay)) {
    const path = join(relay, name);
    const info = await lstat(path);
    if (!['manifest.json', 'relay.exe'].includes(name) || !info.isFile() || info.nlink !== 1)
      throw new Error('GPG 发行资源含未知文件或链接');
    await cp(path, join(folder, name), { errorOnExist: true, force: false });
  }
  await gpgAssetDirectory(output, folder, false);
}

/** 权限不在文件指纹内。仅在副本可复用或即将启用时检查，不改变旧包验签和当前版本启动。
 * ACLs are outside the release fingerprint. Recheck copies before reuse and activation. */
export async function verifyCandidateGpgAssets(root, manifest) {
  if (process.platform !== 'win32' ||
      !manifest.files.some(file => /^\.sakura-server\/assets\/gpg-agent-host\//i.test(file.path))) return;
  try {
    const { gpgAssetDirectory } = await import('./gpg-asset-directory.mjs');
    const folder = join(root, '.sakura-server', 'assets', 'gpg-agent-host');
    for (const name of ['manifest.json', 'relay.exe']) {
      const info = await lstat(join(folder, name));
      if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1) throw new Error('GPG_ASSET_FILE_TYPE');
    }
    await gpgAssetDirectory(root, folder, false);
  } catch (cause) {
    throw new ReleaseValidationError('候选版本的 Windows GPG 中继文件或权限校验失败，请核对安装环境并重新暂存', { cause });
  }
}

/** 仅在组装新包时跳过已识别的 GPG 备份和暂存目录。旧版清单仍按实际文件逐项核对。
 * Exclude known GPG work directories only when assembling a new package. Never filter historical verification. */
export async function copyReleaseBuild(root, output) {
  const base = await lstat(output);
  if (!base.isDirectory() || base.isSymbolicLink() || (await readdir(output)).length)
    throw Object.assign(new Error('发行包目录无效或已占用'), { code: 'EEXIST' });
  const filter = async (source) => {
    const part = relative(root, source).split(sep).join('/');
    if (!gpgWorkPrefix.test(part)) return true;
    const kind = gpgWorkDirectory.exec(part)?.[1];
    if (!kind || !(await lstat(source)).isDirectory()) throw new Error(`无法确认 GPG 构建目录：${part}`);
    const entries = await readdir(source);
    if (kind === 'previous' && entries.length !== 2) throw new Error(`GPG 备份目录不完整：${part}`);
    for (const name of entries) {
      const info = await lstat(join(source, name));
      if (!['manifest.json', 'relay.exe'].includes(name) || !info.isFile() || info.nlink !== 1)
        throw new Error(`GPG 构建目录含未知文件或链接：${part}`);
    }
    return false;
  };
  for (const folder of ['dist', '.sakura-server', '.sakura-witness'])
    await copyReleaseEntry(root, output, folder, folder === '.sakura-server' ? filter : undefined);
}

// 构建、离线核验和打包共用同一份清单，历史版本说明随运行包保留。
const guideFiles = Object.freeze([
  'seventh-tool-images.md',
  'seventh-plugin-packs.md',
  'seventh-plugin-members.md',
  'cold-migration.md',
  'self-update.md',
  'release-2.12.0.md',
  'release-2.12.1.md',
  'release-2.12.2.md',
  'release-2.12.3.md',
  'release-2.12.4.md',
  'release-2.12.5.md',
  'release-2.12.6.md',
  'release-2.12.7.md',
  'release-2.12.8.md',
  'release-2.12.9.md',
  'release-2.12.10.md',
  'release-2.12.11.md',
  'release-2.12.12.md',
  'release-2.12.13.md',
  'release-2.12.14.md',
  'release-2.12.15.md',
  'release-2.12.16.md',
  'release-2.12.17.md',
  'release-2.12.18.md',
  'release-2.12.19.md',
  'release-2.12.20.md',
  'release-2.12.21.md',
  'release-2.12.22.md',
  'release-2.12.23.md',
]);

export function seventhGuideFiles(version) {
  if (!guideFiles.includes(`release-${version}.md`))
    throw new Error('发行指南清单缺少当前版本说明：' + version);
  return guideFiles;
}

/** 从构建清单确定目标及原生能力。 / Derive the target and native requirements from the build. */
export function releaseTarget(metadata, declared) {
  const { platform, architecture, native } = metadata;
  if (metadata.schemaVersion !== 1 || typeof platform !== 'string' || !/^[a-z][a-z0-9]+$/.test(platform) ||
      typeof architecture !== 'string' || !/^[a-z][a-z0-9]+$/.test(architecture))
    throw new Error('发行构建目标无效');
  if (platform === 'win32') {
    if (metadata.profile === 'base') throw new Error('基础构建用于本地运行。发行检查需要 npm run setup:creation 和 npm run build。');
    if (architecture !== 'x64' || native?.platform !== platform || native.architecture !== architecture)
      throw new Error('Windows x64 运行包缺少匹配的原生工具');
  } else if (native !== null) {
    throw new Error('发行构建目标与 Windows 原生工具不一致');
  }
  if (declared !== undefined && (declared?.platform !== platform || declared?.architecture !== architecture))
    throw new Error('发行包声明的目标与构建资源不符');
  return { platform, architecture };
}

/** 读取发行包的目标。源码和缺少目标元数据的历史包沿用原有入口。 / Read the packaged target, preserving source checkouts and historical packages without target metadata. */
async function packagedTarget(root, pkg) {
  if (!Object.hasOwn(pkg, 'sakuraTarget')) {
    try { await lstat(join(root, 'sakura-release.json')); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  }
  let raw;
  try { raw = await readFile(join(root, '.sakura-server', 'assets', 'seventh-runtime.json'), 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT' && !Object.hasOwn(pkg, 'sakuraTarget')) return null;
    throw error;
  }
  return releaseTarget(JSON.parse(raw), pkg.sakuraTarget);
}

/** WSL 的 /init 会为 wsl.exe 会话设置发行版名称，自定义内核也使用此入口。 / WSL's /init sets the distro name for wsl.exe sessions, including those using a custom kernel. */
async function isWslHost() {
  if (/microsoft/i.test(kernelRelease())) return true;
  if (!process.env.WSL_DISTRO_NAME) return false;
  try {
    const init = await stat('/init');
    return init.isFile() && (init.mode & 0o111) !== 0;
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(error.code)) return false;
    throw error;
  }
}

/** 只在准备或运行控制器时核对主机。显式 WSL 后端使用 Windows 安装的 JS。 / Check hosts for controller execution; the explicit WSL backend runs the Windows installation’s JavaScript. */
export async function requireReleaseHost(root, { wslBackend = false } = {}) {
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const target = await packagedTarget(root, pkg);
  if (!target || (target.platform === process.platform && target.architecture === process.arch)) return target;
  if (wslBackend && process.platform === 'linux' && target.platform === 'win32' &&
      target.architecture === process.arch && await isWslHost()) return target;
  throw new Error(`发行包目标为 ${target.platform}/${target.architecture}，当前 Node 主机为 ${process.platform}/${process.arch}。请使用与主机匹配的运行包。`);
}

/** 按发行包 schema 选择明确允许的根条目，旧布局与带见证的新布局分别核实。
 * Select the explicitly allowed release root entries by schema, validating legacy and witness layouts separately. */
export function releaseEntriesFor(schemaVersion) {
  if (schemaVersion === 1) return legacyReleaseEntries;
  if (schemaVersion === 2) return releaseEntries;
  throw new Error('发行包清单版本无效');
}

/** 判断路径是否位于指定根内，处理平台绝对路径与父目录跳出，不依赖字符串前缀。
 * Check containment by path relations, accounting for platform absolute paths and parent escape rather than string prefixes. */
export function inside(root, path) {
  const base = resolve(root), target = resolve(path);
  const prefix = process.platform === 'win32' ? base.toLowerCase() : base;
  const checked = process.platform === 'win32' ? target.toLowerCase() : target;
  return checked.startsWith(prefix + sep);
}

/** 计算实际输入字节的 SHA-256，作为清单内容身份。
 * Hash actual bytes with SHA-256 for manifest content identity. */
export async function sha256(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

/** 绑定私有关闭协议与实际编译入口。 / Bind the private shutdown protocol to the compiled controller entry. */
export async function writeControllerLaunchManifest(root) {
  const entry = join(root, '.sakura-server', 'index.js');
  const bytes = await readFile(entry);
  if (!bytes.includes('sakura:control-ready') || !bytes.includes('sakura:shutdown') || !bytes.includes('SAKURA_LAUNCHER_IPC'))
    throw new Error('控制器入口缺少关闭协议，请重新构建');
  const manifest = { schemaVersion: 1, protocol: 1, entry: 'index.js', sha256: createHash('sha256').update(bytes).digest('hex') };
  await writeFile(join(root, '.sakura-server/assets/controller-launch.json'), JSON.stringify(manifest, null, 2) + '\n');
}

/** 无标记的历史控制器保留原归属，损坏的显式标记拒绝启动。 / Preserve legacy ownership for unmarked controllers; reject damaged explicit markers. */
export async function supportsControllerIpc(root) {
  const file = join(root, '.sakura-server/assets/controller-launch.json');
  let info;
  try { info = await lstat(file); }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
  if (!info.isFile() || info.isSymbolicLink() || info.size > 4096) throw new Error('控制器关闭协议清单无效');
  const manifest = JSON.parse(await readFile(file, 'utf8'));
  const entry = join(root, '.sakura-server', 'index.js');
  if (manifest?.schemaVersion !== 1 || manifest.protocol !== 1 || manifest.entry !== 'index.js' ||
      !/^[a-f0-9]{64}$/.test(manifest.sha256) || !(await lstat(entry)).isFile() || manifest.sha256 !== await sha256(entry))
    throw new Error('控制器关闭协议与编译入口不符，请重新构建或安装完整运行包');
  return true;
}

/** 递归列举允许发行条目，lstat 拒绝链接/特殊对象并核对根边界，返回稳定相对路径。
 * Recursively enumerate allowed release entries, refusing links/special objects via lstat and checking containment for stable relative paths. */
async function list(root, part, files) {
  const path = join(root, part);
  if (!inside(root, path)) throw new Error('发行包路径越界');
  const info = await lstat(path);
  if (info.isSymbolicLink()) throw new Error(`发行包不允许链接：${part}`);
  if (info.isDirectory()) {
    for (const entry of (await readdir(path)).sort()) await list(root, join(part, entry), files);
  } else if (info.isFile()) {
    files.push({ path: relative(root, path).split(sep).join('/'), size: info.size,
      sha256: await sha256(path) });
  } else throw new Error(`发行包包含特殊文件：${part}`);
}

/** 枚举全部发行文件并读取大小/摘要，排序后用于内容指纹，不能漏掉后加文件。
 * Enumerate all release files with sizes/hashes in stable order for the content fingerprint, including newly added files. */
export async function releaseFiles(root, schemaVersion = 2) {
  const files = [];
  for (const entry of releaseEntriesFor(schemaVersion)) await list(root, entry, files);
  if (schemaVersion === 2 && !files.some((file) => file.path === '.sakura-witness/ha-witness.js'))
    throw new Error('发行包缺少见证程序入口');
  return files.sort((a, b) => a.path.localeCompare(b.path, 'en'));
}

/** 校验发行布局与包版本后生成稳定清单及聚合指纹，独占写入防止覆盖已有记录。
 * Validate layout/package version and generate deterministic manifest/fingerprint with exclusive writing to avoid overwriting records. */
export async function writeReleaseManifest(root) {
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const files = await releaseFiles(root);
  if (files.some(file => gpgWorkPrefix.test(file.path))) throw new Error('新发行包包含 GPG 构建暂存文件或备份');
  const fingerprint = createHash('sha256').update(JSON.stringify(files)).digest('hex');
  const manifest = { schemaVersion: 2, name: 'sakura-vm', version: pkg.version,
    fingerprint, files };
  await writeFile(join(root, 'sakura-release.json'), JSON.stringify(manifest, null, 2) + '\n',
    { flag: 'wx' });
  return manifest;
}

/** 重枚举实际发行文件并核对版本、逐文件大小/摘要与聚合指纹，任何新增、缺失或篡改都拒绝。
 * Re-enumerate actual files and verify version/sizes/hashes/fingerprint, rejecting additions, omissions or tampering. */
export async function verifyReleaseManifest(root) {
  // 重新枚举允许的发行入口，整份有序清单逐字比较，同时发现增删文件和字节篡改。
  const manifestPath = join(root, 'sakura-release.json'), manifestInfo = await lstat(manifestPath);
  if (!manifestInfo.isFile() || manifestInfo.isSymbolicLink()) throw new ReleaseValidationError('发行清单必须是普通文件');
  const raw = await readFile(manifestPath, 'utf8');
  const manifest = JSON.parse(raw);
  if (!manifest || ![1, 2].includes(manifest.schemaVersion) || manifest.name !== 'sakura-vm' ||
      typeof manifest.version !== 'string' || !/^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(manifest.version) ||
      !/^[a-f0-9]{64}$/.test(manifest.fingerprint) || !Array.isArray(manifest.files))
    throw new ReleaseValidationError('发行包清单无效');
  const files = await releaseFiles(root, manifest.schemaVersion);
  if (JSON.stringify(files) !== JSON.stringify(manifest.files))
    throw new ReleaseValidationError('发行包文件与 SHA-256 清单不符');
  if (createHash('sha256').update(JSON.stringify(files)).digest('hex') !== manifest.fingerprint)
    throw new ReleaseValidationError('发行包摘要不符');
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  if (!pkg || pkg.name !== manifest.name || pkg.version !== manifest.version)
    throw new ReleaseValidationError('发行包版本与 package.json 不符');
  await packagedTarget(root, pkg);
  return manifest;
}
