import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('..', import.meta.url));

export function windowsCompiler(bits) {
  const directory = bits === 64 ? 'mingw64' : 'mingw32';
  const bundled = join(root, '.tools', directory + '-16.2.0', directory, 'bin', 'g++.exe');
  const variable = bits === 64 ? 'SAKURA_NATIVE_CLIPBOARD_CXX' : 'SAKURA_NATIVE_CLIPBOARD_CXX32';
  return process.env[variable] || (existsSync(bundled) ? bundled : bits === 64 ? 'g++.exe' : 'i686-w64-mingw32-g++.exe');
}

export function checkWindowsBuild(base) {
  if (process.platform !== 'win32') return;
  const missing = [];
  if (process.arch !== 'x64') missing.push('Windows x64 Node.js');
  const compilers = [[windowsCompiler(64), 'x86_64'], [windowsCompiler(32), 'i686']];
  if (process.env.SAKURA_GPG_AGENT_CXX && process.env.SAKURA_GPG_AGENT_CXX !== compilers[0][0])
    compilers.push([process.env.SAKURA_GPG_AGENT_CXX, 'x86_64']);
  for (const [compiler, arch] of compilers) {
    const result = spawnSync(compiler, ['-dumpmachine'], { encoding: 'utf8', windowsHide: true, timeout: 10000 });
    if (result.status !== 0 || !new RegExp('^' + arch + '-(?:\\w+-)*mingw32$').test(result.stdout?.trim()))
      missing.push(arch + ' MinGW-w64 (' + compiler + ')：运行 npm run setup:compilers 或指定编译器路径');
  }
  if (!base) {
    const assets = process.env.SAKURA_SEVENTH_NATIVE_ASSETS || join(root, '.tools', 'seventh-creation');
    const absent = ['runtime-manifest.json', 'sandbox.exe', 'runtime/python.exe', 'seventh-creation-native-worker.py']
      .filter(name => !existsSync(join(assets, name)));
    if (absent.length) missing.push('创作运行时缺少 ' + absent.join(', ') +
      '。按 native/seventh-creation-sandbox/README.md 准备后运行 npm run setup:creation，或使用 npm run build:base');
  }
  if (missing.length) throw new Error('Windows 构建预检失败：\n' + missing.join('\n'));
}
