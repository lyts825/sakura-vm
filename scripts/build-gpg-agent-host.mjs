import { windowsCompiler } from './windows-build-tools.mjs';
/** 构建 Windows x64 GnuPG 中继并封装摘要清单；核实 ACL、目录和 PE 身份后发布工具及服务资源。
 * Build the Windows x64 GnuPG relay and hash manifest; publish tool/service assets only after ACL, directory and PE identity checks. */
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,open,lstat,realpath,rename,readdir,unlink,rmdir} from 'node:fs/promises';
import {join,resolve,dirname,relative,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
/** 计算输入字节 SHA-256，绑定中继源、编译器和输出资源身份。
 * Hash bytes with SHA-256 to bind relay source/compiler/output identities. */
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const tools=join(root,'.tools','gpg-agent-host');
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
/** 隐藏启动有界外部工具，合并限制 stdout/stderr，超时或超量结束本次 child，非零退出抛出诊断。
 * Run hidden bounded tools with a combined stdout/stderr limit, terminate the owned child on timeout/excess and report nonzero exits. */
async function execute(file,args,input,timeout=60000){
 const child=spawn(file,args,{windowsHide:true,stdio:['pipe','pipe','pipe'],...(file.toLowerCase().endsWith('powershell.exe')?{env:{...process.env,PSModulePath:join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','Modules'),PSModuleAnalysisCachePath:join(root,'.data','gpg-host-build-analysis-cache-'+randomUUID())}}:{})});const out=[],err=[];let bytes=0;
 const timer=setTimeout(()=>child.kill(),timeout);
 child.stdout.on('data',b=>{bytes+=b.length;if(bytes>1048576)child.kill();else out.push(b);});
 child.stderr.on('data',b=>{bytes+=b.length;if(bytes>1048576)child.kill();else err.push(b);});
 child.stdin.on('error',()=>{});child.stdin.end(input);
 const result=await new Promise((ok,no)=>{child.once('error',no);child.once('close',(code,signal)=>ok({code,signal,stdout:Buffer.concat(out).toString(),stderr:Buffer.concat(err).toString()}));}).finally(()=>clearTimeout(timer));
 if(result.code!==0||result.signal)throw new Error(`GPG host build command failed (${result.code}/${result.signal}): ${result.stderr.slice(0,4096)}`);
 return result;
}
/** 核对工作区内规范目录及 ACL，禁止 reparse/link 祖先，再按 create 模式创建或验证精确资源目录。
 * Validate canonical in-workspace directories/ACLs, exclude reparse/link ancestors and create/validate the exact asset directory by mode. */
async function safeDirectory(directory,create){
 const target=resolve(directory),within=relative(root,target);
 if(!within||within.startsWith('..')||isAbsolute(within))throw new Error('GPG asset target must stay inside this workspace');
 let current=dirname(target);
 for(;;){const info=await lstat(current);if(!info.isDirectory()||info.isSymbolicLink()||await realpath(current)!==current)throw new Error('GPG asset ancestor is not canonical');if(current===dirname(current))break;current=dirname(current);}
 const shell=join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
 await execute(shell,['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(aclScript,'utf16le').toString('base64')],JSON.stringify({path:target,create}));
 return target;
}
/** 在 mkdir 前检查目标与全部已存在祖先保持工作区边界和规范身份，允许缺失子目录而不允许替代路径。
 * Before mkdir, validate target/existing ancestors for workspace containment/canonical identity, allowing missing descendants without substituted paths. */
async function preflightTarget(directory){
 const target=resolve(directory),within=relative(root,target);
 if(!within||within.startsWith('..')||isAbsolute(within))throw new Error('GPG asset target must stay inside this workspace');
 // Check the existing target and every existing ancestor before mkdir can
 // traverse them. Missing descendants are allowed only after this check.
 let current=target;
 for(;;){
  let info;try{info=await lstat(current);}catch(error){if(error.code!=='ENOENT')throw error;}
  if(info&&(!info.isDirectory()||info.isSymbolicLink()||await realpath(current)!==current))throw new Error('GPG asset ancestor is not canonical');
  if(current===dirname(current))break;current=dirname(current);
 }
 return target;
}
/** 要求固定 Windows x64/协议版本清单字段、大小和源/编译器/产物摘要，并检查实际 PE 字节。
 * Require exact Windows-x64/protocol manifest fields, size/source/compiler/output hashes and validate actual PE bytes. */
const manifestLimit = 8192;
const binaryLimit = 16777216;
const digestFields = ['sha256', 'sourceSha256', 'compilerSha256'];
const manifestFields = ['version', 'platform', 'architecture', 'protocol', 'file', 'size', ...digestFields];

function manifestCheck(manifest, bytes) {
  if (!manifest || Object.keys(manifest).length !== manifestFields.length ||
      !manifestFields.every(key => Object.hasOwn(manifest, key)) ||
      manifest.version !== 1 || manifest.protocol !== 1 || manifest.platform !== 'win32' ||
      manifest.architecture !== 'x64' || manifest.file !== 'relay.exe' ||
      !Number.isSafeInteger(manifest.size) || manifest.size < 1 || manifest.size > binaryLimit ||
      !digestFields.every(key => typeof manifest[key] === 'string' && /^[a-f0-9]{64}$/.test(manifest[key])))
    throw new Error('GPG host helper metadata is invalid');
  if (bytes.length !== manifest.size || sha(bytes) !== manifest.sha256)
    throw new Error('GPG host helper byte integrity failed');
  const pe = bytes.length >= 128 && bytes[0] === 0x4d && bytes[1] === 0x5a ? bytes.readUInt32LE(0x3c) : 0;
  if (pe < 64 || pe + 26 > bytes.length || bytes.readUInt32LE(pe) !== 0x4550 ||
      bytes.readUInt16LE(pe + 4) !== 0x8664 || bytes.readUInt16LE(pe + 24) !== 0x20b)
    throw new Error('GPG host helper PE architecture is invalid');
}

const assetNames = ['manifest.json', 'relay.exe'];
const unchanged = (a, b) => a.dev === b.dev && a.ino === b.ino;
const sameManifest = (a, b) => manifestFields.every(key => a[key] === b[key]);
const sameFile = (a, b) => unchanged(a, b) && a.size === b.size && a.mtimeNs === b.mtimeNs;

async function directoryIdentity(path, expected) {
  const info = await lstat(path, { bigint: true });
  if (!info.isDirectory() || info.isSymbolicLink() || (expected && !unchanged(info, expected)) ||
      await realpath(path) !== path)
    throw new Error('GPG asset directory identity changed');
  return info;
}

async function assetFile(path) {
  const info = await lstat(path, { bigint: true });
  if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1n)
    throw new Error('GPG asset leaf type differs');
  return info;
}

async function readAsset(path, limit) {
  const info = await assetFile(path);
  if (!info.size || info.size > BigInt(limit)) throw new Error('GPG asset file size differs');
  const bytes = await readFile(path);
  if (BigInt(bytes.length) !== info.size || !sameFile(await assetFile(path), info))
    throw new Error('GPG asset file changed during read');
  return bytes;
}

/** 核对完整清单、实际文件及读前读后的目录身份。
 * Validate the complete manifest and payload within one unchanged directory. */
async function existing(directory, expected) {
  const identity = await directoryIdentity(directory, expected);
  const entries = await readdir(directory);
  if (entries.length !== assetNames.length || entries.some(name => !assetNames.includes(name)))
    throw new Error('Unknown GPG asset directory entries');
  if (process.platform === 'win32') await safeDirectory(directory, false);
  const manifest = JSON.parse((await readAsset(join(directory, 'manifest.json'), manifestLimit)).toString('utf8'));
  const bytes = await readAsset(join(directory, 'relay.exe'), binaryLimit);
  manifestCheck(manifest, bytes);
  await directoryIdentity(directory, identity);
  return { manifest, bytes, identity };
}

/** 发行检查复用构建时的格式、长度和文件身份检查，另核对随包源文件。
 * Verify the built assets against the same runtime limits and the shipped source digest. */
export async function checkGpgAgentHostAssets(assets) {
  const { manifest } = await existing(resolve(assets, 'gpg-agent-host'));
  const source = await readFile(join(assets, 'gpg-agent-host-source.cpp'));
  if (sha(source) !== manifest.sourceSha256) throw new Error('GPG host helper source digest differs');
}

// 仅允许目标本身缺失，目录内的文件缺失必须报错。
async function currentAsset(target) {
  let identity;
  try { identity = await directoryIdentity(target); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  return existing(target, identity);
}

// 用创建时的文件句柄记录身份。若独占创建失败，不能把冲突文件认作本次产物。
async function writeStageFile(stage, name, bytes) {
  await directoryIdentity(stage.path, stage.identity);
  const file = await open(join(stage.path, name), 'wx');
  let original;
  try {
    original = await file.stat({ bigint: true });
    await file.writeFile(bytes);
  } finally {
    await file.close();
    if (original) {
      await directoryIdentity(stage.path, stage.identity);
      const current = await assetFile(join(stage.path, name));
      if (!unchanged(current, original)) throw new Error('GPG stage file replaced while writing');
      stage.files.set(name, current);
    }
  }
}

async function requireAbsent(path) {
  try { await lstat(path); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  throw new Error('GPG staging or publication path is occupied');
}

async function checkStageFile(stage, name) {
  const expected = stage.files.get(name);
  if (!expected || !sameFile(await assetFile(join(stage.path, name)), expected))
    throw new Error('Unowned or changed GPG staging file retained');
}

async function checkStage(stage) {
  await directoryIdentity(stage.path, stage.identity);
  const names = await readdir(stage.path);
  if (names.length !== stage.files.size) throw new Error('Unknown GPG staging contents retained');
  for (const name of names) await checkStageFile(stage, name);
}

/** 只清理本次创建且身份未变的暂存目录。遇到额外内容或链接时保留现场。
 * Check every leaf before removing any file. Never traverse an unknown or replaced entry. */
async function discardStage(stage) {
  await checkStage(stage);
  for (const name of stage.files.keys()) {
    await directoryIdentity(stage.path, stage.identity);
    await checkStageFile(stage, name);
    await unlink(join(stage.path, name));
  }
  await directoryIdentity(stage.path, stage.identity);
  await rmdir(stage.path);
}

/** 编译仍须完成。只在来源、编译器及实际产物均一致时保留原目录和文件身份。
 * Keep a verified existing directory for an identical build. Keep the prior version on real changes. */
async function publish(stage, target, manifest) {
  const previous = await currentAsset(target);
  if (previous && sameManifest(previous.manifest, manifest)) return previous;

  await writeStageFile(stage, 'manifest.json', JSON.stringify(manifest, null, 2) + '\n');
  const prepared = await existing(stage.path, stage.identity);
  if (!sameManifest(prepared.manifest, manifest)) throw new Error('GPG staging manifest changed');
  let backup;
  if (previous) {
    backup = join(dirname(target), '.gpg-agent-host-previous-' + randomUUID());
    await requireAbsent(backup);
    await directoryIdentity(target, previous.identity);
    await rename(target, backup);
  }
  try {
    await checkStage(stage);
    await rename(stage.path, target);
    stage.moved = true;
    const result = await existing(target, stage.identity);
    if (!sameManifest(result.manifest, manifest)) throw new Error('GPG published manifest changed');
    return result;
  } catch (error) {
    try {
      if (stage.moved) {
        // Reverse our own rename without replacing a newly occupied staging path.
        await requireAbsent(stage.path);
        await directoryIdentity(target, stage.identity);
        await rename(target, stage.path);
        stage.moved = false;
      }
      if (backup) {
        await directoryIdentity(backup, previous.identity);
        await requireAbsent(target);
        await rename(backup, target);
      }
    } catch (rollback) {
      throw new AggregateError([error, rollback], 'GPG publication and rollback failed', { cause: error });
    }
    throw error;
  }
}

async function stageAsset(target, kind, prepare) {
  const path = join(dirname(target), '.gpg-agent-host-' + kind + '-' + randomUUID());
  await safeDirectory(path, true);
  const stage = { path, identity: await directoryIdentity(path), files: new Map(), moved: false };
  let failure;
  try {
    const manifest = await prepare(stage);
    return await publish(stage, target, manifest);
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    if (!stage.moved) {
      try { await discardStage(stage); }
      catch (cleanup) {
        if (failure) throw new AggregateError([failure, cleanup], 'GPG build and cleanup failed', { cause: failure });
        throw cleanup;
      }
    }
  }
}

/** 只在支持平台将已验证工具资源复制至服务暂存，完整清单一致时复用。
 * Copy the verified Windows tool into service assets, reusing only identical manifests. */
export async function prepareGpgAgentHostAssets(targetDirectory = join(root, '.sakura-server', 'assets', 'gpg-agent-host')) {
  if (process.platform !== 'win32') return { supported: false };
  const target = await preflightTarget(targetDirectory);
  const source = await existing(tools);
  await mkdir(dirname(target), { recursive: true });
  const current = await currentAsset(target);
  if (current && sameManifest(current.manifest, source.manifest)) return { supported: true, ...current.manifest };
  const published = await stageAsset(target, 'stage', async stage => {
    await writeStageFile(stage, 'relay.exe', source.bytes);
    return source.manifest;
  });
  return { supported: true, ...published.manifest };
}
/** 核对 Windows x64 编译目标并记录实际编译器/源码摘要，编译固定中继、校验 PE 和清单后发布。
 * Verify Windows-x64 compiler target, record actual compiler/source hashes, build the fixed relay and publish after PE/manifest checks. */
export async function buildGpgAgentHost(){
 if(process.platform!=='win32'){console.log('GPG host transport is unsupported on this build platform.');return{supported:false};}
 if(process.arch!=='x64')throw new Error('GPG host transport requires Windows x64');
 const source=join(root,'native','gpg-agent','windows-relay.cpp'),sourceBytes=await readFile(source),sourceSha256=sha(sourceBytes);
 const compiler=process.env.SAKURA_GPG_AGENT_CXX||windowsCompiler(64);
 const machine=await execute(compiler,['-dumpmachine']);if(!/^x86_64-(?:\w+-)*mingw32\s*$/.test(machine.stdout))throw new Error('GPG host transport requires x64 MinGW-w64 C++');
 // The configured build compiler is operator-selected. Its digest records the
 // toolchain; it is not a claim that an arbitrary compiler is authenticated.
 let compilerPath=compiler;if(!isAbsolute(compilerPath)){const found=await execute(join(process.env.SystemRoot||'C:\\Windows','System32','where.exe'),[compiler]);compilerPath=found.stdout.trim().split(/\r?\n/)[0];}
 const compilerSha256 = sha(await readFile(compilerPath));
 await preflightTarget(tools);
 await mkdir(dirname(tools), { recursive: true });
 const { manifest } = await stageAsset(tools, 'build', async stage => {
   const binary = join(stage.path, 'relay.exe');
   await requireAbsent(binary);
   try {
     await execute(compilerPath, ['-std=c++20', '-O2', '-municode', '-static', '-Wl,--no-insert-timestamp',
       source, '-o', binary, '-lws2_32', '-liphlpapi', '-ladvapi32', '-lbcrypt']);
   } finally {
     // 编译失败也可能留下不完整的输出。仅认领本次空目录中指定的编译目标。
     await directoryIdentity(stage.path, stage.identity);
     try { stage.files.set('relay.exe', await assetFile(binary)); }
     catch (error) { if (error.code !== 'ENOENT') throw error; }
   }
   if (sha(await readFile(source)) !== sourceSha256 || sha(await readFile(compilerPath)) !== compilerSha256)
     throw new Error('GPG source/compiler changed during build');
   const bytes = await readAsset(binary, binaryLimit);
   const result = { version: 1, platform: 'win32', architecture: 'x64', protocol: 1, file: 'relay.exe',
     size: bytes.length, sha256: sha(bytes), sourceSha256, compilerSha256 };
   manifestCheck(result, bytes);
   return result;
 });
 console.log(`Built GPG host transport ${manifest.sha256}`);return{supported:true,...manifest};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await buildGpgAgentHost();
