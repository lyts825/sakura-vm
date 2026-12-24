# Sakura

Sakura 在本机用 [Aponia](https://github.com/lyts825/aponia) 管理进程，用 QEMU 运行独立 Linux 实例。浏览器和 CLI 共用控制器，可以启动实例、连接终端和管理项目。文件、桌面、开发与备份能力可按需启用。

## 安装与启动

有独立运行包时，从 [GitHub Releases](https://github.com/lyts825/sakura-vm/releases) 下载适配平台的版本。核对发布摘要，完整解压，再按包内 README 运行。

源码安装需要 Node.js 22.12 或更新版本、Git 和 Rust stable。Windows 需要本机 C++ 构建工具。Linux 安装 Python 3 和 QEMU，确保 **qemu-system-x86_64**、**qemu-img** 和 **qemu-io** 可执行。

```sh
npm ci
npm run setup
npm run build
npm start
```

Windows 可先运行 **npm run setup:compilers**，再用 **npm run build:base** 构建基础版。完整创作工具另需 CPython 3.12.10、**native/seventh-creation-sandbox/requirements.txt** 中固定的依赖和 Tesseract 5.4.0.20240606。具备这些组件后运行 **npm run setup:creation** 和 **npm run build**。

打开 **http://127.0.0.1:7337**，创建发行版。默认监听回环地址。需要额外能力时，在插件中心启用所需插件并重启服务。

```sh
npm run sakura -- list
npm run sakura -- shell alpine-dev
npm run sakura -- exec alpine-dev -- uname -a
```

把 **alpine-dev** 换成实际实例名。实例磁盘、配置与项目数据默认位于 **.data/**，也可用 **SAKURA_DATA_DIR** 指定。升级到 2.12.24 时先关闭旧服务并备份数据。运行新版安装流程以准备 Aponia 宿主，再一起启用新控制器与工作台。读取 **/api/system** 的客户端使用 **aponia** 字段。

## 开发检查

```sh
npm run typecheck
npm run plugins:check
npm run verify:core
```

控制器位于 **apps/controller/**，浏览器工作台位于 **apps/web/**，共享契约位于 **packages/contracts/**。内置插件位于 **plugins/**。运行 **npm run plugins:schema** 可重建 HTTP 契约，**npm run plugins:contracts:restore** 可恢复固定历史基线。

项目源码使用 [MIT 许可证](LICENSE)。
