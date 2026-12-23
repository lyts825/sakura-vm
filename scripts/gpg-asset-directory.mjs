/** Windows GPG 资源使用同一套目录创建和验收规则。创建时禁止向已有目录重写权限。
 * Share the Windows GPG creation and verification policy across builds, packages and updates. */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

const aclScript=String.raw`$ErrorActionPreference='Stop'
$request=[Console]::In.ReadToEnd()|ConvertFrom-Json
$target=[IO.Path]::GetFullPath($request.path)
if($target -cne $request.path){throw 'GPG_ASSET_PATH'}
$self=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
if($request.create -and [IO.Directory]::Exists($target)){throw 'GPG_ASSET_DIRECTORY_EXISTS'}
if(-not [IO.Directory]::Exists($target)){
 if(-not $request.create){throw 'GPG_ASSET_DIRECTORY_ABSENT'}
 $acl=New-Object Security.AccessControl.DirectorySecurity
 $acl.SetOwner((New-Object Security.Principal.SecurityIdentifier($self)))
 $acl.SetAccessRuleProtection($true,$false)
 foreach($sid in @($self,'S-1-5-18','S-1-5-32-544')){
  $principal=New-Object Security.Principal.SecurityIdentifier($sid)
  $rule=New-Object Security.AccessControl.FileSystemAccessRule($principal,'FullControl','ContainerInherit,ObjectInherit','None','Allow')
  $acl.AddAccessRule($rule)
 }
 $directory=New-Object IO.DirectoryInfo($target)
 $directory.Create($acl)
}
$item=New-Object IO.DirectoryInfo($target)
if(-not $item.Exists -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'GPG_ASSET_DIRECTORY_TYPE'}
$paths=@($target)
if(-not $request.create){
 foreach($name in @('manifest.json','relay.exe')){
  $file=[IO.FileInfo]::new([IO.Path]::Combine($target,$name))
  if(-not $file.Exists -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'GPG_ASSET_FILE_TYPE'}
  $paths+=$file.FullName
 }
}
foreach($path in $paths){
 $security=if($path -ceq $target){[IO.Directory]::GetAccessControl($path)}else{[IO.File]::GetAccessControl($path)}
 $owner=$security.GetOwner([Security.Principal.SecurityIdentifier]).Value
 if(@($self,'S-1-5-18','S-1-5-32-544') -notcontains $owner){throw 'GPG_ASSET_OWNER'}
 foreach($rule in $security.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){
  if($rule.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly){continue}
  if($rule.AccessControlType -eq 'Allow' -and ([int64]$rule.FileSystemRights -band 0x500D0156) -and @($self,'S-1-5-18','S-1-5-32-544') -notcontains $rule.IdentityReference.Value){throw 'GPG_ASSET_WRITABLE'}
 }
}
[Console]::Out.WriteLine('GPG_ASSET_DIRECTORY_VERIFIED')
`;

/** 限制构建与权限检查的运行时间和输出总量，等待本次子进程关闭。
 * Bound the combined output and duration of the build and ACL checks. */
export async function runGpgTool(file, args, { input, env, timeout = 60000 } = {}) {
  const child = spawn(file, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env });
  const out = [], err = [];
  let bytes = 0, failure;
  const stop = reason => {
    failure ??= new Error(reason);
    child.kill();
  };
  const timer = setTimeout(() => stop('GPG tool timed out'), timeout);
  const collect = chunks => data => {
    bytes += data.length;
    if (bytes > 1048576) stop('GPG tool output limit exceeded');
    else chunks.push(data);
  };
  child.stdout.on('data', collect(out));
  child.stderr.on('data', collect(err));
  child.stdin.on('error', () => {});
  child.stdin.end(input);
  const { code, signal } = await new Promise((ok, no) => {
    child.once('error', no);
    child.once('close', (code, signal) => ok({ code, signal }));
  }).finally(() => clearTimeout(timer));
  if (failure) throw failure;
  const stderr = Buffer.concat(err).toString();
  if (code !== 0 || signal)
    throw new Error(`GPG host build command failed (${code}/${signal}): ${stderr.slice(0, 4096)}`);
  return { stdout: Buffer.concat(out).toString(), stderr };
}

/** 核对目标的规范路径和目录权限。只在新建时写入 ACL，复制完毕另行复核两个文件。
 * Create a private directory or verify it and both leaves without changing existing permissions. */
export async function gpgAssetDirectory(root, directory, create) {
  const target = resolve(directory), within = relative(root, target);
  if (process.platform !== 'win32' || typeof create !== 'boolean' || !within ||
      within === '..' || within.startsWith('..' + sep) || isAbsolute(within) || !/^[a-z]:\\/i.test(target))
    throw new Error('GPG asset target must stay inside a local Windows directory');
  for (let current = dirname(target); ; current = dirname(current)) {
    const info = await lstat(current);
    if (!info.isDirectory() || info.isSymbolicLink() || await realpath(current) !== current)
      throw new Error('GPG asset ancestor is not canonical');
    if (current === dirname(current)) break;
  }
  const shell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0');
  // 旧版 Windows PowerShell 的标准输入编码取决于控制台页，JSON 转义保留非 ASCII 路径。
  const input = JSON.stringify({ path: target, create })
    .replace(/[^\x00-\x7f]/g, ch => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));
  const { stdout } = await runGpgTool(join(shell, 'powershell.exe'), [
    '-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(aclScript, 'utf16le').toString('base64'),
  ], {
    input,
    // Hosted Windows runners can take longer to start a fresh PowerShell session.
    timeout: process.env.GITHUB_ACTIONS === 'true' ? 90_000 : 30_000,
    env: {
      ...process.env,
      PSModulePath: join(shell, 'Modules'),
      PSModuleAnalysisCachePath: join(root, '.data', 'gpg-host-build-analysis-cache-' + randomUUID()),
    },
  });
  if (stdout.trim() !== 'GPG_ASSET_DIRECTORY_VERIFIED') throw new Error('GPG asset ACL verification incomplete');
}
