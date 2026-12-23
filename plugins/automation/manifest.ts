/**
 * 模块职责（中文）：“自动化与运维”插件清单：资源策略、软件包与开发任务；计划调度由独立插件运行。 声明依赖、服务和界面/路由贡献，供插件解析与准入发布使用。
 * Module responsibility (English): declarations of dependencies, services, admission policy and UI contributions for resource policy, packages and engineering tasks.
 * 详细范围（中文）：公开入口包括 manifest；职责覆盖声明资源策略、软件包与工程任务的依赖、服务、准入策略和界面贡献，字段与行为边界由本文件类型、校验分支及清理流程共同定义
 * Detailed scope (English): Public entry points include manifest. The scope covers declarations of dependencies, services, admission policy and UI contributions for resource policy, packages and engineering tasks. Types, validation branches and cleanup paths define its data/behavior boundaries
 */
import { definePlugin, pin, http } from '../../packages/contracts/src/plugin-protocol.ts';

export const manifest = definePlugin({
  id: 'automation',
  name: '自动化与运维',
  description: '资源策略、软件包与开发任务；计划调度由独立插件运行。',
  category: 'operations',
  requires: [pin('projects')],
  optional: [pin('automation-scheduler'), pin('service-health'), pin('secrets'), pin('containers'), pin('ide')],
  systemDependencies: ["mediaDevices","hostMounts","processInterop","projectTerminals"],
  services: ['suite'],
  contributes: {
    routes: [
      {"id":"legacy.get.feature-suite","method":"GET","path":"/api/feature-suite","policy":{"access":"controller","roles":["owner"],"projectScoped":false,"identity":"host","maintenance":"allow","transport":"json","mutating":false,"session":"required","vmLock":"allow-locked","projectBinding":"none","approval":"none","extensionAuth":"none"},"handler":"route","status":200},
      {"id":"legacy.get.vms.vmId.advanced","method":"GET","path":"/api/vms/{vmId}/advanced","policy":{"access":"controller","roles":["owner"],"projectScoped":true,"identity":"lifecycle","maintenance":"allow","transport":"json","mutating":false,"session":"required","vmLock":"allow-locked","projectBinding":"query","approval":"none","extensionAuth":"none"},"handler":"route","status":200},
      {"id":"legacy.put.vms.vmId.advanced","method":"PUT","path":"/api/vms/{vmId}/advanced","policy":{"access":"controller","roles":["owner"],"projectScoped":true,"identity":"lifecycle","maintenance":"block","transport":"json","mutating":true,"session":"required","vmLock":"require-unlocked","projectBinding":"query","approval":"none","extensionAuth":"none"},"handler":"route","status":200},
      {"id":"legacy.post.vms.vmId.advanced","method":"POST","path":"/api/vms/{vmId}/advanced","policy":{"access":"controller","roles":["owner"],"projectScoped":true,"identity":"lifecycle","maintenance":"block","transport":"json","mutating":true,"session":"required","vmLock":"require-unlocked","projectBinding":"query","approval":"none","extensionAuth":"none"},"handler":"route","status":202},
      {"id":"legacy.get.vms.vmId.packages","method":"GET","path":"/api/vms/{vmId}/packages","policy":{"access":"controller","roles":["owner"],"projectScoped":true,"identity":"fixed-vm","maintenance":"allow","transport":"json","mutating":false,"session":"required","vmLock":"allow-locked","projectBinding":"query","approval":"none","extensionAuth":"none"},"handler":"route","status":200},
      {"id":"legacy.post.vms.vmId.packages","method":"POST","path":"/api/vms/{vmId}/packages","policy":{"access":"controller","roles":["owner"],"projectScoped":true,"identity":"fixed-vm","maintenance":"block","transport":"json","mutating":true,"session":"required","vmLock":"require-unlocked","projectBinding":"query","approval":"none","extensionAuth":"none"},"handler":"route","status":202},
      {"id":"legacy.post.vms.vmId.suspend","method":"POST","path":"/api/vms/{vmId}/suspend","policy":{"access":"controller","roles":["owner"],"projectScoped":false,"identity":"lifecycle","maintenance":"block","transport":"json","mutating":true,"session":"required","vmLock":"require-unlocked","projectBinding":"none","approval":"none","extensionAuth":"none"},"handler":"route","status":200},
      {"id":"legacy.post.vms.vmId.resume","method":"POST","path":"/api/vms/{vmId}/resume","policy":{"access":"controller","roles":["owner"],"projectScoped":false,"identity":"lifecycle","maintenance":"block","transport":"json","mutating":true,"session":"required","vmLock":"require-unlocked","projectBinding":"none","approval":"none","extensionAuth":"none"},"handler":"route","status":200},
    ], managed: ['job-retry', 'jobs', 'schedule', 'event', 'interceptor'],
    http: [
      http('/api/feature-suite', ['GET']),
      http('/api/vms/:vmId/advanced', ['GET', 'PUT', 'POST'], true),
      http('/api/vms/:vmId/packages', ['GET', 'POST'], true),
      http('/api/vms/:vmId/suspend', ['POST']),
      http('/api/vms/:vmId/resume', ['POST']),
    ],
    pages: ['features'],
  },
});
