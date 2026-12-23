/** 管理会话交接，以及访客使用的只读终端与桌面连接。
 * Manage session handoff and read-only terminal and desktop connections. */
import { useEffect, useRef, useState } from 'react';
import type RFB from '@novnc/novnc';
import { socketPath } from '../../../../packages/contracts/src/socket-client.ts';
import type { SocketServerMessage } from '../../../../packages/contracts/src/contracts/websocket-client.generated.ts';
import { api } from '../controller-session';
import type { TerminalGrantView } from './session';

/** 按授权连接只读终端，卸载时释放终端、观察器和连接。
 * Open a read-only terminal for the grant and dispose of its resources on unmount. */
export function SharedTerminal({ grant, token }: { grant: TerminalGrantView; token: string }) {
  const screen = useRef<HTMLDivElement>(null);
  const [connection, setConnection] = useState('正在连接终端…');
  useEffect(() => {
    let active = true;
    let socket: WebSocket | undefined;
    let terminal: import('@xterm/xterm').Terminal | undefined;
    void import('@xterm/xterm/css/xterm.css');
    // 导入可能在组件卸载后才完成，再次确认挂载状态以免泄漏连接。
    // Recheck the mount after loading xterm so a late import cannot leak a connection.
    void import('@xterm/xterm').then(({ Terminal }) => {
      if (!active || !screen.current) return;
      terminal = new Terminal({ disableStdin: true, cursorBlink: false,
        fontSize: 13, scrollback: 4000, theme: { background: '#26212c', foreground: '#eee6ef' } });
      terminal.open(screen.current);
      const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
      socket = new WebSocket(`${scheme}//${location.host}` + socketPath('terminal-view', { vmId: grant.vmId },
        { token, session: grant.session, project: grant.projectId || undefined }));
      socket.onopen = () => { if (active) setConnection('正在连接终端…'); };
      socket.onmessage = (event) => {
        if (!active) return;
        try {
          const message = JSON.parse(event.data) as SocketServerMessage<'terminal-view'>;
          if (message.type === 'data' && typeof message.data === 'string')
            terminal?.write(message.data);
          if (message.type === 'ready') setConnection('终端视图已连接');
          if (message.type === 'error') setConnection(String(message.data));
          if (message.type === 'exit') setConnection('终端会话已结束');
        } catch { setConnection('终端消息格式错误'); }
      };
      socket.onclose = () => { if (active) setConnection('终端连接已断开'); };
      socket.onerror = () => { if (active) setConnection('无法连接共享终端'); };
    }).catch(() => { if (active) setConnection('无法加载终端查看器'); });
    return () => { active = false; socket?.close(); terminal?.dispose(); };
  }, [grant.id, grant.projectId, grant.terminalId, grant.expiresAt, token]);
  return <section className="system-card" aria-label="只读终端视图"
    data-clipboard-app="terminal" data-clipboard-vm={grant.vmId}>
    <h2>只读终端视图</h2>
    <p role="status">{connection}。输入在服务端被拒绝。</p>
    <div className="xterm-container" ref={screen} />
  </section>;
}

/** 创建交接凭证并显示一次性交接信息。
 * Request and display a session handoff credential. */
export function SessionHandoffManager() {
  const [password, setPassword] = useState('');
  const [handoff, setHandoff] = useState<{ code: string; expiresAt: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!handoff) return;
    const timer = setTimeout(() => setHandoff(null), Math.max(1, handoff.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [handoff?.expiresAt]);
  return <section className="system-card" aria-label="会话交接">
    <h3>会话交接</h3>
    <p>使用当前密码生成两分钟有效的一次性交接码。在另一个本机浏览器会话接收后，当前会话立即失效。</p>
    <form onSubmit={async (event) => {
      event.preventDefault(); setBusy(true); setError('');
      try {
        const result = await api<{ code: string; expiresAt: number }>(
          '/access/handoff', 'POST', { password });
        setPassword(''); setHandoff(result);
      } catch (reason) { setError(reason instanceof Error ? reason.message : '无法生成交接码'); }
      finally { setBusy(false); }
    }}>
      <label>当前账户密码<input type="password" autoComplete="current-password" required
        value={password} onChange={(event) => setPassword(event.target.value)} disabled={busy} /></label>
      <button className="secondary compact" disabled={busy}>生成交接码</button>
    </form>
    {handoff && <p role="status">交接码：<code>{handoff.code}</code>；
      到期 {new Date(handoff.expiresAt).toLocaleTimeString()}
      <button className="secondary compact" disabled={busy} onClick={async () => {
        setBusy(true); setError('');
        try { await api('/access/handoff', 'DELETE'); setHandoff(null); }
        catch (reason) { setError(reason instanceof Error ? reason.message : '无法取消交接码'); }
        finally { setBusy(false); }
      }}>取消交接码</button>
    </p>}
    {error && <p role="alert" className="inline-error">{error}</p>}
  </section>;
}

/** 以只读模式连接指定实例的桌面，组件释放后丢弃迟到的模块加载结果。
 * Connect to the selected desktop in view-only mode and ignore late imports after unmount. */
export function SharedDesktop({ vmId, token }: { vmId: string; token: string }) {
  const screen = useRef<HTMLDivElement>(null);
  const [connection, setConnection] = useState('正在连接桌面…');
  useEffect(() => {
    let alive = true;
    let client: RFB | undefined;
    void import('@novnc/novnc').then(({ default: RFBClient }) => {
      if (!alive || !screen.current) return;
      const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
      client = new RFBClient(screen.current,
        `${scheme}//${location.host}` + socketPath('desktop-view', { vmId }, { token }));
      client.viewOnly = true;
      client.scaleViewport = true;
      client.resizeSession = false;
      client.background = '#201b24';
      client.addEventListener('connect', () => { if (alive) setConnection('只读桌面已连接'); });
      client.addEventListener('disconnect', () => { if (alive) setConnection('桌面连接已断开'); });
    }).catch(() => { if (alive) setConnection('无法加载桌面查看器'); });
    return () => { alive = false; client?.disconnect(); };
  }, [vmId, token]);
  return <section className="system-card" aria-label="只读桌面视图">
    <h2>只读桌面视图</h2>
    <p role="status">{connection}。键盘、鼠标和剪贴板输入在服务端被拒绝。</p>
    <div className="desktop-screen-shell"><div className="desktop-screen" ref={screen} /></div>
  </section>;
}
