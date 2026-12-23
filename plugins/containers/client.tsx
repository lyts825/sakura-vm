/**
 * 模块职责（中文）：“容器工作台”插件的Docker/Compose/Dev Container 管理与模板工作台，使用宿主传入的实例、项目和请求上下文。
 * Module responsibility (English): UI interaction and state presentation for containers, Compose and development containers.
 * 详细范围（中文）：公开入口包括 ContainersPanel, tabs；职责覆盖容器、Compose 与开发容器的界面交互与状态呈现，字段与行为边界由本文件类型、校验分支及清理流程共同定义
 * Detailed scope (English): Public entry points include ContainersPanel, tabs. The scope covers UI interaction and state presentation for containers, Compose and development containers. Types, validation branches and cleanup paths define its data/behavior boundaries
 */
import { Download, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import type { OperationResponse } from '../../packages/contracts/src/contracts/api-client.generated.ts';
import '../../apps/web/src/development.css';
import type { FeatureProps } from '../../apps/web/src/feature-shared';
import { Feedback, JobLog, useAction, useRemote } from '../../apps/web/src/feature-shared';
import '../../apps/web/src/features.css';
import { stopped } from '../../apps/web/src/guest-state';

type ContainersResponse = OperationResponse<'containers.legacy.get.vms.vmId.containers'>;
type ContainersView = Extract<ContainersResponse, { supported: boolean }>;
type TemplateMetadata = Extract<ContainersResponse, { reference: string }>;
type TemplateInfo = TemplateMetadata & { projectId: string };

/**
 * 中文：呈现容器、Compose 与开发容器的界面交互与状态呈现中的 ContainersPanel 界面，订阅 /vms/{vm.id}/containers、/vms/{vm.id}/containers?logs={encodeURIComponent(logs)}，组合 RefreshCw、Download，将表单输入和用户动作绑定到当前传入上下文；错误与在途状态由本组件调用的反馈入口显示
 * English: Render the ContainersPanel surface for UI interaction and state presentation for containers, Compose and development containers, subscribing to /vms/{vm.id}/containers, /vms/{vm.id}/containers?logs={encodeURIComponent(logs)} and composing RefreshCw, Download. Bind form input/user actions to the supplied context; the invoked feedback surface displays errors/in-flight state
 * 中文：输入：{ vm, request, projectId } 提供 vm（vm 状态）、request（带身份和权限作用域的传输能力）、projectId（当前项目标识） 上下文字段
 * English: Inputs: { vm, request, projectId } provides context fields vm (vm state), request (transport capability bound to identity/authority scope), projectId (current project identifier)
 */
export function ContainersPanel({ vm, request, projectId }: FeatureProps) {
  const remote = useRemote<ContainersView>(request, `/vms/${vm.id}/containers`, vm.status === 'running', 8000),
    action = useAction();
  const view = remote.data;
  const details = view && 'devcontainer' in view ? view : null;
  const devcontainer = details?.devcontainer;
  const available = view && 'available' in view ? view.available : false;
  const privateNetwork = view && 'privateNetwork' in view ? view.privateNetwork : false;
  const runtime = view && 'runtime' in view ? view.runtime : undefined;
  const error = view && 'error' in view ? view.error : undefined;
  const devcontainerError = devcontainer && 'error' in devcontainer ? devcontainer.error : undefined;
  const version = view && 'version' in view ? view.version : undefined;
  const compose = view && 'compose' in view ? view.compose : undefined;
  const devcontainerVersion = devcontainer && 'version' in devcontainer ? devcontainer.version : undefined;
  const [image, setImage] = useState(''),
    [file, setFile] = useState('compose.yaml'),
    [dockerfile, setDockerfile] = useState('Dockerfile'),
    [templateId, setTemplateId] = useState('javascript-node'),
    [templateInfo, setTemplateInfo] = useState<TemplateInfo | null>(null),
    [templateVariant, setTemplateVariant] = useState(''),
    [templateOmit, setTemplateOmit] = useState<string[]>([]),
    [logs, setLogs] = useState('');
  const output = useRemote<Extract<ContainersResponse, { log: string }>>(
    request,
    `/vms/${vm.id}/containers?logs=${encodeURIComponent(logs)}`,
    !!logs && vm.status === 'running',
  );
  /**
   * 中文：提交 POST /vms/{vm.id}/containers，完成容器、Compose 与开发容器的界面交互与状态呈现的数据交互；异步失败传给此处的捕获分支或外层动作反馈
   * English: Perform POST /vms/{vm.id}/containers for UI interaction and state presentation for containers, Compose and development containers. Propagate asynchronous failure to this catch path or the outer action feedback
   * 中文：输入：value：待校验、转换或保存的输入值
   * English: Inputs: value: input value to validate/transform/save
   */
  const run = (value: unknown) =>
    action.run(/** 中文：提交 POST /vms/{vm.id}/containers，完成容器、Compose 与开发容器的界面交互与状态呈现的数据交互；异步失败传给此处的捕获分支或外层动作反馈 | English: Perform POST /vms/{vm.id}/containers for UI interaction and state presentation for containers, Compose and development containers. Propagate asynchronous failure to this catch path or the outer action feedback | 中文：输入：signal：本次调用的取消寿命 | English: Inputs: signal: cancellation lifetime for this invocation | 中文：结果：异步完成时兑现 Promise，状态变化通过上述副作用交付；未捕获失败继续拒绝 | English: Result: fulfill the promise at asynchronous completion, delivering changes through the described effects; uncaught failures keep rejecting */ async (signal) => {
      await request(`/vms/${vm.id}/containers`, 'POST', value, signal);
      remote.reload();
      output.reload();
    });
  /**
   * 中文：读取 GET /vms/{vm.id}/containers?template={encodeURIComponent(templateId)}，完成容器、Compose 与开发容器的界面交互与状态呈现的数据交互；异步失败传给此处的捕获分支或外层动作反馈
   * English: Perform GET /vms/{vm.id}/containers?template={encodeURIComponent(templateId)} for UI interaction and state presentation for containers, Compose and development containers. Propagate asynchronous failure to this catch path or the outer action feedback
   */
  const inspectTemplate = () => action.run(/** 中文：读取 GET /vms/{vm.id}/containers?template={encodeURIComponent(templateId)}，完成容器、Compose 与开发容器的界面交互与状态呈现的数据交互并更新templateInfo 状态、templateVariant 状态、templateOmit 状态；异步失败传给此处的捕获分支或外层动作反馈 | English: Perform GET /vms/{vm.id}/containers?template={encodeURIComponent(templateId)} for UI interaction and state presentation for containers, Compose and development containers and update templateInfo state, templateVariant state, templateOmit state. Propagate asynchronous failure to this catch path or the outer action feedback | 中文：输入：signal：本次调用的取消寿命 | English: Inputs: signal: cancellation lifetime for this invocation | 中文：结果：异步完成时兑现 Promise，状态变化通过上述副作用交付；未捕获失败继续拒绝 | English: Result: fulfill the promise at asynchronous completion, delivering changes through the described effects; uncaught failures keep rejecting | 中文：取消边界：执行前或关键异步步骤检查已取消信号，取消后不继续提交下一步工作 | English: Cancellation boundary: check aborted signals before execution/key asynchronous steps; canceled work must not submit the next step */ async (signal) => {
    const info = await request<TemplateMetadata>(
      `/vms/${vm.id}/containers?template=${encodeURIComponent(templateId)}`, 'GET', undefined, signal);
    signal.throwIfAborted();
    setTemplateInfo({ ...info, projectId: projectId || 'default' });
    setTemplateVariant(info.imageVariant?.default || '');
    setTemplateOmit(info.optionalPaths);
  });
  const busy = action.busy || remote.data?.job?.status === 'running';
  const selectedTemplate = templateInfo?.id === templateId &&
    templateInfo.projectId === (projectId || 'default') ? templateInfo : null;
  return (
    <div className="content-panel feature-panel">
      <div className="panel-heading">
        <div>
          <h3>Docker / Compose</h3>
          <p>{privateNetwork ? '管理所选项目的私有容器和镜像。' : '管理此实例内的容器、镜像和项目。'}</p>
        </div>
        <button className="icon-button" aria-label="刷新容器" onClick={remote.reload}>
          <RefreshCw size={16} />
        </button>
      </div>
      <Feedback error={action.error || remote.error || output.error || error || devcontainerError} />
      {vm.status !== 'running'
        ? stopped
        : remote.data && (
            <>
              {!remote.data.supported ? (
                <p className="subtle-note">容器面板支持 Debian 和 Ubuntu 实例。</p>
              ) : (
                <>
                  {!available && (
                    <button
                      className="primary compact"
                      disabled={busy}
                      onClick={() => void run({ action: privateNetwork && remote.data?.installed ? 'start-project-runtime' : 'install' })}
                    >
                      {privateNetwork && remote.data.installed ? '启动项目 Docker 环境' : '安装并启动 Docker / Compose'}
                    </button>
                  )}
                  {privateNetwork && runtime?.running && (
                    <button className="text-button" disabled={busy} onClick={() => {
                      if (confirm('停止此项目的所有容器和 Docker 环境？容器记录与数据卷会保留。'))
                        void run({action:'stop-project-runtime'});
                    }}>停止项目 Docker 环境</button>
                  )}
                  {privateNetwork && (
                    <p className="subtle-note">容器使用本项目回环网络。Compose 服务需设置 network_mode: host，并使用应用自身的端口；镜像先通过下方入口预取。</p>
                  )}
                  {available && (
                    <>
                      <p className="subtle-note">
                        Docker {version} · {compose || 'Compose 未安装'}
                      </p>
                      <h4>容器</h4>
                      {!remote.data.containers.length && (
                        <p className="muted">暂无容器，可通过 Compose 创建。</p>
                      )}
                      {remote.data.containers.map((container) => (
                        <div className="feature-card" key={container.ID}>
                          <h4>{container.Names || container.ID}</h4>
                          <p>
                            {container.Image} · {container.Status}
                          </p>
                          <p className="subtle-note">{container.Ports}</p>
                          <div className="feature-actions">
                            {[
                              ['start', '启动'],
                              ['stop', '停止'],
                              ['restart', '重启'],
                              ['remove', '删除'],
                            ].map(([kind, label]) => (
                              <button
                                key={kind}
                                className="text-button"
                                disabled={busy}
                                onClick={() => {
                                  if (
                                    kind !== 'remove' ||
                                    confirm(`删除容器 ${container.Names}？容器内未持久化的数据会丢失。`)
                                  )
                                    void run({ action: kind, id: container.ID });
                                }}
                              >
                                {label}
                              </button>
                            ))}
                            <button className="text-button" onClick={() => setLogs(container.ID)}>
                              日志
                            </button>
                          </div>
                        </div>
                      ))}
                      {logs && (
                        <div className="feature-card">
                          <div className="panel-heading">
                            <h4>容器日志</h4>
                            <button className="text-button" onClick={() => setLogs('')}>
                              关闭
                            </button>
                          </div>
                          <pre className="feature-log">{output.data?.log || '暂无日志'}</pre>
                        </div>
                      )}
                      <div className="feature-card">
                        <h4>Compose 项目</h4>
                        <label>
                          项目内的 Compose 文件
                          <input
                            value={file}
                            onChange={(e) => setFile(e.target.value)}
                            list="compose-files"
                          />
                          <datalist id="compose-files">
                            {remote.data.files.map((name) => (
                              <option value={name} key={name} />
                            ))}
                          </datalist>
                        </label>
                        <div className="feature-actions">
                          {[
                            ['compose-up', '启动项目'],
                            ['compose-down', '停止并移除容器'],
                            ['compose-restart', '重启项目'],
                          ].map(([kind, label]) => (
                            <button
                              key={kind}
                              className="secondary compact"
                              disabled={busy || !file}
                              onClick={() => {
                                if (
                                  kind !== 'compose-down' ||
                                  confirm('停止此 Compose 项目并移除容器？命名卷会保留。')
                                )
                                  void run({ action: kind, file });
                              }}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="feature-card">
                        <h4>Dev Container</h4>
                        <p className="subtle-note">
                          {devcontainer?.cliInstalled
                            ? `Dev Container CLI ${devcontainerVersion}`
                            : 'devcontainer.json 需要先安装 Dev Container CLI。'}
                        </p>
                        {!devcontainer?.cliInstalled &&
                          <button className="secondary compact" disabled={busy}
                            onClick={() => void run({ action: 'install-devcontainer-cli' })}>
                            安装 Dev Container CLI
                          </button>}
                        {(devcontainer?.files.some((path) => path.endsWith('devcontainer.json')))
                          ? <div className="feature-actions">
                              <button className="primary compact"
                                disabled={busy || !devcontainer?.cliInstalled}
                                onClick={() => void run({ action: 'devcontainer-up' })}>
                                按 devcontainer.json 创建或启动
                              </button>
                            </div>
                          : <p className="muted">当前项目没有 devcontainer.json。</p>}
                        <label>
                          项目内的 Dockerfile
                          <input value={dockerfile} onChange={(event) => setDockerfile(event.target.value)} />
                        </label>
                        <button className="secondary compact" disabled={busy || !dockerfile.trim()}
                          onClick={() => void run({ action: 'dockerfile-up', file: dockerfile.trim() })}>
                          从 Dockerfile 构建并启动
                        </button>
                        <p className="subtle-note">Dockerfile 模式将项目挂载到容器的 /workspace；已有容器直接启动，需更新镜像时先移除旧容器。</p>
                      </div>
                      <div className="feature-card">
                        <h4>官方 Dev Container 模板</h4>
                        <p className="subtle-note">从官方 OCI 目录读取元数据，核对发布者与模板身份后应用到空项目目录。</p>
                        <label>
                          模板
                          <select value={templateId} onChange={(event) => {
                            setTemplateId(event.target.value);
                            setTemplateInfo(null);
                          }}>
                            {(details?.templates || []).map((template) =>
                              <option value={template.id} key={template.id}>{template.name} · {template.description}</option>)}
                          </select>
                        </label>
                        <button className="secondary compact" disabled={busy || !devcontainer?.cliInstalled}
                          onClick={() => void inspectTemplate()}>校验模板来源</button>
                        {!devcontainer?.cliInstalled &&
                          <p className="muted">请先安装上方的 Dev Container CLI。</p>}
                        {selectedTemplate && <>
                          <p>{selectedTemplate.name} · {selectedTemplate.version}</p>
                          <p className="subtle-note">{selectedTemplate.description}</p>
                          <p className="subtle-note">来源匹配：{selectedTemplate.reference}</p>
                          <a href={selectedTemplate.documentationURL} target="_blank" rel="noreferrer">查看官方模板说明</a>
                          <p className="subtle-note">模板包含：{selectedTemplate.files.join('、')}</p>
                          {selectedTemplate.imageVariant && <label>
                            镜像版本
                            <select value={templateVariant} onChange={(event) => setTemplateVariant(event.target.value)}>
                              {selectedTemplate.imageVariant.choices.map((choice) =>
                                <option value={choice} key={choice}>{choice}</option>)}
                            </select>
                          </label>}
                          {selectedTemplate.optionalPaths.map((path) => <label key={path}>
                            <input type="checkbox" checked={!templateOmit.includes(path)}
                              onChange={(event) => setTemplateOmit((current) =>
                                event.target.checked ? current.filter((item) => item !== path) : [...current, path])} />
                            包含可选文件 {path}
                          </label>)}
                          {(devcontainer?.files.length || 0) > 0 &&
                            <p className="subtle-note">当前项目已有 Dev Container 或 Dockerfile 文件；请切换到空项目目录再应用模板。</p>}
                          <button className="primary compact"
                            disabled={busy || !!devcontainer?.files.length}
                            onClick={() => void run({ action: 'template-apply', templateId,
                              version: selectedTemplate.version,
                              ...(templateVariant ? { imageVariant: templateVariant } : {}),
                              omitPaths: templateOmit })}>应用模板到空项目</button>
                        </>}
                      </div>
                      <div className="feature-card">
                        <h4>镜像</h4>
                        <label>
                          拉取镜像
                          <input
                            value={image}
                            onChange={(e) => setImage(e.target.value)}
                            placeholder="nginx:alpine"
                          />
                        </label>
                        <button
                          className="secondary compact"
                          disabled={busy || !image.trim()}
                          onClick={() => void run({ action: 'pull', image: image.trim() })}
                        >
                          <Download size={14} />
                          拉取
                        </button>
                        {remote.data.images.map((item, index) => (
                          <div className="development-row" key={`${item.ID}-${index}`}>
                            <span>
                              {item.Repository}:{item.Tag} · {item.Size}
                            </span>
                            <button
                              className="text-button danger-text"
                              disabled={busy}
                              onClick={() => {
                                if (confirm(`删除镜像 ${item.Repository}:${item.Tag}？`))
                                  void run({
                                    action: 'remove-image',
                                    image:
                                      item.Repository === '<none>' || item.Tag === '<none>'
                                        ? item.ID
                                        : `${item.Repository}:${item.Tag}`,
                                  });
                              }}
                            >
                              删除镜像
                            </button>
                          </div>
                        ))}
                      </div>
                      <details className="feature-card">
                        <summary>数据卷（{remote.data.volumes.length}）</summary>
                        {remote.data.volumes.map((volume) => (
                          <p key={volume.Name}>
                            {volume.Name} · {volume.Driver}
                          </p>
                        ))}
                      </details>
                    </>
                  )}
                </>
              )}
              <JobLog job={remote.data.job} />
            </>
          )}
    </div>
  );
}

export const tabs = { containers: ContainersPanel };
