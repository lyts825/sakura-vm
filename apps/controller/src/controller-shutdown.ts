/** 服务初始化前安装信号和受管父进程的私有 IPC 入口，并等待同一次关闭。
 * Install process-local signal and launcher IPC handlers before startup; share one shutdown completion. */
import { z } from 'zod';

const shutdownMessage = z.strictObject({ type: z.literal('sakura:shutdown'), version: z.literal(1) });
type ShutdownProcess = Pick<NodeJS.EventEmitter, 'on' | 'off'> & {
  env: NodeJS.ProcessEnv;
  connected?: boolean;
  send?(message: { type: 'sakura:control-ready'; version: 1 }, callback: (error: Error | null) => void): boolean;
  exit(code: number): void;
};

export function installControllerShutdown(stop: () => Promise<void>, control: ShutdownProcess = process) {
  let closing: Promise<void> | undefined;
  const request = () => closing ??= Promise.resolve().then(async () => {
    console.log('Stopping managed virtual machines…');
    try {
      await stop();
    } catch (error) {
      console.error('Shutdown cleanup failed:', error);
      control.exit(1);
      return;
    }
    control.exit(0);
  });
  const receive = (message: unknown) => {
    if (shutdownMessage.safeParse(message).success) void request();
  };
  control.on('SIGINT', request);
  control.on('SIGTERM', request);
  const managed = control.env.SAKURA_LAUNCHER_IPC === '1';
  if (managed && typeof control.send === 'function' && control.connected) {
    control.on('message', receive);
    control.on('disconnect', request);
    try {
      control.send({ type: 'sakura:control-ready', version: 1 }, error => {
        if (error) void request();
      });
    } catch {
      void request();
    }
  } else if (managed && control.connected === false) {
    // The launcher may have already disconnected while this module was loading.
    void request();
  }
  return {
    request,
    get requested() { return closing !== undefined; },
    detach() {
      control.off('SIGINT', request);
      control.off('SIGTERM', request);
      control.off('message', receive);
      control.off('disconnect', request);
    },
  };
}
