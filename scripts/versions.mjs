/** 安装与发行脚本共用的固定上游版本、下载 URL 和完整性摘要，避免各入口准备不同运行时。
 * Share pinned upstream versions, download URLs and integrity hashes across installation/release tools to keep runtime preparation consistent. */
export const APONIA_REPOSITORY = 'https://github.com/lyts825/aponia.git';
export const APONIA_COMMIT = '359433d61ab9de5493603a5495d3dda33e928ee6';
export const QEMU_URL = 'https://qemu.weilnetz.de/w64/2026/qemu-w64-setup-20260811.exe';
export const QEMU_SHA512 =
  '5bcf9eed634e8575a37b74f445af41a2fe4106da512d0c30c368301d4c105037fdfab40a5287367a28a957624cddebbc8c07e16c88ab6634f554cdf3d16bf543';
export const ALPINE_URL =
  'https://dl-cdn.alpinelinux.org/alpine/v3.23/releases/cloud/nocloud_alpine-3.23.4-x86_64-bios-tiny-r0.qcow2';
export const ALPINE_SHA512 =
  'd893833178d583b557a98d8097df235290172447f13a18b5060b67705bd77b2e23105c9689a505948589aea9f3a70cb18461b9df03a00103b91567a4ed869c28';
