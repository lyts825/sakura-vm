/** 登录与账户绑定共用通行密钥和单点登录流程。
 * Passkey and single sign-on flows for sign-in and account linking. */
import { useEffect, useState } from 'react';
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';
import type { AccessPrincipal } from '../../../../packages/contracts/src/access-control';
import { apiResponseError } from '../../../../packages/contracts/src/errors';
import { api } from '../controller-session';
import { formatDateTime } from '../localization';
import { localhostUrl, usePrincipal, type UserView } from './session';

type PasskeyView = { id: string; name: string; createdAt: string; lastUsedAt?: string };
export type SsoProvider = 'oidc' | 'saml';
export type SsoProviders = Record<SsoProvider, boolean>;
type SsoBinding = { id: string; provider: SsoProvider; accountId: string;
  issuer: string; subject: string; createdAt: string };
type SsoView = { oidc?: { issuer: string; clientId: string;
  authMethod: 'client_secret_basic' | 'client_secret_post' | 'none'; hasSecret: boolean };
  saml?: { issuer: string; entryPoint: string; fingerprints: string[] };
  callbackUrl: string; samlCallbackUrl: string; serviceProviderId: string;
  bindings: SsoBinding[] };
export type Ceremony<T> = { ceremonyId: string; options: T };

/** 登录前向通行密钥接口发送请求，解析失败时保留服务端错误。
 * Send a passkey request before sign-in and surface the server error on failure. */
export async function publicPasskeyRequest<T>(path: string, input: unknown) {
  const response = await fetch('/api/access/passkeys/' + path, {
    method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input), signal: AbortSignal.timeout(60_000),
  });
  const result = await response.json();
  if (!response.ok) throw apiResponseError(response.status, result);
  return result as T;
}

/** 先打开登录窗口，再为登录或绑定发起握手。关闭、超时或收到匹配的回复后释放监听器。
 * Open a popup before starting sign-in or linking. Release listeners on close, timeout or a matching reply. */
export async function startSso(provider: SsoProvider, mode: 'login' | 'link') {
  const popup = window.open('', '_blank', 'popup,width=640,height=720');
  if (!popup) throw new Error('浏览器阻止了登录窗口，请允许弹出窗口后重试');
  try {
    popup.document.title = 'Sakura 单点登录';
    popup.document.body.textContent = '正在连接身份提供商…';
    const input = { provider, mode, origin: location.origin };
    let begin: { redirect: string; state: string };
    if (mode === 'link') begin = await api('/access/sso/start', 'POST', input);
    else {
      const response = await fetch('/api/access/sso/start', {
        method: 'POST', cache: 'no-store',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
        signal: AbortSignal.timeout(20_000),
      });
      const data = await response.json();
      if (!response.ok) throw apiResponseError(response.status, data);
      begin = data;
    }
    if (new URL(begin.redirect).protocol !== 'https:')
      throw new Error('身份提供商登录地址必须使用 HTTPS');
    return await new Promise<{ token: string; principal: AccessPrincipal } | { linked: true }>(
      (resolve, reject) => {
        let settled = false;
        const finish = (error?: Error, value?: { token: string; principal: AccessPrincipal } |
          { linked: true }) => {
          if (settled) return;
          settled = true;
          window.removeEventListener('message', onMessage);
          clearInterval(closed);
          clearTimeout(timeout);
          try { popup.close(); } catch {}
          error ? reject(error) : resolve(value!);
        };
        // 登录需要凭证和主体，绑定需要服务端确认。只认相同弹窗、来源、类型和 state 的回复。
        // Match the popup, origin, type and state. Login needs a principal and token, linking needs confirmation.
        const onMessage = (event: MessageEvent) => {
          if (event.source !== popup || event.origin !== `http://localhost:${location.port}` ||
              event.data?.type !== 'sakura-sso' || event.data.state !== begin.state) return;
          if (event.data.error) finish(new Error(String(event.data.error)));
          else if (mode === 'login' && typeof event.data.result?.token === 'string' &&
              event.data.result?.principal) finish(undefined, event.data.result);
          else if (mode === 'link' && event.data.result?.linked === true)
            finish(undefined, { linked: true });
          else finish(new Error('身份提供商返回了无效结果'));
        };
        window.addEventListener('message', onMessage);
        const closed = setInterval(() => { if (popup.closed) finish(new Error('登录窗口已关闭')); }, 1000);
        const timeout = setTimeout(() => finish(new Error('单点登录已超时')), 5 * 60_000);
        try { popup.location.assign(begin.redirect); }
        catch (reason) { finish(reason instanceof Error ? reason : new Error('无法打开身份提供商')); }
      });
  } catch (error) {
    try { popup.close(); } catch {}
    throw error;
  }
}

/** 加载当前账户的通行密钥，注册新密钥或删除选中的密钥。
 * Load, register and remove passkeys for the current account. */
export function PasskeyManager() {
  const principal = usePrincipal();
  const [keys, setKeys] = useState<PasskeyView[]>([]);
  const [name, setName] = useState('此设备');
  const [platformOnly, setPlatformOnly] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const refresh = async () => setKeys((await api<{ passkeys: PasskeyView[] }>(
    '/access/passkeys')).passkeys);
  useEffect(() => { void refresh().catch((reason) => setError(String(reason.message || reason))); },
    [principal?.id]);
  return <section className="system-card" aria-label="通行密钥管理">
    <h3>通行密钥</h3>
    <p>每个账户最多登记 10 把通行密钥。登记和撤销需要当前账户密码。</p>
    {location.hostname === 'localhost' ? <form onSubmit={async (event) => {
      event.preventDefault(); setBusy(true); setError(''); setMessage('');
      try {
        const begin = await api<Ceremony<PublicKeyCredentialCreationOptionsJSON>>(
          '/access/passkeys/register/options', 'POST', { name, password, platformOnly });
        const { startRegistration } = await import('@simplewebauthn/browser');
        const response = await startRegistration({ optionsJSON: begin.options });
        await api('/access/passkeys/register/verify', 'POST',
          { ceremonyId: begin.ceremonyId, response });
        setPassword(''); setMessage('通行密钥已登记'); await refresh();
      } catch (reason) { setError(reason instanceof Error ? reason.message : '登记失败'); }
      finally { setBusy(false); }
    }}>
      <label>通行密钥名称<input value={name} maxLength={64} required disabled={busy}
        onChange={(event) => setName(event.target.value)} /></label>
      <label>当前账户密码<input type="password" autoComplete="current-password" required
        value={password} disabled={busy} onChange={(event) => setPassword(event.target.value)} /></label>
      <label><input type="checkbox" checked={platformOnly} disabled={busy}
        onChange={(event) => setPlatformOnly(event.target.checked)} />
        仅使用本机平台认证器（Windows Hello 等）</label>
      <button className="secondary compact" disabled={busy || keys.length >= 10}>登记通行密钥</button>
    </form> : <p><a href={localhostUrl()}>在 localhost 打开以登记通行密钥</a></p>}
    <ul>{keys.map((key) => <li key={key.id}>
      {key.name} · 登记于 {formatDateTime(new Date(key.createdAt))}
      {key.lastUsedAt && ` · 最近使用 ${formatDateTime(new Date(key.lastUsedAt))}`}
      <button className="secondary compact" disabled={busy || !password} onClick={async () => {
        setBusy(true); setError(''); setMessage('');
        try {
          await api('/access/passkeys/' + key.id, 'DELETE', { password });
          setPassword(''); setMessage('通行密钥已撤销'); await refresh();
        } catch (reason) { setError(reason instanceof Error ? reason.message : '撤销失败'); }
        finally { setBusy(false); }
      }}>撤销</button>
    </li>)}</ul>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert" className="inline-error">{error}</p>}
  </section>;
}

/** 显示当前账户的单点登录绑定，支持重新绑定或解除。
 * Display, replace or remove the current account’s SSO links. */
export function SsoAccountLinks({ accountId }: { accountId: string }) {
  const [view, setView] = useState<SsoView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const refresh = async () => setView(await api<SsoView>('/access/sso'));
  useEffect(() => { void refresh().catch((reason) => setError(String(reason.message || reason))); },
    [accountId]);
  if (!view) return null;
  const bindings = view.bindings.filter((item) => item.accountId === accountId);
  return <section className="system-card" aria-label="单点登录身份">
    <h3>单点登录身份</h3>
    <p>先使用当前账户绑定外部身份，之后即可在登录页使用该提供商登录。</p>
    {(['oidc', 'saml'] as const).filter((provider) => !!view[provider]).map((provider) => {
      const binding = bindings.find((item) => item.provider === provider);
      return <div key={provider}>
        <strong>{provider === 'oidc' ? 'OIDC' : 'SAML'}</strong>
        {binding ? <p>已绑定：{binding.subject} · {binding.issuer}</p> : <p>尚未绑定</p>}
        <button className="secondary compact" disabled={busy} onClick={async () => {
          setBusy(true); setError(''); setMessage('');
          try { await startSso(provider, 'link'); await refresh(); setMessage('外部身份已绑定'); }
          catch (reason) { setError(reason instanceof Error ? reason.message : '绑定失败'); }
          finally { setBusy(false); }
        }}>{binding ? '重新绑定' : '绑定身份'}</button>
        {binding && <button className="secondary compact" disabled={busy} onClick={async () => {
          setBusy(true); setError(''); setMessage('');
          try { await api(`/access/sso/link/${provider}`, 'DELETE');
            await refresh(); setMessage('已解除绑定，关联登录会话已撤销'); }
          catch (reason) { setError(reason instanceof Error ? reason.message : '解除绑定失败'); }
          finally { setBusy(false); }
        }}>解除绑定</button>}
      </div>;
    })}
    {!view.oidc && !view.saml && <p>管理员尚未配置身份提供商。</p>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert" className="inline-error">{error}</p>}
  </section>;
}

/** 编辑 OIDC 和 SAML 提供方设置，并显示账户绑定信息。
 * Edit OIDC and SAML providers and show account bindings. */
export function SsoConfiguration({ users }: { users: UserView[] }) {
  const [view, setView] = useState<SsoView | null>(null);
  const [issuer, setIssuer] = useState('');
  const [clientId, setClientId] = useState('');
  const [authMethod, setAuthMethod] = useState<'client_secret_basic' |
    'client_secret_post' | 'none'>('client_secret_basic');
  const [secret, setSecret] = useState('');
  const [metadataXml, setMetadataXml] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const refresh = async () => {
    const next = await api<SsoView>('/access/sso');
    setView(next);
    if (next.oidc) {
      setIssuer(next.oidc.issuer); setClientId(next.oidc.clientId);
      setAuthMethod(next.oidc.authMethod);
    }
  };
  useEffect(() => { void refresh().catch((reason) => setError(String(reason.message || reason))); }, []);
  if (!view) return null;
  return <section className="system-card" aria-label="单点登录配置">
    <h3>OIDC 与 SAML 单点登录</h3>
    <p>为本机账户绑定外部身份。提供商配置变更会解除该提供商的所有账户绑定并撤销其登录会话。</p>
    <p>OIDC 回调：<code>{view.callbackUrl}</code></p>
    <p>SAML 服务提供商 ID：<code>{view.serviceProviderId}</code>；ACS：
      <code>{view.samlCallbackUrl}</code></p>
    <form onSubmit={async (event) => {
      event.preventDefault(); setBusy(true); setError(''); setMessage('');
      try {
        await api('/access/sso/oidc', 'PUT', { issuer, clientId, authMethod,
          ...(authMethod !== 'none' ? { clientSecret: secret } : {}) });
        setSecret(''); await refresh(); setMessage('OIDC 已配置，请在下方绑定账户身份');
      } catch (reason) { setError(reason instanceof Error ? reason.message : 'OIDC 配置失败'); }
      finally { setBusy(false); }
    }}>
      <h4>OIDC</h4>
      <label>Issuer URL<input type="url" required value={issuer} disabled={busy}
        placeholder="https://id.example.com/" onChange={(event) => setIssuer(event.target.value)} /></label>
      <label>Client ID<input required value={clientId} disabled={busy}
        onChange={(event) => setClientId(event.target.value)} /></label>
      <label>Token 认证方式<select value={authMethod} disabled={busy}
        onChange={(event) => setAuthMethod(event.target.value as typeof authMethod)}>
        <option value="client_secret_basic">Client Secret Basic</option>
        <option value="client_secret_post">Client Secret Post</option>
        <option value="none">Public Client</option>
      </select></label>
      {authMethod !== 'none' && <label>Client Secret<input type="password" required value={secret}
        autoComplete="off" disabled={busy} onChange={(event) => setSecret(event.target.value)} /></label>}
      <button className="primary compact" disabled={busy || !issuer || !clientId ||
        (authMethod !== 'none' && !secret)}>保存 OIDC 配置</button>
      {view.oidc && <button type="button" className="secondary compact" disabled={busy}
        onClick={async () => {
          setBusy(true); setError(''); setMessage('');
          try { await api('/access/sso/oidc', 'DELETE'); await refresh();
            setMessage('OIDC 已停用'); }
          catch (reason) { setError(reason instanceof Error ? reason.message : '停用失败'); }
          finally { setBusy(false); }
        }}>停用 OIDC</button>}
    </form>
    <form onSubmit={async (event) => {
      event.preventDefault(); setBusy(true); setError(''); setMessage('');
      try { await api('/access/sso/saml', 'PUT', { metadataXml });
        setMetadataXml(''); await refresh(); setMessage('SAML 已配置，请在下方绑定账户身份'); }
      catch (reason) { setError(reason instanceof Error ? reason.message : 'SAML 配置失败'); }
      finally { setBusy(false); }
    }}>
      <h4>SAML 2.0</h4>
      {view.saml && <p>当前 IdP：{view.saml.issuer} · 签名证书指纹：
        {view.saml.fingerprints.join('、')}</p>}
      <label>IdP 元数据 XML<textarea required rows={8} value={metadataXml} disabled={busy}
        onChange={(event) => setMetadataXml(event.target.value)} /></label>
      <button className="primary compact" disabled={busy || !metadataXml.trim()}>保存 SAML 配置</button>
      {view.saml && <button type="button" className="secondary compact" disabled={busy}
        onClick={async () => {
          setBusy(true); setError(''); setMessage('');
          try { await api('/access/sso/saml', 'DELETE'); await refresh();
            setMessage('SAML 已停用'); }
          catch (reason) { setError(reason instanceof Error ? reason.message : '停用失败'); }
          finally { setBusy(false); }
        }}>停用 SAML</button>}
    </form>
    {view.bindings.length > 0 && <><h4>已绑定账户</h4><ul>
      {view.bindings.map((binding) => <li key={binding.id}>
        {users.find((user) => user.id === binding.accountId)?.username || '已删除账户'} ·
        {' '}{binding.provider.toUpperCase()} · {binding.subject}
      </li>)}
    </ul></>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert" className="inline-error">{error}</p>}
  </section>;
}
