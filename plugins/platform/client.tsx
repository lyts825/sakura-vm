/**
 * 模块职责（中文）：“平台扩展适配器”插件的平台进阶能力中心的页面导出入口，使用宿主传入的实例、项目和请求上下文。
 * Module responsibility (English): UI interaction and state presentation for remote, security, disaster-recovery and collaboration capabilities.
 * 详细范围（中文）：内部入口供相邻界面或契约模块使用；职责覆盖远程、安全、灾备与协作能力的界面交互与状态呈现，字段与行为边界由本文件类型、校验分支及清理流程共同定义
 * Detailed scope (English): Internal entry points support adjacent UI/contract modules. The scope covers UI interaction and state presentation for remote, security, disaster-recovery and collaboration capabilities. Types, validation branches and cleanup paths define its data/behavior boundaries
 */
import '../../apps/web/src/features.css';
export { pages } from '../automation/client';
