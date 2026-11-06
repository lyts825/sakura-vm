/** 安装脚本和宿主服务共用 QEMU 查找规则。 / Shared QEMU discovery for setup and the host service. */
import { accessSync, constants, statSync } from 'node:fs';
import { basename, delimiter, isAbsolute, join, resolve } from 'node:path';

/** 检查可执行的普通文件，支持系统包提供的符号链接。 / Accept executable files, including system package symlinks. */
export function isQemuExecutable(path) {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** 显式目录优先。Linux 可从 PATH 分别查找模拟器与磁盘工具。 / Prefer the configured directory, then a portable installation or tools on the Linux PATH. */
export function qemuToolPath(root, tool) {
  const windows = process.platform === 'win32';
  const file = windows ? tool + '.exe' : tool;
  const configured = process.env.SAKURA_QEMU_DIR;
  if (configured) {
    // MSYS shells may pass /d/programs/qemu to Windows Node.
    const drive = windows && /^\/([a-z])(?:\/|$)/i.exec(configured);
    const directory = drive ? drive[1].toUpperCase() + ':/' + configured.slice(drive[0].length) : configured;
    return resolve(root, directory, file);
  }
  const portable = join(root, '.tools', 'qemu');
  if (process.platform !== 'linux' || isQemuExecutable(join(portable, 'qemu-system-x86_64')))
    return join(portable, file);
  for (const directory of (process.env.PATH || '').split(delimiter)) {
    if (!isAbsolute(directory)) continue;
    const candidate = join(directory, file);
    if (isQemuExecutable(candidate)) return candidate;
  }
  return join(portable, file);
}

/** 返回缺件与修复办法。旧安装运行时可跳过 qemu-io 优化。 / Diagnose absent tools; existing runtimes may omit the optional qemu-io optimization. */
export function qemuToolsIssue(root, { requireIo = true } = {}) {
  const tools = ['qemu-system-x86_64', 'qemu-img'];
  if (requireIo) tools.push('qemu-io');
  const missing = tools.map(tool => qemuToolPath(root, tool)).filter(file => !isQemuExecutable(file));
  if (!missing.length) return null;
  let hint;
  if (process.env.SAKURA_QEMU_DIR)
    hint = `请检查 SAKURA_QEMU_DIR=${process.env.SAKURA_QEMU_DIR} 中的程序和执行权限，或清除该变量后重试。`;
  else if (process.platform === 'linux')
    hint = '请安装 QEMU 并检查 PATH，或设置 SAKURA_QEMU_DIR。Debian 和 Ubuntu 需要 qemu-system-x86 和 qemu-utils。';
  else
    hint = '请运行 npm run setup，或设置 SAKURA_QEMU_DIR 指向已安装的 QEMU 目录。';
  return `缺少可执行的 QEMU 工具 ${missing.map(file => basename(file)).join('、')}。${hint}`;
}
