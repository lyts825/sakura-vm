# Sakura

Sakura 是一个本地 Linux 工作空间。它用 QEMU 运行独立的 Linux 实例，用 [PosixLoom](https://github.com/lyts825/posixloom) 管理命令、会话和宿主进程。浏览器与 CLI 共用本机服务，可从终端开始，再按需启用文件、图形桌面、项目开发、备份和交付工作台。

[快速启动](#快速启动) · [GitHub Releases](https://github.com/lyts825/sakura-vm/releases) · [文档索引](docs/README.md) · [更新记录](CHANGELOG.md)

> 演示视频外链待补充。将展示创建发行版、连接终端和启用项目工作区。

## 快速启动

有独立运行包时，从 [GitHub Releases](https://github.com/lyts825/sakura-vm/releases) 选择匹配宿主平台和架构的版本，按包内说明解压、校验并启动。已有安装可参考[自更新指南](docs/self-update.md)。

### Windows x64

安装 Node.js 22.12+、Git、Rust stable 和 MSVC C++ 构建工具。将源码检出到本机实际目录，在项目根目录运行。

```powershell
npm ci
npm run setup
npm run setup:compilers
npm run build:base
npm start
```

`setup` 准备固定版本的 PosixLoom、便携 QEMU 和基础镜像。Sakura 优先使用可用的 WHPX，自动模式也可使用 TCG 软件模拟。Windows 完整创作工具与发行包需要[固定构建环境](native/seventh-creation-sandbox/README.md)，准备完成后运行 `npm run build`。

### Linux

安装 Node.js 22.12+、Git、Rust、Python 3 和 QEMU。Debian 或 Ubuntu 可通过发行版软件包安装 `qemu-system-x86` 与 `qemu-utils`。

```sh
npm ci
npm run setup
npm run build
npm start
```

打开 `http://127.0.0.1:7337`，选择「创建发行版」。实例启动后可连接终端。Alpine、Debian 和 Ubuntu 的镜像选择及项目工作区用法见[开发工作区指南](docs/development-workspaces.md)。已有项目目录和数据的用户可先核对[目录迁移说明](docs/project-directory-migration.md)。

## 基础版与插件

基础版提供实例启停、持久磁盘、终端、启动日志、资源配置和插件管理。默认插件选择为空。在插件中心启用 `essentials`、`developer`、`operations` 或单独的插件，按提示重启服务。启停规则和接口版本见[插件架构](docs/plugin-architecture.md)。

浏览器和 CLI 可在同一服务运行期间同时使用。

```sh
npm run sakura -- list
npm run sakura -- shell alpine-dev
npm run sakura -- exec alpine-dev -- uname -a
```

把 `alpine-dev` 替换为实例名。CLI 会按需启动实例，项目执行参数见[命令执行指南](docs/project-execution.md)。

## 架构

`浏览器 / CLI → 本机 HTTP 与 WebSocket → Sakura 控制器 → PosixLoom → QEMU → Linux`

| 路径 | 职责 |
| --- | --- |
| `apps/web/` | 主工作台和单应用窗口的 React 界面 |
| `apps/controller/src/`、`packages/contracts/src/` | 控制器、生命周期、插件宿主与共享契约 |
| `plugins/` | 内置插件及整合包，按需激活 |
| `native/`、`apps/browser-extension/` | 原生辅助程序和浏览器扩展 |
| `scripts/` | 安装、生成、构建、打包与 CLI 入口 |

SSH 和默认端口转发在本机回环地址监听。项目数据默认保存在 `.data/`，可设置 `SAKURA_DATA_DIR`。备份或迁移时保留基础镜像和增量磁盘的引用关系。[架构与依赖边界](docs/architecture.md) · [开发工作台与数据迁移](docs/development-workbench.md)

## 开发与文档

```sh
npm run typecheck
npm run plugins:check
npm run verify:core
```

- [源码维护与契约生成](docs/development-guide.md)
- [插件开发协议](docs/plugin-protocol.md)与 [HTTP 接口](docs/http-request-contracts.md)
- [Linux 图形桌面](docs/linux-desktop.md)与 [WSL 后端](docs/wsl-backend.md)
- [账户、共享与审计](docs/access-control.md)和[备份恢复](docs/backup-file-recovery.md)
- [完整文档索引](docs/README.md)

Sakura 源码采用 [MIT 许可证](LICENSE)。运行时、镜像与字体沿用各组件许可证，字体来源见[字体说明](apps/web/src/assets/fonts/README.md)。
