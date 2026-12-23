/** 按当前登录身份选择入口，保留主应用使用的三个公开组件。
 * Select an entry point for the current principal and preserve the three app-level exports. */
import { useEffect, useState, type ReactNode } from 'react';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import type { AccessPrincipal } from '../../../packages/contracts/src/access-control';
import type { SessionLockView } from '../../../packages/contracts/src/session-lock';
import { apiResponseError } from '../../../packages/contracts/src/errors';
import { api, controllerSession } from './controller-session';
import { formatDateTime } from './localization';
import { localhostUrl, useAccountMode, usePrincipal, useToken, type SharedVm, type TerminalGrantView, type UserView } from './access/session';
import { PasskeyManager, publicPasskeyRequest, SsoAccountLinks, SsoConfiguration, startSso, type Ceremony, type SsoProvider, type SsoProviders } from './access/Authentication';
import { JitOwnerPanel, JitViewerPanel } from './access/TemporaryAccess';
import { BrowserExtensionManager, MobileCompanionManager } from './access/Devices';
import { SessionHandoffManager, SharedDesktop, SharedTerminal } from './access/SharedSessions';
import { ChangeApprovalPanel, ProjectPermissionSettings, RemoteAuditSettings } from './access/ProjectPermissions';

type AccountStatus = { enabled: boolean; session: SessionLockView };
type ProjectGrantView = { vmId: string; vmName: string; projectId: string; projectName: string;
  roleId: string; permissions: Array<'read' | 'write' | 'execute' | 'approve'>;
  approvalRequired: boolean };

/** 读取控制面登录状态，根据角色显示登录页、共享入口或主工作区。
 * Read the login state and select the sign-in, shared or main workspace view. */
export function AccessBoundary({ children }: { children: ReactNode }) {
  const token = useToken();
  const principal = usePrincipal();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [statusError, setStatusError] = useState('');
  const [username, setUsername] = useState('owner');
  const [password, setPassword] = useState('');
  const [handoffCode, setHandoffCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [ssoProviders, setSsoProviders] = useState<SsoProviders>({ oidc: false, saml: false });

  useEffect(() => {
    const abort = new AbortController();
    const refresh = async () => {
      try {
        const response = await fetch('/api/access/status', { cache: 'no-store', signal: abort.signal });
        // Older mock servers and pre-account versions retain the legacy bootstrap.
        if (response.status === 404) {
          controllerSession.setAccountMode(false);
          setEnabled(false);
          return;
        }
        if (!response.ok) throw new Error('无法读取账户模式');
        const status = await response.json() as AccountStatus;
        if (abort.signal.aborted) return;
        controllerSession.updateSession(status.session);
        controllerSession.setAccountMode(status.enabled);
        setEnabled(status.enabled);
        setStatusError('');
        if (status.enabled && principal && principal.expiresAt <= Date.now())
          controllerSession.clearCredential();
      } catch (reason) {
        if (!abort.signal.aborted)
          setStatusError(reason instanceof Error ? reason.message : '无法连接 Sakura 服务');
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 10_000);
    return () => { abort.abort(); clearInterval(timer); };
  }, [principal]);

  useEffect(() => {
    if (!enabled) return;
    const abort = new AbortController();
    void fetch('/api/access/sso/providers', { cache: 'no-store', signal: abort.signal })
      .then(async (response) => response.ok ? response.json() : null)
      .then((providers) => { if (!abort.signal.aborted && providers) setSsoProviders(providers); })
      .catch(() => {});
    return () => abort.abort();
  }, [enabled, token]);

  if (enabled === null) return <main className="session-lock-screen"><p role="status">
    {statusError || '正在读取账户状态…'}</p></main>;
  if (!enabled) return children;
  if (token && principal?.role === 'owner') return children;
  if (token && principal?.role === 'viewer') return <SharedInventory principal={principal} />;
  if (token && principal?.role === 'member') return <ProjectMemberPortal principal={principal} />;
  return <main className="session-lock-screen">
    <section className="session-lock-panel" aria-labelledby="account-login-title">
      <h1 id="account-login-title">登录 Sakura</h1>
      <p>账户模式已启用。登录后按账户权限访问本机实例。</p>
      <form onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError('');
        try {
          const response = await fetch('/api/access/login', {
            method: 'POST', cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password }),
            signal: AbortSignal.timeout(15_000),
          });
          const result = await response.json();
          if (!response.ok) throw apiResponseError(response.status, result);
          controllerSession.adoptAccount(result.token, result.principal);
          setPassword('');
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : '登录失败');
        } finally { setBusy(false); }
      }}>
        <label>账户名<input autoComplete="username" required maxLength={32} value={username}
          onChange={(event) => setUsername(event.target.value)} disabled={busy} /></label>
        <label>密码<input type="password" autoComplete="current-password" required maxLength={256}
          value={password} onChange={(event) => setPassword(event.target.value)} disabled={busy} /></label>
        <button className="primary" disabled={busy || !username || !password}>
          {busy ? '正在登录…' : '登录'}</button>
      </form>
      <form onSubmit={async (event) => {
        event.preventDefault(); setBusy(true); setError('');
        try {
          const response = await fetch('/api/access/handoff/redeem', {
            method: 'POST', cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code: handoffCode.trim() }),
            signal: AbortSignal.timeout(15_000),
          });
          const login = await response.json();
          if (!response.ok) throw apiResponseError(response.status, login);
          controllerSession.adoptAccount(login.token, login.principal);
          setHandoffCode('');
        } catch (reason) { setError(reason instanceof Error ? reason.message : '会话交接失败'); }
        finally { setBusy(false); }
      }}>
        <label>会话交接码<input autoComplete="off" maxLength={24} value={handoffCode}
          onChange={(event) => setHandoffCode(event.target.value)} disabled={busy} /></label>
        <button className="secondary" disabled={busy || !handoffCode.trim()}>接收会话</button>
      </form>
      {location.hostname === 'localhost' ? <button className="secondary" disabled={busy}
        onClick={async () => {
          setBusy(true); setError('');
          try {
            const begin = await publicPasskeyRequest<Ceremony<PublicKeyCredentialRequestOptionsJSON>>(
              'login/options', {});
            const { startAuthentication } = await import('@simplewebauthn/browser');
            const response = await startAuthentication({ optionsJSON: begin.options });
            const login = await publicPasskeyRequest<{ token: string; principal: AccessPrincipal }>(
              'login/verify', { ceremonyId: begin.ceremonyId, response });
            controllerSession.adoptAccount(login.token, login.principal);
          } catch (reason) { setError(reason instanceof Error ? reason.message : '通行密钥登录失败'); }
          finally { setBusy(false); }
        }}>使用通行密钥登录</button>
        : <p><a href={localhostUrl()}>在 localhost 打开通行密钥登录</a></p>}
      {(Object.keys(ssoProviders) as SsoProvider[]).filter((provider) =>
        ssoProviders[provider]).map((provider) =>
        <button key={provider} className="secondary" disabled={busy}
          onClick={async () => {
            setBusy(true); setError('');
            try {
              const result = await startSso(provider, 'login');
              if ('token' in result) controllerSession.adoptAccount(result.token, result.principal);
            } catch (reason) { setError(reason instanceof Error ? reason.message : '单点登录失败'); }
            finally { setBusy(false); }
          }}>使用 {provider === 'oidc' ? 'OIDC' : 'SAML'} 登录</button>)}
      {error && <p role="alert" className="inline-error">{error}</p>}
      {statusError && <p role="status" className="inline-error">{statusError}</p>}
    </section>
  </main>;
}

/** 列出成员获准访问的项目和待处理变更，切换项目后重新读取配置。
 * List a member’s projects and changes and reload the configuration on selection. */
function ProjectMemberPortal({ principal }: { principal: AccessPrincipal }) {
  const [projects, setProjects] = useState<ProjectGrantView[]>([]);
  const [selected, setSelected] = useState('');
  const [document, setDocument] = useState('');
  const [version, setVersion] = useState('');
  const [summary, setSummary] = useState('');
  const [changeRefresh, setChangeRefresh] = useState(0);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const current = projects.find((item) => `${item.vmId}:${item.projectId}` === selected);
  useEffect(() => {
    const abort = new AbortController();
    const refresh = () => void api<{ projects: ProjectGrantView[] }>(
      '/access/projects', 'GET', undefined, abort.signal).then((result) => {
        setProjects((current) => JSON.stringify(current) === JSON.stringify(result.projects)
          ? current : result.projects);
        setSelected((value) => result.projects.some((item) =>
          `${item.vmId}:${item.projectId}` === value) ? value :
          result.projects.length ? `${result.projects[0].vmId}:${result.projects[0].projectId}` : '');
      }).catch((reason) => { if (!abort.signal.aborted) setError(String(reason.message || reason)); });
    refresh();
    const timer = setInterval(refresh, 15_000);
    return () => { abort.abort(); clearInterval(timer); };
  }, [principal.id]);
  useEffect(() => {
    if (!current) return;
    const abort = new AbortController();
    void api<{ project: unknown; version: string }>(`/vms/${current.vmId}/project?project=${current.projectId}`,
      'GET', undefined, abort.signal)
      .then((result) => { setDocument(JSON.stringify(result.project, null, 2));
        setVersion(result.version); setError(''); })
      .catch((reason) => { if (!abort.signal.aborted) setError(String(reason.message || reason)); });
    return () => abort.abort();
  }, [selected, projects, changeRefresh]);
  return <main className="app-shell"><header className="app-header">
    <h1>Sakura · 项目成员</h1><span>{principal.username}</span>
    <button className="secondary compact" onClick={() => void api('/access/logout', 'POST')
      .finally(() => controllerSession.clearCredential())}>退出登录</button>
  </header><SsoAccountLinks accountId={principal.id} /><section className="system-card" aria-label="授权项目">
    <h2>授权项目</h2>
    {projects.length ? <><label>项目<select value={selected}
      onChange={(event) => { setSelected(event.target.value); setMessage(''); }}>
      {projects.map((item) => <option key={`${item.vmId}:${item.projectId}`}
        value={`${item.vmId}:${item.projectId}`}>{item.vmName} / {item.projectName}</option>)}
    </select></label>
    {current && <><p>角色：{current.roleId} · 权限：{current.permissions.join('、')}</p>
      <label>项目配置<textarea rows={18} spellCheck={false} value={document}
        readOnly={!current.permissions.includes('write')}
        onChange={(event) => setDocument(event.target.value)} /></label>
      {current.approvalRequired && <p>此项目的配置变更须经另一账户批准，再由申请人应用。</p>}
      {current.permissions.includes('write') && current.approvalRequired &&
        <label>变更摘要<input minLength={8} maxLength={500} value={summary}
          onChange={(event) => setSummary(event.target.value)} /></label>}
      {current.permissions.includes('write') && <button className="primary compact"
        disabled={busy || (current.approvalRequired && (summary.trim().length < 8 || !version))}
        onClick={async () => {
          setBusy(true); setError(''); setMessage('');
          try {
            const value = JSON.parse(document);
            if (current.approvalRequired) {
              await api('/access/changes', 'POST', { vmId: current.vmId,
                projectId: current.projectId, summary, project: value, expectedVersion: version });
              setSummary(''); setChangeRefresh((value) => value + 1);
              setMessage('变更已提交，等待第二位账户批准');
            } else {
              await api(`/vms/${current.vmId}/project?project=${current.projectId}`, 'PUT', value);
              setChangeRefresh((value) => value + 1);
              setMessage('项目配置已保存');
            }
          } catch (reason) { setError(reason instanceof Error ? reason.message : '保存失败'); }
          finally { setBusy(false); }
        }}>{current.approvalRequired ? '提交变更审批' : '保存项目配置'}</button>}
      {current.permissions.includes('execute') && <div>
        {(['setup', 'start', 'stop'] as const).map((action) => <button key={action}
          className="secondary compact" disabled={busy} onClick={async () => {
            setBusy(true); setError(''); setMessage('');
            try {
              await api(`/vms/${current.vmId}/project?project=${current.projectId}`, 'POST', { action });
              setMessage(`项目操作 ${action} 已提交`);
            } catch (reason) { setError(reason instanceof Error ? reason.message : '操作失败'); }
            finally { setBusy(false); }
          }}>{action}</button>)}
      </div>}</>}
    </> : <p>目前没有获授权的项目。</p>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert" className="inline-error">{error}</p>}
  </section><ChangeApprovalPanel refreshKey={changeRefresh}
    onApplied={() => setChangeRefresh((value) => value + 1)} />
    <PasskeyManager /><SessionHandoffManager /></main>;
}

/** 为访客列出可见实例和有效终端授权，切换时按所选目标建立只读连接。
 * List a viewer’s VMs and terminal grants and connect to the selected read-only target. */
function SharedInventory({ principal }: { principal: AccessPrincipal }) {
  const [vms, setVms] = useState<SharedVm[]>([]);
  const [desktopAvailable, setDesktopAvailable] = useState(false);
  const [desktopId, setDesktopId] = useState('');
  const [terminalGrants, setTerminalGrants] = useState<TerminalGrantView[]>([]);
  const [openTerminal, setOpenTerminal] = useState('');
  const [error, setError] = useState('');
  const token = useToken();
  useEffect(() => {
    const abort = new AbortController();
    const refresh = () => void Promise.all([
      api<{ vms: SharedVm[]; desktopAvailable: boolean }>(
        '/access/view', 'GET', undefined, abort.signal),
      api<{ grants: TerminalGrantView[] }>(
        '/access/terminal-shares', 'GET', undefined, abort.signal),
    ])
      .then(([result, shared]) => { setVms(result.vms); setDesktopAvailable(result.desktopAvailable);
        setTerminalGrants(shared.grants); setError(''); })
      .catch((reason) => { if (!abort.signal.aborted) setError(String(reason.message || reason)); });
    refresh();
    const timer = setInterval(refresh, 15_000);
    return () => { abort.abort(); clearInterval(timer); };
  }, [principal.id]);
  return <main className="app-shell">
    <header className="app-header"><h1>Sakura · 只读分享</h1>
      <span>{principal.username}</span>
      <button className="secondary compact" onClick={() => void api('/access/logout', 'POST')
        .finally(() => controllerSession.clearCredential())}>退出登录</button>
    </header>
    <SsoAccountLinks accountId={principal.id} />
    <section className="system-card"><h2>已授权实例</h2>
      <p>只能查看所选实例的状态、资源摘要和可用的只读桌面。操作、日志、终端和下载不可访问。</p>
      {error && <p role="alert" className="inline-error">{error}</p>}
      {vms.length ? <ul>{vms.map((vm) => <li key={vm.id}>
        <strong>{vm.name}</strong> · {vm.status} · {vm.distro || 'Alpine'} ·
        {' '}{vm.cpus} CPU / {vm.memoryMiB} MiB / {vm.diskGiB} GiB
        {desktopAvailable && vm.status === 'running' && <button className="secondary compact"
          onClick={() => setDesktopId(vm.id === desktopId ? '' : vm.id)}>
          {vm.id === desktopId ? '关闭桌面视图' : '只读查看桌面'}</button>}
        {vm.status === 'running' && terminalGrants.filter((grant) => grant.vmId === vm.id)
          .map((grant) => <button key={grant.id} className="secondary compact"
            onClick={() => setOpenTerminal(openTerminal === grant.id ? '' : grant.id)}>
            {openTerminal === grant.id ? '关闭终端视图' : '只读查看终端'}
          </button>)}
      </li>)}</ul> : <p>当前没有可查看的实例。</p>}
    </section>
    {desktopId && token && <SharedDesktop vmId={desktopId} token={token} />}
    {terminalGrants.filter((grant) => grant.id === openTerminal).map((grant) =>
      <SharedTerminal key={grant.id} grant={grant} token={token} />)}
    <JitViewerPanel vms={vms} />
    <PasskeyManager />
    <SessionHandoffManager />
  </main>;
}

/** 有登录主体时提供注销入口，注销后清除本地会话。
 * Offer sign-out to authenticated users and clear the local session. */
export function AccountLogoutButton() {
  const principal = usePrincipal();
  if (!principal) return null;
  return <button className="secondary compact" title="退出账户" onClick={() =>
    void api('/access/logout', 'POST').finally(() => controllerSession.clearCredential())}>
    <span className="account-name" title={principal.username}>{principal.username}</span>
    <span className="account-logout-label">退出</span>
  </button>;
}

/** 加载用户和实例清单，组合账户、共享、授权与审计设置。
 * Load users and VMs and compose the account, sharing, permissions and audit panels. */
export function AccessSettings() {
  const accountMode = useAccountMode();
  const principal = usePrincipal();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordConfirm, setNewPasswordConfirm] = useState('');
  const [username, setUsername] = useState('');
  const [viewerPassword, setViewerPassword] = useState('');
  const [days, setDays] = useState(7);
  const [vms, setVms] = useState<SharedVm[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [users, setUsers] = useState<UserView[]>([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = async () => {
    if (!accountMode || principal?.role !== 'owner') return;
    const [accounts, machines] = await Promise.all([
      api<{ users: UserView[] }>('/access/users'), api<SharedVm[]>('/vms'),
    ]);
    setUsers(accounts.users);
    setVms(machines);
  };
  useEffect(() => { void refresh().catch((reason) => setError(String(reason.message || reason))); },
    [accountMode, principal?.id]);
  return <section className="system-card">
    <h3>账户与只读分享</h3>
    {!accountMode ? <>
      <p>启用后，原本机共享凭证立即失效；管理员以 owner 账户登录。只读账户仅能查看指定实例摘要。</p>
      <form onSubmit={async (event) => {
        event.preventDefault(); setError(''); setMessage('');
        if (password !== confirm) { setError('两次密码不一致'); return; }
        setBusy(true);
        try {
          await api('/access/enable', 'POST', { password });
          setPassword(''); setConfirm('');
          controllerSession.setAccountMode(true);
        } catch (reason) { setError(reason instanceof Error ? reason.message : '启用失败'); }
        finally { setBusy(false); }
      }}>
        <label>管理员密码<input type="password" minLength={12} maxLength={256} required
          autoComplete="new-password" value={password} disabled={busy}
          onChange={(event) => setPassword(event.target.value)} /></label>
        <label>重复密码<input type="password" minLength={12} maxLength={256} required
          autoComplete="new-password" value={confirm} disabled={busy}
          onChange={(event) => setConfirm(event.target.value)} /></label>
        <button className="primary compact" disabled={busy}>启用账户模式</button>
      </form>
    </> : <>
      <p>当前已启用账户模式。只读账户有独立密码和有效期，访问范围限定为选定实例。</p>
      <form onSubmit={async (event) => {
        event.preventDefault(); setError(''); setMessage(''); setBusy(true);
        try {
          await api('/access/users', 'POST', { username, password: viewerPassword,
            vmIds: selected, expiresAt: Date.now() + days * 86400_000 });
          setUsername(''); setViewerPassword(''); setSelected([]);
          setMessage('只读账户已创建'); await refresh();
        } catch (reason) { setError(reason instanceof Error ? reason.message : '创建失败'); }
        finally { setBusy(false); }
      }}>
        <label>账户名<input value={username} required pattern="[a-z][a-z0-9_-]{2,31}"
          onChange={(event) => setUsername(event.target.value)} disabled={busy} /></label>
        <label>独立密码<input type="password" minLength={12} maxLength={256} required
          autoComplete="new-password" value={viewerPassword}
          onChange={(event) => setViewerPassword(event.target.value)} disabled={busy} /></label>
        <label>有效天数<input type="number" min={1} max={30} value={days} disabled={busy}
          onChange={(event) => setDays(Number(event.target.value))} /></label>
        <fieldset><legend>可查看的实例</legend>
          {vms.map((vm) => <label key={vm.id}><input type="checkbox" checked={selected.includes(vm.id)}
            onChange={(event) => setSelected(event.target.checked
              ? [...selected, vm.id] : selected.filter((id) => id !== vm.id))} />{vm.name}</label>)}
        </fieldset>
        <button className="primary compact" disabled={busy || !selected.length}>创建只读账户</button>
      </form>
      <ul>{users.filter((item) => item.role === 'viewer').map((item) => <li key={item.id}>
        {item.username} · {item.vmIds.length} 台实例 · 到期 {formatDateTime(new Date(item.expiresAt || 0))}
        <button className="secondary compact" disabled={busy} onClick={async () => {
          setBusy(true); setError('');
          try { await api('/access/users/' + item.id, 'DELETE'); await refresh(); }
          catch (reason) { setError(reason instanceof Error ? reason.message : '撤销失败'); }
          finally { setBusy(false); }
        }}>撤销</button>
      </li>)}</ul>
      <ProjectPermissionSettings users={users} vms={vms} refresh={refresh} />
      <ChangeApprovalPanel />
      <RemoteAuditSettings />
      <JitOwnerPanel users={users} vms={vms} />
      <BrowserExtensionManager />
      <MobileCompanionManager vms={vms} />
      {principal?.role === 'owner' && <><SsoConfiguration users={users} />
        <SsoAccountLinks accountId={principal.id} /></>}
      <h4>更换管理员密码</h4>
      <p>更换后所有账户会话立即失效，需要用新密码重新登录。</p>
      <form onSubmit={async (event) => {
        event.preventDefault(); setError(''); setMessage('');
        if (newPassword !== newPasswordConfirm) { setError('两次新密码不一致'); return; }
        setBusy(true);
        try {
          await api('/access/password', 'POST', { password: oldPassword, newPassword });
          setOldPassword(''); setNewPassword(''); setNewPasswordConfirm('');
          controllerSession.clearCredential();
        } catch (reason) { setError(reason instanceof Error ? reason.message : '更换密码失败'); }
        finally { setBusy(false); }
      }}>
        <label>当前密码<input type="password" autoComplete="current-password" required
          value={oldPassword} onChange={(event) => setOldPassword(event.target.value)} disabled={busy} /></label>
        <label>新密码<input type="password" autoComplete="new-password" required minLength={12} maxLength={256}
          value={newPassword} onChange={(event) => setNewPassword(event.target.value)} disabled={busy} /></label>
        <label>重复新密码<input type="password" autoComplete="new-password" required minLength={12} maxLength={256}
          value={newPasswordConfirm} onChange={(event) => setNewPasswordConfirm(event.target.value)}
          disabled={busy} /></label>
        <button className="secondary compact" disabled={busy}>更换密码</button>
      </form>
      <PasskeyManager />
      <SessionHandoffManager />
    </>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert" className="inline-error">{error}</p>}
  </section>;
}
