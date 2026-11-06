/** 安装与服务端共用的 QEMU 工具查找接口。 / Shared QEMU tool lookup for setup and the host service. */
type QemuTool = 'qemu-system-x86_64' | 'qemu-system-aarch64' | 'qemu-img' | 'qemu-io';
export function isQemuExecutable(path: string): boolean;
export function qemuToolPath(root: string, tool: QemuTool): string;
export function qemuToolsIssue(root: string, options?: { requireIo?: boolean }): string | null;
