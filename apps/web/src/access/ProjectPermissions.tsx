/** 项目成员授权、变更审批、签名策略导入导出与远程审计。
 * Project roles, change approvals, signed policy transfers and remote auditing. */
import { useEffect, useState } from 'react';
import { api } from '../controller-session';
import { formatDateTime } from '../localization';
import { usePrincipal, type SharedVm, type UserView } from './session';

type ProjectRoleView = { id: string; name: string;
  permissions: Array<'read' | 'write' | 'execute' | 'approve'> };
type ProjectPolicyView = { vmId: string; projectId: string; roles: ProjectRoleView[];
  grants: Array<{ accountId: string; roleId: string }>; approvalRequired: boolean; version: string };
type PolicyDocument = Pick<ProjectPolicyView, 'roles' | 'grants' | 'approvalRequired'>;
type SignedPolicyBundle = { format: 'sakura-project-policy/v1';
  source: { vmId: string; projectId: string }; policy: PolicyDocument;
  signature: { algorithm: 'Ed25519'; publicKey: string; value: string } };
type PolicyKeys = { revision: number;
  localKey: { name: string; fingerprint: string; publicKey: string };
  trustedKeys: Array<{ name: string; fingerprint: string; publicKey: string }> };
type PolicyPreview = { source: { vmId: string; projectId: string };
  target: { vmId: string; projectId: string }; signer: string; trusted: boolean;
  expectedVersion: string; current: PolicyDocument; proposed: PolicyDocument };
type RemoteAuditStatus = { hostId: string; target: null | {
  endpoint?: string; bucket: string; region: string; prefix: string; retentionDays: number };
  last?: { key: string; versionId: string; sequence: number; hash: string;
    retainUntil: string };
  local: { valid: boolean; sequence?: number; hash?: string; error?: string };
  caughtUp: boolean; protected: boolean;
  lastAttemptAt?: string; lastVerifiedAt?: string; lastError?: string };
type ChangeView = { id: string; vmId: string; projectId: string; requesterId: string;
  summary: string; project: unknown; expectedVersion: string;
  status: 'pending' | 'approved' | 'denied' | 'claimed' | 'applied' | 'failed' | 'expired';
  approvedBy?: string; error?: string; createdAt: number };

/** 列出变更请求，区分审批和应用操作。应用成功后通知父组件。
 * List changes, separate review from application and notify the parent on success. */
export function ChangeApprovalPanel({ refreshKey = 0, onApplied }: {
  refreshKey?: number; onApplied?: () => void;
}) {
  const principal = usePrincipal();
  const [changes, setChanges] = useState<ChangeView[]>([]);
  const [reviewed, setReviewed] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const refresh = async (signal?: AbortSignal) => {
    const result = await api<{ changes: ChangeView[] }>('/access/changes', 'GET', undefined, signal);
    setChanges(result.changes);
  };
  useEffect(() => {
    const abort = new AbortController();
    void refresh(abort.signal).catch((reason) => {
      if (!abort.signal.aborted) setError(String(reason.message || reason));
    });
    const timer = setInterval(() => void refresh(abort.signal).catch((reason) => {
      if (!abort.signal.aborted) setError(String(reason.message || reason));
    }), 15_000);
    return () => { abort.abort(); clearInterval(timer); };
  }, [principal?.id, refreshKey]);
  const run = async (id: string, action: 'approve' | 'deny' | 'apply') => {
    setBusy(true); setError(''); setMessage('');
    try {
      if (action === 'apply') {
        await api(`/access/changes/${id}/apply`, 'POST', {});
        onApplied?.();
      } else await api(`/access/changes/${id}/decision`, 'POST', { decision: action });
      setReviewed((value) => value.filter((item) => item !== id));
      await refresh();
      setMessage(action === 'apply' ? '已应用批准的变更' :
        action === 'approve' ? '变更已批准' : '变更已拒绝');
    } catch (reason) { setError(reason instanceof Error ? reason.message : '审批操作失败'); }
    finally { setBusy(false); }
  };
  return <section className="system-card" aria-label="项目变更审批">
    <h3>项目变更审批</h3>
    {!changes.length && <p>目前没有可查看的变更请求。</p>}
    {[...changes].reverse().slice(0, 40).map((item) => <article key={item.id}>
      <h4>{item.summary}</h4>
      <p>{item.vmId} / {item.projectId} · {item.status} ·
        {formatDateTime(new Date(item.createdAt))}</p>
      {item.error && <p role="alert" className="inline-error">{item.error}</p>}
      <details><summary>查看完整项目配置与基线版本</summary>
        <p>基线 SHA-256：<code>{item.expectedVersion}</code></p>
        <pre className="approval-config">{JSON.stringify(item.project, null, 2)}</pre>
      </details>
      {item.status === 'pending' && item.requesterId !== principal?.id && <>
        <label><input type="checkbox" checked={reviewed.includes(item.id)}
          onChange={(event) => setReviewed((value) => event.target.checked
            ? [...value, item.id] : value.filter((id) => id !== item.id))} />
          已审阅完整配置</label>
        <button className="primary compact" disabled={busy || !reviewed.includes(item.id)}
          onClick={() => void run(item.id, 'approve')}>批准</button>
        <button className="secondary compact" disabled={busy}
          onClick={() => void run(item.id, 'deny')}>拒绝</button>
      </>}
      {item.status === 'approved' && item.requesterId === principal?.id &&
        <button className="primary compact" disabled={busy}
          onClick={() => void run(item.id, 'apply')}>应用已批准变更</button>}
    </article>)}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert" className="inline-error">{error}</p>}
  </section>;
}

/** 导出已签名的项目策略或预览待导入的变更，确认后再应用。
 * Export a signed policy or preview an import before applying it. */
function PolicyBundlePanel({ vmId, projectId, onApplied }: {
  vmId: string; projectId: string; onApplied: () => Promise<void>;
}) {
  const [keys, setKeys] = useState<PolicyKeys | null>(null);
  const [exported, setExported] = useState('');
  const [importText, setImportText] = useState('');
  const [bundle, setBundle] = useState<SignedPolicyBundle | null>(null);
  const [preview, setPreview] = useState<PolicyPreview | null>(null);
  const [keyName, setKeyName] = useState('外部策略签名者');
  const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const target = { vmId, projectId };
  useEffect(() => {
    const abort = new AbortController();
    void api<PolicyKeys>('/access/policy-bundles/keys', 'GET', undefined, abort.signal)
      .then(setKeys).catch((reason) => {
        if (!abort.signal.aborted) setError(String(reason.message || reason));
      });
    return () => abort.abort();
  }, []);
  useEffect(() => {
    setPreview(null); setBundle(null); setReviewed(false); setExported('');
  }, [vmId, projectId]);
  const perform = async (action: () => Promise<void>) => {
    setBusy(true); setError(''); setMessage('');
    try { await action(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : '操作失败'); }
    finally { setBusy(false); }
  };
  return <section className="policy-bundle-panel" aria-label="签名项目策略包">
    <h4>签名项目策略包</h4>
    <p>导出当前项目的角色、成员授权和审批要求。导入时须先验签并审阅完整差异；只有受信任签名者的包才能应用。</p>
    {keys && <><p>本机签名密钥：<code className="policy-bundle-code">{keys.localKey.fingerprint}</code></p>
      <details><summary>公钥与受信任签名者</summary>
        <label>本机公钥<textarea rows={4} readOnly value={keys.localKey.publicKey} /></label>
        <ul>{keys.trustedKeys.map((entry) => <li key={entry.fingerprint}>
          {entry.name} · <code className="policy-bundle-code">{entry.fingerprint}</code>
          {entry.fingerprint !== keys.localKey.fingerprint &&
            <button className="secondary compact" disabled={busy} onClick={() => void perform(async () => {
              setKeys(await api<PolicyKeys>('/access/policy-bundles/keys', 'POST',
                { action: 'forget', revision: keys.revision, fingerprint: entry.fingerprint }));
              setPreview(null); setReviewed(false); setMessage('已撤销对此签名者的信任');
            })}>撤销信任</button>}</li>)}</ul>
      </details></>}
    <button className="secondary compact" disabled={busy} onClick={() => void perform(async () => {
      const result = await api<{ bundle: SignedPolicyBundle }>(
        '/access/policy-bundles/export', 'POST', target);
      setExported(JSON.stringify(result.bundle, null, 2));
      setMessage('当前项目策略已签名，可复制或下载');
    })}>导出签名策略包</button>
    {exported && <><label>导出的策略包 JSON<textarea rows={9} readOnly spellCheck={false}
      value={exported} /></label>
      <button className="secondary compact" onClick={() => {
        const url = URL.createObjectURL(new Blob([exported], { type: 'application/json' }));
        const anchor = document.createElement('a');
        anchor.href = url; anchor.download = `sakura-policy-${projectId}.json`;
        anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      }}>下载策略包</button></>}
    <label>导入策略包 JSON<textarea rows={9} spellCheck={false} value={importText}
      onChange={(event) => { setImportText(event.target.value); setPreview(null);
        setBundle(null); setReviewed(false); }} /></label>
    <button className="secondary compact" disabled={busy || !importText.trim()}
      onClick={() => void perform(async () => {
        const parsed = JSON.parse(importText) as SignedPolicyBundle;
        const result = await api<PolicyPreview>('/access/policy-bundles/preview',
          'POST', { bundle: parsed, target });
        setBundle(parsed); setPreview(result); setReviewed(false);
        setMessage('签名已验证，请审阅当前策略和拟应用策略');
      })}>验证并预览</button>
    {preview && bundle && <div className="policy-bundle-preview">
      <p>来源：{preview.source.vmId} / {preview.source.projectId}</p>
      <p>目标：{preview.target.vmId} / {preview.target.projectId}</p>
      <p>签名者：<code className="policy-bundle-code">{preview.signer}</code>
        {' · '}{preview.trusted ? '已受信任' : '尚未信任'}</p>
      <p>目标基线：<code className="policy-bundle-code">{preview.expectedVersion}</code></p>
      <details><summary>查看完整策略差异</summary>
        <p>当前策略</p><pre>{JSON.stringify(preview.current, null, 2)}</pre>
        <p>拟应用策略</p><pre>{JSON.stringify(preview.proposed, null, 2)}</pre>
      </details>
      {!preview.trusted && keys && <><label>签名者名称<input maxLength={64}
        value={keyName} onChange={(event) => setKeyName(event.target.value)} /></label>
        <button className="secondary compact" disabled={busy || !keyName.trim()}
          onClick={() => void perform(async () => {
            setKeys(await api<PolicyKeys>('/access/policy-bundles/keys', 'POST',
              { action: 'trust', revision: keys.revision, name: keyName,
                publicKey: bundle.signature.publicKey }));
            setPreview({ ...preview, trusted: true });
            setMessage('已信任此签名者，请继续审阅并应用');
          })}>信任此签名者</button></>}
      <label><input type="checkbox" checked={reviewed}
        onChange={(event) => setReviewed(event.target.checked)} />
        已审阅完整策略、成员授权与审批要求</label>
      <button className="primary compact" disabled={busy || !preview.trusted || !reviewed}
        onClick={() => void perform(async () => {
          await api('/access/policy-bundles/apply', 'POST',
            { bundle, target, expectedVersion: preview.expectedVersion });
          await onApplied(); setPreview(null); setReviewed(false);
          setMessage('签名策略包已应用');
        })}>应用签名策略包</button>
    </div>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert" className="inline-error">{error}</p>}
  </section>;
}

/** 配置远程审计目标并显示传输状态。
 * Configure the remote audit destination and show delivery status. */
export function RemoteAuditSettings() {
  const [status, setStatus] = useState<RemoteAuditStatus | null>(null);
  const [endpoint, setEndpoint] = useState('');
  const [bucket, setBucket] = useState('');
  const [region, setRegion] = useState('us-east-1');
  const [prefix, setPrefix] = useState('');
  const [retentionDays, setRetentionDays] = useState(30);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    const abort = new AbortController();
    void api<RemoteAuditStatus>('/audit/remote', 'GET', undefined, abort.signal)
      .then((value) => { setStatus(value);
        if (value.target) {
          setEndpoint(value.target.endpoint || ''); setBucket(value.target.bucket);
          setRegion(value.target.region); setPrefix(value.target.prefix);
          setRetentionDays(value.target.retentionDays);
        }
      }).catch((reason) => {
        if (!abort.signal.aborted) setError(String(reason.message || reason));
      });
    return () => abort.abort();
  }, []);
  const run = async (action: 'configure' | 'sync' | 'verify' | 'disable') => {
    setBusy(true); setError(''); setMessage('');
    try {
      const input = action === 'configure' ? { action, target: {
        ...(endpoint.trim() ? { endpoint: endpoint.trim() } : {}),
        bucket: bucket.trim(), region: region.trim(), prefix: prefix.trim(),
        retentionDays,
      } } : { action };
      const result = await api<RemoteAuditStatus>('/audit/remote', 'POST', input);
      setStatus(result);
      setMessage(action === 'configure' ? '已验证对象锁并保存远程目标' :
        action === 'sync' ? '已同步并验证审计锚点' :
          action === 'verify' ? '远程锚点与本地审计链校验通过' : '远程自动锚定已停用');
    } catch (reason) { setError(reason instanceof Error ? reason.message : '远程审计操作失败'); }
    finally { setBusy(false); }
  };
  return <section className="system-card" aria-label="远程不可变审计">
    <h3>远程不可变审计</h3>
    <p>将本地审计链头写入启用 Object Lock 的 S3 兼容桶，并核验对象版本的 COMPLIANCE 保留期。凭据由运行 Sakura 的环境提供，不会保存于此设置。</p>
    <p>主机标识：<code className="remote-audit-code">{status?.hostId || '读取中'}</code></p>
    <label>桶名<input value={bucket} onChange={(event) => setBucket(event.target.value)}
      disabled={busy || Boolean(status?.last)} /></label>
    <label>区域<input value={region} onChange={(event) => setRegion(event.target.value)}
      disabled={busy || Boolean(status?.last)} /></label>
    <label>自定义端点（可留空）<input type="url" value={endpoint}
      onChange={(event) => setEndpoint(event.target.value)}
      disabled={busy || Boolean(status?.last)} /></label>
    <label>对象前缀<input value={prefix} onChange={(event) => setPrefix(event.target.value)}
      disabled={busy || Boolean(status?.last)} /></label>
    <label>保留天数<input type="number" min={7} max={3650} value={retentionDays}
      onChange={(event) => setRetentionDays(Number(event.target.value))}
      disabled={busy || Boolean(status?.last)} /></label>
    <div className="feature-actions">
      <button className="primary compact" disabled={busy || !bucket.trim() ||
        Boolean(status?.last)} onClick={() => void run('configure')}>验证并保存目标</button>
      <button className="secondary compact" disabled={busy || !status?.target}
        onClick={() => void run('sync')}>同步审计锚点</button>
      <button className="secondary compact" disabled={busy || !status?.last}
        onClick={() => void run('verify')}>校验远端版本</button>
      <button className="secondary compact" disabled={busy || !status?.target}
        onClick={() => void run('disable')}>停用自动锚定</button>
    </div>
    {status && <><p>本地审计：{status.local.valid
      ? `第 ${status.local.sequence} 条 · ${status.local.hash}`
      : status.local.error || '校验失败'}</p>
      {status.last && <p>远端锚点：第 {status.last.sequence} 条 ·
        <code className="remote-audit-code"> {status.last.hash}</code> ·
        保留至 {formatDateTime(new Date(status.last.retainUntil))} ·
        {status.protected ? '记录保留期未过' : '记录保留期已过'} ·
        {status.caughtUp ? '已追平' : '等待下一次自动同步'}</p>}
      {status.lastVerifiedAt && <p>上次验证：{formatDateTime(new Date(status.lastVerifiedAt))}</p>}
      {status.lastError && <p role="alert" className="inline-error">{status.lastError}</p>}</>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert" className="inline-error">{error}</p>}
  </section>;
}

/** 按实例和项目编辑成员、角色与审批规则，切换目标后重新读取授权。
 * Manage members, roles and approvals for the selected VM and project. Reload grants on selection. */
export function ProjectPermissionSettings({ users, vms, refresh }: {
  users: UserView[]; vms: SharedVm[]; refresh: () => Promise<void>;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [vmId, setVmId] = useState('');
  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>([]);
  const [projectId, setProjectId] = useState('');
  const [policy, setPolicy] = useState<ProjectPolicyView | null>(null);
  const [newRoleId, setNewRoleId] = useState('');
  const [newRoleName, setNewRoleName] = useState('');
  const [ownerDocument, setOwnerDocument] = useState('');
  const [ownerVersion, setOwnerVersion] = useState('');
  const [ownerScope, setOwnerScope] = useState('');
  const [ownerSummary, setOwnerSummary] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const members = users.filter((user) => user.role === 'member');
  useEffect(() => {
    if (!vmId && vms[0]) setVmId(vms[0].id);
  }, [vmId, vms]);
  useEffect(() => {
    if (!vmId) return;
    const abort = new AbortController();
    void api<{ projects: Array<{ id: string; name: string }> }>(
      `/vms/${vmId}/projects`, 'GET', undefined, abort.signal)
      .then((result) => { setProjects(result.projects);
        setProjectId((value) => result.projects.some((item) => item.id === value)
          ? value : result.projects[0]?.id || ''); setError(''); })
      .catch((reason) => { if (!abort.signal.aborted) setError(String(reason.message || reason)); });
    return () => abort.abort();
  }, [vmId]);
  useEffect(() => {
    if (!vmId || !projectId) return;
    const abort = new AbortController();
    const query = new URLSearchParams({ vmId, projectId });
    void api<ProjectPolicyView>(`/access/project-permissions?${query}`, 'GET', undefined, abort.signal)
      .then((result) => { setPolicy(result); setError(''); })
      .catch((reason) => { if (!abort.signal.aborted) setError(String(reason.message || reason)); });
    return () => abort.abort();
  }, [vmId, projectId]);
  const loadOwnerDocument = async () => {
    const scope = `${vmId}:${projectId}`;
    const result = await api<{ project: unknown; version: string }>(
      `/vms/${vmId}/project?project=${projectId}`);
    setOwnerDocument(JSON.stringify(result.project, null, 2));
    setOwnerVersion(result.version);
    setOwnerScope(scope);
  };
  useEffect(() => {
    if (!vmId || !projectId) return;
    setOwnerDocument(''); setOwnerVersion(''); setOwnerScope('');
    void loadOwnerDocument().catch((reason) => setError(String(reason.message || reason)));
  }, [vmId, projectId]);
  return <section className="system-card" aria-label="项目权限管理">
    <h3>项目成员与权限</h3>
    <p>成员默认无权访问任何项目。为每个项目定义角色，再将成员分配到角色。</p>
    <form onSubmit={async (event) => {
      event.preventDefault(); setBusy(true); setError(''); setMessage('');
      try {
        await api('/access/members', 'POST', { username, password });
        setUsername(''); setPassword(''); await refresh(); setMessage('项目成员已创建');
      } catch (reason) { setError(reason instanceof Error ? reason.message : '创建失败'); }
      finally { setBusy(false); }
    }}>
      <label>成员账户名<input required pattern="[a-z][a-z0-9_-]{2,31}" value={username}
        onChange={(event) => setUsername(event.target.value)} disabled={busy} /></label>
      <label>成员密码<input required type="password" minLength={12} maxLength={256}
        autoComplete="new-password" value={password}
        onChange={(event) => setPassword(event.target.value)} disabled={busy} /></label>
      <button className="secondary compact" disabled={busy}>创建成员</button>
    </form>
    <ul>{members.map((item) => <li key={item.id}>{item.username}
      <button className="secondary compact" disabled={busy} onClick={async () => {
        setBusy(true); setError('');
        try { await api('/access/members/' + item.id, 'DELETE'); await refresh();
          setPolicy((current) => current ? { ...current,
            grants: current.grants.filter((grant) => grant.accountId !== item.id) } : current); }
        catch (reason) { setError(reason instanceof Error ? reason.message : '删除失败'); }
        finally { setBusy(false); }
      }}>删除成员</button></li>)}</ul>
    {vms.length > 0 && <><label>实例<select value={vmId} onChange={(event) => {
      setVmId(event.target.value); setPolicy(null); }}>
      {vms.map((vm) => <option key={vm.id} value={vm.id}>{vm.name}</option>)}
    </select></label>
      <label>项目<select value={projectId} onChange={(event) => {
        setProjectId(event.target.value); setPolicy(null); }}>
        {projects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label></>}
    {policy && <><h4>角色与权限</h4>
      {policy.roles.map((role, index) => <div key={role.id}>
        <label>角色名称<input value={role.name} maxLength={64} onChange={(event) =>
          setPolicy({ ...policy, roles: policy.roles.map((item, i) => i === index
            ? { ...item, name: event.target.value } : item) })} /></label>
        <span> {role.id} </span>
        {(['read', 'write', 'execute', 'approve'] as const).map((permission) => <label key={permission}>
          <input type="checkbox" checked={role.permissions.includes(permission)}
            disabled={permission === 'read'} onChange={(event) => setPolicy({ ...policy,
              roles: policy.roles.map((item, i) => i === index ? { ...item,
                permissions: event.target.checked
                  ? [...item.permissions, permission]
                  : item.permissions.filter((entry) => entry !== permission) } : item) })} />
          {permission}</label>)}
        <button className="secondary compact" disabled={policy.grants.some((grant) => grant.roleId === role.id)}
          onClick={() => setPolicy({ ...policy,
            roles: policy.roles.filter((item) => item.id !== role.id) })}>删除角色</button>
      </div>)}
      <div><label>新角色 ID<input pattern="[a-z][a-z0-9-]{0,31}" value={newRoleId}
        onChange={(event) => setNewRoleId(event.target.value)} /></label>
        <label>名称<input value={newRoleName} onChange={(event) => setNewRoleName(event.target.value)} /></label>
        <button className="secondary compact" disabled={!newRoleId || !newRoleName ||
          policy.roles.some((role) => role.id === newRoleId) || policy.roles.length >= 20}
          onClick={() => { setPolicy({ ...policy, roles: [...policy.roles,
            { id: newRoleId, name: newRoleName, permissions: ['read'] }] });
            setNewRoleId(''); setNewRoleName(''); }}>添加角色</button></div>
      <h4>成员角色</h4>
      {members.map((member) => <label key={member.id}>{member.username}
        <select value={policy.grants.find((item) => item.accountId === member.id)?.roleId || ''}
          onChange={(event) => setPolicy({ ...policy,
            grants: [...policy.grants.filter((item) => item.accountId !== member.id),
              ...(event.target.value ? [{ accountId: member.id, roleId: event.target.value }] : [])] })}>
          <option value="">无权限</option>
          {policy.roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
        </select></label>)}
      <label><input type="checkbox" checked={policy.approvalRequired}
        onChange={(event) => setPolicy({ ...policy, approvalRequired: event.target.checked })} />
        项目配置变更需要第二位账户审批</label>
      <button className="primary compact" disabled={busy} onClick={async () => {
        setBusy(true); setError(''); setMessage('');
        try {
          const query = new URLSearchParams({ vmId, projectId });
          const updated = await api<ProjectPolicyView>(`/access/project-permissions?${query}`,
            'PUT', { roles: policy.roles, grants: policy.grants,
              approvalRequired: policy.approvalRequired });
          setPolicy(updated); setMessage('项目权限已保存');
        } catch (reason) { setError(reason instanceof Error ? reason.message : '保存失败'); }
        finally { setBusy(false); }
      }}>保存项目权限</button>
      <PolicyBundlePanel vmId={vmId} projectId={projectId} onApplied={async () => {
        const query = new URLSearchParams({ vmId, projectId });
        setPolicy(await api<ProjectPolicyView>(`/access/project-permissions?${query}`));
      }} />
      {policy.approvalRequired && <><h4>提交管理员配置变更</h4>
        <p>管理员提交的配置也须由另一位具有审批权限的成员确认。</p>
        <button className="secondary compact" disabled={busy}
          onClick={() => void loadOwnerDocument().catch((reason) =>
            setError(String(reason.message || reason)))}>刷新当前配置与版本</button>
        <label>变更摘要<input minLength={8} maxLength={500} value={ownerSummary}
          onChange={(event) => setOwnerSummary(event.target.value)} /></label>
        <label>拟提交的完整项目配置<textarea rows={12} spellCheck={false}
          value={ownerDocument} onChange={(event) => setOwnerDocument(event.target.value)} /></label>
        <button className="primary compact" disabled={busy || !ownerVersion ||
          ownerScope !== `${vmId}:${projectId}` ||
          ownerSummary.trim().length < 8} onClick={async () => {
            setBusy(true); setError(''); setMessage('');
            try {
              await api('/access/changes', 'POST', { vmId, projectId,
                summary: ownerSummary, project: JSON.parse(ownerDocument),
                expectedVersion: ownerVersion });
              setOwnerSummary(''); setMessage('管理员变更已提交，请由另一成员审阅');
            } catch (reason) { setError(reason instanceof Error ? reason.message : '提交失败'); }
            finally { setBusy(false); }
          }}>提交管理员变更审批</button>
      </>}
    </>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert" className="inline-error">{error}</p>}
  </section>;
}
