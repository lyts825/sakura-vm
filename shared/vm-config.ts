import type { VMConfig } from './contracts/vm.ts';

/** 资源表单只提交这些字段。硬件设备由独立面板维护。 */
export function resourceConfig(vm: VMConfig): VMConfig {
  return {
    name: vm.name,
    cpus: vm.cpus,
    memoryMiB: vm.memoryMiB,
    accelerator: vm.accelerator,
    diskGiB: vm.diskGiB,
    storagePoolId: vm.storagePoolId,
    forwards: vm.forwards,
    distro: vm.distro,
    architecture: vm.architecture,
    template: vm.template,
    firmware: vm.firmware,
  };
}
