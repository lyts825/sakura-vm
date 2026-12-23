/**
 * 模块职责：管理实例 SSH 连接、命令、输入和文件传输，操作受实例状态及原运行身份限制。
 * Module purpose: Owns VM SSH connections, commands, input and file transfers under state/original-runtime identity checks.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Duplex } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import { setTimeout as delay } from 'node:timers/promises';
import { Client, type BaseAgent, type ClientCallback, type ExecOptions, type SFTPWrapper } from 'ssh2';
import { AppError } from '../../../packages/contracts/src/errors.ts';
import type { Machines } from './machines.ts';
import { networkRuntime } from './network/index.ts';
import { vmDir } from './paths.ts';
import type { Project } from './project-config.ts';
import { projectNetworkCommand } from './project-network-isolation.ts';
import { vmHostIdentity, vmLiveIdentity, type VmLive } from './vm-reference.ts';
import type { Live } from './vm-state.ts';

const SSH_ATTEMPT_TIMEOUT_MS = 5_000;
const TCG_SSH_ATTEMPT_TIMEOUT_MS = 30_000;
const TCG_EXEC_CONNECT_TIMEOUT_MS = 60_000;

// 每个命令独占连接。只在同一批命令间保留空闲连接，避免反复登录干扰客户机的 SSH 进程核验。
// Each command owns its connection. Only reuse idle clients within one operation to avoid SSH login churn during guest checks.
type CommandSession = {
  host: object; id: string; live: Live; startedAt: string; closed: boolean;
  idle: Map<Client, () => void>;
};
const commandSessions = new AsyncLocalStorage<CommandSession>();
const sessionChanged = () => new AppError('客户机运行身份已改变', 409, 'PROJECT_IDENTITY_HOST_CHANGED');

/** 嵌套核对沿用原批次，退出时断开连接，延迟任务不能再次借用。
 * Nested checks inherit the same scope. Close it on return, including for delayed continuations. */
export async function withVmCommandSession<T>(port: object, id: string, runtime: VmLive, work: () => Promise<T>): Promise<T> {
  const host = vmHostIdentity(port), live = vmLiveIdentity(runtime), current = commandSessions.getStore();
  if (current && !current.closed && current.host === host && current.id === id) {
    if (current.live !== live || current.startedAt !== live.startedAt) throw sessionChanged();
    return work();
  }
  const session: CommandSession = { host, id, live, startedAt: live.startedAt, closed: false, idle: new Map() };
  try { return await commandSessions.run(session, work); }
  finally {
    session.closed = true;
    for (const [client, remove] of session.idle) { remove(); client.end(); }
  }
}

// 所有权或连接状态变化时丢弃空闲连接。命令一旦发出，任何错误都不得触发自动重放。
// Invalidate idle clients on disconnect. Never replay a command after submission.
function releaseClient(session: CommandSession, client: Client) {
  const remove = () => {
    session.idle.delete(client);
    client.off('close', remove).off('end', remove).off('error', remove);
  };
  session.idle.set(client, remove);
  client.once('close', remove).once('end', remove).once('error', remove);
}

/** 运行时资源由实例服务持有。 / The VM service owns all runtime resources. */
export class MachineTransport {
  constructor(private host: Pick<Machines, 'live' | 'requireUnlocked' | 'connect'> & { closing?: boolean }) {}
  // 只在约定期限内重试握手，不能重放客户机命令。
  // Only retry the handshake within the original deadline. Never replay a guest command.
  async connect(id: string, timeout = 10000, signal?: AbortSignal, agentPath?: string | BaseAgent) {
    this.host.requireUnlocked(id);
    const live = this.host.live.get(id);
    if (!live || live.status === 'stopping' || live.status === 'paused')
      throw new AppError(live?.status === 'paused' ? '发行版已暂停，请先恢复' : '请先启动该发行版', 409);
    const deadline = performance.now() + timeout;
    const key = await readFile(join(vmDir(id), 'id_rsa'));
    for (let attempt = 0; ; attempt++) {
      this.host.requireUnlocked(id);
      signal?.throwIfAborted();
      if (this.host.live.get(id) !== live || this.host.live.get(id)?.status === 'stopping')
        throw new AppError('发行版已停止', 409);
      const remaining = deadline - performance.now();
      if (remaining <= 0) throw new Error('SSH connection timed out');
      try {
        // Software emulation can take longer to generate the server greeting or finish key exchange.
        // A reset still retries immediately after backoff, before any command is submitted.
        const attemptTimeout = live.accelerator === 'tcg' ? TCG_SSH_ATTEMPT_TIMEOUT_MS : SSH_ATTEMPT_TIMEOUT_MS;
        return await this.connectOnce(live, key, Math.min(remaining, attemptTimeout), signal, agentPath);
      } catch (error) {
        if (live.accelerator === 'tcg') signal?.throwIfAborted();
        // An interrupted clone rekey may have updated the guest before the host
        // key file. Recover using the pending key without replaying commands.
        if (
          (error as Error).message.includes('authentication') &&
          existsSync(join(vmDir(id), 'identity.json'))
        ) {
          const pending = JSON.parse(await readFile(join(vmDir(id), 'identity.json'), 'utf8'));
          signal?.throwIfAborted();
          if (this.host.live.get(id) !== live || this.host.live.get(id)?.status === 'stopping')
            throw new AppError('发行版已停止', 409);
          return this.connectOnce(
            live,
            Buffer.from(pending.privateText),
            Math.max(1, deadline - performance.now()),
            signal,
            agentPath,
          );
        }
        // QEMU/sshd can refuse or reset an admission during boot or RAM restore.
        // Retry only connection establishment, never commands or authentication
        // rejection, and keep every attempt inside the caller's deadline.
        const wait = 100 * 2 ** attempt;
        const transient = ['ECONNREFUSED', 'ECONNRESET'].includes((error as NodeJS.ErrnoException).code || '') ||
          ['Connection lost before handshake', 'SSH connection timed out', 'Timed out while waiting for handshake']
            .includes((error as Error).message);
        if (
          !transient ||
          attempt >= 3 ||
          deadline - performance.now() <= wait
        )
          throw error;
        await delay(wait, undefined, { signal });
      }
    }
  }
  // 套接字、握手和取消必须绑定到同一次实例运行。
  // Bind the socket, handshake and cancellation to the same VM run.
  async connectOnce(
    live: Live,
    key: Buffer,
    timeout: number,
    signal?: AbortSignal,
    agentPath?: string | BaseAgent,
  ) {
    signal?.throwIfAborted();
    const started = performance.now();
    const transportSignal = AbortSignal.any([...(signal ? [signal] : []),
      ...(live.network ? [live.network.signal] : []), ...(live.abort ? [live.abort.signal] : [])]);
    const socket = await networkRuntime.dial({ owner: 'core:vm-transport', purpose: this.host.closing ? 'vm-shutdown' : 'vm-session',
      ...(live.network ? { vmId: live.network.vmId, generation: live.network.generation } : {}) },
      { host: '127.0.0.1', port: live.sshPort }, transportSignal,
      live.accelerator === 'tcg' ? Math.min(timeout, SSH_ATTEMPT_TIMEOUT_MS) : timeout, !!this.host.closing);
    timeout = Math.max(1, timeout - (performance.now() - started));
    return new Promise<Client>((resolve, reject) => {
      const client = new Client();
      client.once('close', () => socket.destroy());
      const abort = () => client.destroy();
      const timer = setTimeout(() => {
        reject(new Error('SSH connection timed out'));
        client.destroy();
      }, timeout);
      const cleanup = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
      };
      live.clients.add(client);
      signal?.addEventListener('abort', abort, { once: true });
      client.once('ready', () => {
        cleanup();
        resolve(client);
      });
      client.on('error', (error) => {
        cleanup();
        reject(error);
        client.end();
      });
      client.once('close', () => {
        cleanup();
        live.clients.delete(client);
        reject(new Error('SSH connection closed'));
      });
      try {
        client.connect({
          sock: socket,
          username: 'root',
          privateKey: key,
          readyTimeout: timeout,
          keepaliveInterval: 10000,
          keepaliveCountMax: 3,
          ...(agentPath
            ? {
                agent: agentPath,
                agentForward: true,
                // Forwarded task credentials never authenticate the VM's root login.
                ...(typeof agentPath === 'string' ? {} : { authHandler: ['publickey'] }),
              }
            : {}),
        });
        socket.resume();
      } catch (error) {
        cleanup();
        live.clients.delete(client);
        client.destroy();
        socket.destroy();
        reject(error);
      }
    });
  }
  // 每条命令独立收集输出和退出状态。
  // Collect output and exit status separately for each command.
  async exec(
    id: string,
    command: string,
    timeout = 30000,
    signal?: AbortSignal,
    output?: (data: string) => void,
    agentPath?: string | BaseAgent,
  ) {
    return this.execChannel(id, command, timeout, signal, output, agentPath);
  }
  // 输入经有界通道传给客户机，避免出现在进程参数中。
  // Use bounded channel input to keep data out of guest arguments.
  async execInput(
    id: string,
    command: string,
    input: Buffer,
    timeout = 30000,
    signal?: AbortSignal,
    output?: (data: string) => void,
    agentPath?: string | BaseAgent,
  ) {
    if (!Buffer.isBuffer(input) || input.length > 128 * 1024)
      throw new AppError('命令输入超过 128 KiB 或类型无效', 413, 'GUEST_INPUT_INVALID');
    // Capture before connecting so callers cannot change an in-flight payload.
    return this.execChannel(id, command, timeout, signal, output, agentPath, Buffer.from(input));
  }
  // 底层网络会监听建连信号直到套接字关闭。握手完成后分离旧信号，后续取消由各自命令处理。
  // The socket retains its dial signal. Detach the caller after the handshake so later cancellation cannot affect another command.
  private async connectForBatch(id: string, timeout: number, signal: AbortSignal) {
    signal.throwIfAborted();
    const handshake = new AbortController();
    const cancel = () => handshake.abort(signal.reason);
    signal.addEventListener('abort', cancel, { once: true });
    try { return await this.host.connect(id, timeout, handshake.signal); }
    finally { signal.removeEventListener('abort', cancel); }
  }

  // 代理转发总是独立连接。复用前重新核对实例、启动代次和锁，超时或取消仅结束本条命令。
  // Never reuse agent forwarding. Recheck the VM, boot and lock on checkout. Timeout and cancellation affect one command.
  private async execChannel(
    id: string,
    command: string,
    timeout: number,
    signal?: AbortSignal,
    output?: (data: string) => void,
    agentPath?: string | BaseAgent,
    input?: Buffer,
  ) {
    const live = this.host.live.get(id);
    const tcg = live?.accelerator === 'tcg';
    const deadline = tcg ? performance.now() + timeout : undefined;
    const scope = agentPath ? undefined : commandSessions.getStore();
    const session = scope && !scope.closed && scope.host === this.host && scope.id === id ? scope : undefined;
    const available = () => session && !session.closed && session.live === live && live.status === 'running' &&
      live.startedAt === session.startedAt && this.host.live.get(id) === live && !this.host.closing &&
      !live.abort.signal.aborted && !live.network?.signal.aborted;
    let idle: Client | undefined, completedChannel = false;
    if (session) {
      if (!available()) throw sessionChanged();
      this.host.requireUnlocked(id);
      signal?.throwIfAborted();
      for (const [candidate, remove] of session.idle) {
        remove();
        if (session.live.clients.has(candidate)) { idle = candidate; break; }
        candidate.end();
      }
    }
    const connectTimeout = Math.min(timeout, tcg ? TCG_EXEC_CONNECT_TIMEOUT_MS : 10000);
    const client = idle ?? await (signal && session
      ? this.connectForBatch(id, connectTimeout, signal)
      : this.host.connect(id, connectTimeout, signal, agentPath));
    try {
      if (session) {
        if (!available()) throw sessionChanged();
        this.host.requireUnlocked(id);
      }
      const executionTimeout = deadline === undefined ? timeout : Math.ceil(deadline - performance.now());
      if (deadline !== undefined && executionTimeout <= 0)
        throw new AppError('Linux 命令执行超时', 408);
      return await new Promise<{ stdout: string; stderr: string; code: number }>((resolve, reject) => {
        let stdout = '',
          stderr = '',
          size = 0;
        let settled = false;
        const outDecoder = new StringDecoder('utf8'),
          errDecoder = new StringDecoder('utf8');
        // 关闭、超时和取消只能结算一次。
        // Settle close, timeout and cancellation once.
        const finish = (error?: Error, code = -1) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          signal?.removeEventListener('abort', abort);
          client.off('close', closed);
          error
            ? reject(error)
            : resolve({ stdout: stdout + outDecoder.end(), stderr: stderr + errDecoder.end(), code });
        };
        const abort = () => {
          finish(new AppError('Linux 命令已取消', 409));
          client.destroy();
        };
        const closed = () => finish(new Error('SSH connection closed'));
        const timer = setTimeout(() => {
          finish(new AppError('Linux 命令执行超时', 408));
          client.destroy();
        }, executionTimeout);
        signal?.addEventListener('abort', abort, { once: true });
        client.once('close', closed);
        if (signal?.aborted) {
          abort();
          return;
        }
        const completed: ClientCallback = (error, stream) => {
          if (error) {
            finish(error);
            return;
          }
          if (settled) {
            stream.close();
            return;
          }
          // 标准输出与错误输出共用上限，分别保留跨块的 UTF-8 字符。
          // Share the output cap while decoding split UTF-8 sequences independently.
          const collect = (data: Buffer, err = false) => {
            if (settled) return;
            size += data.length;
            if (size > 1024 * 1024) {
              finish(new AppError('输出超过 1 MiB，请使用终端'));
              stream.close();
              return;
            }
            const text = (err ? errDecoder : outDecoder).write(data);
            if (err) stderr += text;
            else stdout += text;
            output?.(text);
          };
          stream.on('data', (data: Buffer) => collect(data));
          stream.stderr.on('data', (data: Buffer) => collect(data, true));
          stream.on('error', (e: Error) => finish(e));
          stream.on('close', (code: number) => {
            completedChannel = !settled && Number.isInteger(code) && code >= 0;
            finish(undefined, code ?? -1);
          });
          if (input !== undefined) {
            try {
              stream.end(input);
            } catch (error) {
              finish(error instanceof Error ? error : new Error('SSH command input failed'));
              stream.close();
            }
          }
        };
        if (agentPath) client.exec(command, { agentForward: true } as ExecOptions, completed);
        else client.exec(command, completed);
      });
    } finally {
      if (completedChannel && session && available() && session.idle.size < 2 && session.live.clients.has(client))
        releaseClient(session, client);
      else client.end();
    }
  }
  // 只有 TCP 转发完成交接后，流才能接管连接的清理责任。
  // Transfer connection cleanup to the TCP stream only after a successful handoff.
  async openGuestTcpStream(
    id: string,
    port: number,
    signal?: AbortSignal,
    project?: Project,
  ): Promise<Duplex> {
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new AppError('客户机端口无效');
    const script = [
      'import socket,sys,threading',
      `sock=socket.create_connection(("127.0.0.1",${port}),5)`,
      'sock.settimeout(None)',
      'def upstream():',
      '  try:',
      '    while True:',
      '      data=sys.stdin.buffer.read1(16384)',
      '      if not data: break',
      '      sock.sendall(data)',
      '  finally:',
      '    try: sock.shutdown(socket.SHUT_WR)',
      '    except OSError: pass',
      'threading.Thread(target=upstream,daemon=True).start()',
      'try:',
      '  while True:',
      '    data=sock.recv(16384)',
      '    if not data: break',
      '    sys.stdout.buffer.write(data)',
      '    sys.stdout.buffer.flush()',
      'finally: sock.close()',
    ].join('\n');
    const payload = Buffer.from(script).toString('base64');
    const relay = `python3 -I -S -u -c "import base64;exec(base64.b64decode('${payload}'))"`;
    const command = project ? projectNetworkCommand(project, `exec ${relay}`) : relay;
    const client = await this.host.connect(id, 10000, signal);
    try {
      const channel = await new Promise<Duplex>((resolve, reject) => {
        let settled = false;
        const finish = (error?: Error, stream?: Duplex) => {
          if (settled) {
            stream?.destroy();
            return;
          }
          settled = true;
          signal?.removeEventListener('abort', abortPending);
          client.off('close', closedPending);
          error ? reject(error) : resolve(stream!);
        };
        const abortPending = () => finish(new AppError('临时隧道连接已取消', 409));
        const closedPending = () => finish(new Error('SSH connection closed'));
        signal?.addEventListener('abort', abortPending, { once: true });
        client.once('close', closedPending);
        if (signal?.aborted) return abortPending();
        client.exec(command, (error, stream) => finish(error || undefined, stream));
      });
      channel.on('error', () => channel.destroy());
      (channel as typeof channel & { stderr?: {
      /**
       * 签名 / Signature: MachineTransport.openGuestTcpStream.resume.
       * 功能：为管理实例 SSH 连接、命令、输入和文件传输声明 resume 的输入与结果契约，所属容器为 MachineTransport.openGuestTcpStream。
       * Purpose: Declares the input/result contract for resume in MachineTransport.openGuestTcpStream. Module responsibility: Owns VM SSH connections, commands, input and file transfers under state/original-runtime identity checks.
       * 输入 / Inputs: 无显式参数；可使用捕获状态 / no explicit parameters; may use captured state.
       * 输出 / Returns: void.
       * 契约：此声明定义调用形状，本身不执行 I/O；业务验证与副作用由实现方执行。
       * Contract: Defines the call shape and performs no I/O itself; the implementation performs domain validation and effects.
       */
      resume(): void } }).stderr?.resume();
      const abort = () => {
        channel.destroy();
        client.destroy();
      };
      signal?.addEventListener('abort', abort, { once: true });
      channel.once('close', () => {
        signal?.removeEventListener('abort', abort);
        client.end();
      });
      if (signal?.aborted) abort();
      return channel;
    } catch (error) {
      client.destroy();
      throw error;
    }
  }
  // 等待文件操作结束并在连接异常时停止接收结果。
  // Await file operations and discard results after a transport error.
  async sftp<T>(
    id: string,
    work: (sftp: SFTPWrapper, transportSignal?: AbortSignal) => Promise<T>,
    signal?: AbortSignal,
  ) {
    const client = await this.host.connect(id, 10000, signal);
    const transport = new AbortController();
    let finish!:
    /**
     * 中文功能：结束原 SFTP 工作的错误/可选结果通道。
     * English: Error/optional-result completion channel for the original SFTP operation.
     * 所属 / Owner: MachineTransport.sftp.finish.
     * 输入 / Inputs: error: unknown; result?: T.
     * 结果 / Result: `void`.
     */
    (error: unknown, result?: T) => void;
    const failed = (error: Error) => {
      transport.abort(error);
      finish(error);
      client.destroy();
    };
    const closed = () => failed(new Error('SFTP connection closed'));
    const abort = () => failed(signal?.reason || new AppError('文件操作已取消', 409));
    try {
      return await new Promise<T>((resolve, reject) => {
        let settled = false;
        finish = (error, result) => {
          if (settled) return;
          settled = true;
          error ? reject(error) : resolve(result as T);
        };
        signal?.addEventListener('abort', abort, { once: true });
        client.once('close', closed);
        client.on('error', failed);
        if (signal?.aborted) {
          abort();
          return;
        }
        client.sftp((error, ftp) => {
          if (error) {
            failed(error);
            return;
          }
          // ssh2 may leave requests queued forever if a finally block submits
          // cleanup after disconnection. Transport failure must settle this
          // operation independently of those request callbacks.
          ftp.on('error', failed);
          ftp.once('close', closed);
          ftp.once('end', closed);
          if (settled) {
            ftp.end();
            return;
          }
          Promise.resolve()
            .then(() => work(ftp, transport.signal))
            .then((result) => finish(undefined, result), failed);
        });
      });
    } finally {
      signal?.removeEventListener('abort', abort);
      client.off('close', closed);
      client.off('error', failed);
      client.end();
    }
  }
}
