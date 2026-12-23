/** 核对明确拥有的项目夹具并授权其迁移/执行作用域，防止烟雾脚本误用既有实例数据。
 * Validate explicit authorization and exact source/runtime identity before reusing an owned project fixture. */
import assert from 'node:assert/strict';
import type { VmAccess } from '../apps/controller/src/vm-access.ts';
import type { Workspaces } from '../apps/controller/src/workspaces.ts';
import { quote } from '../apps/controller/src/shell.ts';

/** Only freshly created, disposable VM fixtures call this explicit directory authorization. */
/** 只为 /workspace 下的无上级逃逸自有夹具目录保留项目身份；隔离 Python 验证物理路径、无链接和 root/项目 UID 所有权后授权，再通过正式身份入口核验。
 * Reserve project identity only for owned nonescaping /workspace fixtures; isolated Python verifies physical paths/no links/root-or-project ownership before authorization, then the production identity entry confirms it. */
export async function authorizeOwnedProjectFixture(
  machines: VmAccess,
  workspaces: Pick<Workspaces, 'config'>,
  vmId: string,
) {
  const { ProjectRunScopes } = await import('../apps/controller/src/project-run-scope.ts');
  const project = await workspaces.config(vmId);
  assert.ok(project.directory.startsWith('/workspace/') && !project.directory.split('/').includes('..'));
  const made = await machines.exec(vmId, 'mkdir -p ' + quote(project.directory));
  assert.equal(made.code, 0, made.stderr);
  const scopes = new ProjectRunScopes(machines),
    identity = await scopes.reserve(vmId, project);
  const source = `import os,stat\np=${JSON.stringify(project.directory)}\nassert os.path.realpath(p)==p\nfor parent,dirs,files in os.walk(p,followlinks=False):\n for path in [parent]+[os.path.join(parent,name) for name in files]:\n  info=os.lstat(path)\n  assert not stat.S_ISLNK(info.st_mode) and info.st_uid in [0,${identity.uid}]\n  os.chown(path,${identity.uid},${identity.gid},follow_symlinks=False)\n  if stat.S_ISDIR(info.st_mode):os.chmod(path,0o700)\n`;
  const authorized = await machines.exec(vmId, '/usr/bin/python3 -I -S -c ' + quote(source));
  assert.equal(authorized.code, 0, authorized.stderr);
  await scopes.identity(vmId, project);
}
