# Inno Agent 架构地图（Architecture Map）

本文档提供整个仓库的模块导航、核心数据流、存储布局与关键接口总览，供人类协作者与 Coding Agent 按需查阅。硬性红线与交付门禁见根目录 [AGENTS.md](../../AGENTS.md)。

---

## 1. 设计理念与运行时定位

Inno Agent 是一个基于 `pi-durable` 构建的**多租户化学科研 Agent**：

- **科研记录与分层记忆**：实验记录保存目标、假设、步骤、结构化条件、原始观察、结果、结论和参考溯源；L2 结构化知识库（Wiki）与 L3 跨会话召回独立演进，边界由系统提示词与 PostgreSQL / 对象存储结构共同约束。
- **持久知识走工具落库**：实验与值得保留的研究知识通过工具写入实验记录和 L2，而不是只停留在对话回复中。
- **单一运行时 & 不改 SDK 内核**：全仓库仅有 `pi-durable` 一套 Agent 运行时（旧版 `pi-coding-agent` 与 JSONL 历史已移除）；所有业务能力通过工具注册与扩展钩子实现。

---

## 2. 仓库布局与 TypeScript 配置

### 2.1 Monorepo 工作区

| 目录 | 工作区名 | 说明 |
|---|---|---|
| `apps/inno-agent/` | `inno-agent` | 后端 HTTP 服务（Node.js >= 22.19.0，ESM，入口 `dist/server.js`） |
| `apps/inno-agent/web/` | `inno-agent-web` | 前端应用（React 19 + Tailwind 4 + Vite 6，产物 `web/dist/`） |
| `apps/showcase/` | `inno-agent-showcase` | 静态演示查看器 |
| `skills/` | — | 平台内置技能种子目录（打包进镜像 `/app/skills`，启动时导入目录） |
| `scripts/` | — | 自建 Content Hub 服务（`content-hub-server/`）及开发/评测脚本 |
| `deploy/` | — | 生产镜像（`Dockerfile.backend` / `Dockerfile.frontend`）、Nginx 模板与 `docker-compose.yml` |
| `docs/` | — | 架构设计文档与 `docs/guidelines/` 开发规范 |

### 2.2 TypeScript 配置（三份独立配置，无 `extends` 链）

- `tsconfig.base.json`：共享配置参考基准（`ES2022` / `Node16` / `strict`）。
- `apps/inno-agent/tsconfig.json`：后端编译配置（`Node16` 解析，相对导入必须带 `.js` 后缀，输出到 `dist/`，未启用装饰器）。
- `apps/inno-agent/web/tsconfig.json`：前端类型检查配置（`ESNext` + `bundler`、`jsx: "react-jsx"`、`noEmit: true`，保留装饰器配置仅用于兼容 `pi-web-ui` 遗留 Lit 组件）。

---

## 3. 运行时路径与存储分布（Local-Disk Zero）

路径解析单一入口：`apps/inno-agent/src/runtime.ts`。优先级：**CLI 参数 > 环境变量 > 默认值（`~/.inno-agent/...`）**。

| CLI 参数 | 环境变量 | 默认值 | 用途 |
|---|---|---|---|
| `--home` | `INNO_HOME` | `~/.inno-agent` | 本地根目录 |
| `--config` | `INNO_CONFIG_FILE` | `<configDir>/config.json` | 平台配置文件 |
| `--config-dir` | `INNO_CONFIG_DIR` | `<home>/config` | 配置目录 |
| `--skills` / `--skills-dir` | `INNO_SKILLS_DIR` | `<home>/skills` | 镜像内置技能种子目录 |
| `--workspace` / `--workspace-dir` | `INNO_WORKSPACE_DIR` | 启动 CWD | 临时工作区目录 |
| `--port` | `INNO_PORT` | `3000` | HTTP 监听端口 |

### 数据落点划分

1. **PostgreSQL（ParadeDB PG17，含 `vector`、`pg_trgm`、`pg_search`）**：
   - Better Auth 认证表 + 租户表（`tenants`、`resource_ownership`、`tenant_configs`、`tenant_state`）。
   - Durable 会话与运行时状态（`ds_*`、`durable_sessions`、`recovery_records`、`stream_turns`、`stream_events`）。
   - 科研记忆（`experiment_records`、`experiment_operations`、`l2_files`、`l2_manifest`、`l2_objects`、`l2_pages`、`l3_chunks`、`l3_index_state`）。
   - 定时任务与打卡（`tenant_jobs`、`tenant_job_runs`、`tenant_checkins`、`tenant_checkin_occurrences`、`job_run_claims`）。
   - 工作区与技能元数据（`tenant_workspaces`、`session_workspaces`、`workspace_files`、`skill_catalog`、`tenant_skills`、`sandbox_leases`、`worker_registry`）。
2. **对象存储（`src/object-store/`，生产 S3/OSS，本地 MinIO 或 `fs`）**：
   - 平台技能：`platform/skills/<id>/<version>/...`
   - 租户技能：`tenants/<tenantId>/skills/<id>/<version>/...`
   - 工作区文件与聊天图片：`tenants/<tenantId>/workspaces/<wsId>/...`（含 `.chat-images/`）
   - L2 原始二进制文件（PDF/Office/图片）：`tenants/<tenantId>/l2/...`
   - 通道外发快照：`tenants/<tenantId>/outbox/<sessionId>/<opHash>`
3. **本地磁盘仅限**：运维只读配置 `config.json`、镜像种子 `INNO_SKILLS_DIR`、一次性临时工作区副本（由 `WorkspaceReplica` 与对象存储同步），以及 `os.tmpdir()` 请求级临时解压/转换文件。日志一律输出到 `stdout`。

---

## 4. 后端核心子系统（`apps/inno-agent/src/`）

### 4.1 认证、多租户与 Worker 路由（`src/auth/`、`src/tenants/`）

- **强制认证**：启动必须配置 `DATABASE_URL`、`BETTER_AUTH_SECRET`、`BETTER_AUTH_URL` 并执行迁移（`npm run auth:migrate --workspace inno-agent`）。公开接口仅限 `/api/auth/*`、`/health` 及带 bearer token 的 bridge 回调。
- **租户上下文**：`TenantContext { tenantId, userId, role }` 通过 `tenants/http.ts` 绑定到请求，并经 `tenants/current.ts` 的 `AsyncLocalStorage` 透传全链路；资源操作经 `ownsRequestResource` 校验所有权。
- **多 Worker 分片与转发**：`tenants/durable-tenant-router.ts` 通过 Rendezvous Hash 将已认证请求路由到租户所属 Worker；节点列表可来自静态环境变量或 PostgreSQL 注册表（`tenants/worker-registry.ts`，`INNO_DURABLE_SHARD_REGISTRY=1`）。
- **数据库迁移**：`src/db/migrations.ts` 提供带 advisory lock 的只增编号迁移机制（`schema_migrations` 表），租户迁移定义在 `tenants/schema.ts`。

### 4.2 Durable Agent 运行时（`src/agent/`）

| 文件 | 职责 |
|---|---|
| `pg-durable-storage.ts` | `pi-durable` 的 PostgreSQL 存储实现（`ds_*` 表），带 `lease_epoch` fencing 防止脑裂写入 |
| `durable-runtime.ts` | 单会话运行时宿主：`requestId` 幂等接入、断线重接、模型切换（`setModel`）、编辑重发分叉（`branchBeforeUserMessage`） |
| `durable-session-service.ts` | 租户级会话目录（`PgSessionCatalog`）、存储租约心跳、指令拼装（系统提示词 + 技能 + 预设/工作区上下文）、侧通道调用（标题生成、BTW、上下文用量） |
| `durable-models.ts` | 基于平台/租户配置构造隔离的 `pi-ai` `Models` 实例及无状态补全 |
| `durable-projection.ts` / `durable-stream-store.ts` / `pg-stream-journal.ts` | 将 Durable 事件投影为前端历史与 SSE，并持久化 5 分钟内的精确断线重放日志 |
| `recovery-store.ts` / `durable-questions.ts` / `durable-permissions.ts` | 持久化可重放的问卷（`ask_user_question`）、文件写入审批与通道外发记录（`recovery_records`） |
| `inno-tool.ts` | `defineInnoTool` 统一工具注册入口；工具默认不可重放（崩溃返回 `interrupted`），仅幂等工具声明 `replay: "safe"` |
| `durable-job-runner.ts` | 驱动定时/延迟/手动任务在独立 Durable 会话中执行 |

> **关键约定**：会话 ID 形如 `durable-<uuid>`；聊天图片须先上传至对象存储 `.chat-images/`，`/api/chat*` 仅接收 `{ workspacePath, mimeType }`，拒绝内联 base64。

### 4.3 执行环境与沙箱（`src/sandbox/`、`src/agent/durable-env.ts`）

后端按以下优先级选择工具执行环境（`server.ts` 中 `getSandboxManager()`）：

1. **远程沙箱（`config.sandbox.enabled = true`）**：通过 `SandboxManager`（`sandbox-session.ts`）+ `E2bSandboxProvider`（`e2b-backend.ts`）为会话创建/恢复远程 E2B 沙箱，经 `SandboxExecutionEnv`（`sandbox-env.ts`）暴露 `bash` 与文件工具，配合 `PgSandboxQuotaStore` 控配额、`workspace-sync.ts` 做双向同步、`npm run sandbox:fsck` 清理孤儿沙箱。
2. **Worker 本地执行（过渡模式，`INNO_EXEC_BACKEND=local`）**：未启用远程沙箱时，绑定 `LocalExecManager`（`local-exec-manager.ts`），在当前 Worker 宿主机对应的会话工作区目录下执行 `bash` 与文件操作，支持并发上限（`INNO_EXEC_LOCAL_MAX_CONCURRENT`）及 `WorkspaceReplica` 前拉后推同步，无交互式 PTY。
3. **默认仅文件环境**：上述两者均未开启时，使用 `WorkspaceFileEnv`（`durable-env.ts`），仅开放工作区内的 `read`/`write`/`edit`（带 `O_NOFOLLOW` 与 `realpath`/`ino` 防 symlink 逃逸），shell 与删除/重命名默认关闭。

### 4.4 科研实验记录与记忆系统（`src/memory/`）

- **实验记录（`src/memory/experiments/`）**：基于 `ExperimentBackend` 接口，生产使用 `PgExperimentBackend`（`experiment_records` + `experiment_operations`），所有读写绑定 `tenantId`。记录采用乐观版本控制，Durable 工具按 session/toolCall 操作 ID 幂等；支持完整 CRUD、状态/关键词检索、有限摘要注入及 `/api/experiments/*` 接口。
- **L2 结构化 Wiki（`src/memory/l2/`）**：基于 `L2Backend` 接口，生产使用 `PgL2Backend`（文本落 `l2_files`/`l2_manifest`，原始二进制落对象存储 + `l2_objects`，检索经 ParadeDB BM25 + `segmentForFts` 中文二元分词）；含知识图谱（`graphology` + Louvain 社区发现）与文档解析（`@llamaindex/liteparse`）。Durable 归档走确定性流程，不触发嵌套 LLM 调用。
- **L3 跨会话召回（`src/memory/l3/`）**：基于 `L3Backend` 接口，生产使用 `PgL3Backend`（`l3_chunks` + `l3_index_state`，ParadeDB BM25）；按 entry revision 增量建索引，支持显式 `l3_recall` 工具及阈值触发的自动模型输入注入（不写入历史记录）。

### 4.5 技能、预设与工作区（`src/skills/`、`src/presets/`、`src/workspace/`、`src/content-source/`）

- **技能目录**：平台技能与租户上传技能均以对象存储保存正文、PostgreSQL `skill_catalog` / `tenant_skills` 管理元数据与启用状态；会话打开时物化到工作区 `.global-skills/`（不回推至工作区副本）。`content-source/` 仅用于部署期 `npm run skills:import-hub` 一次性导入，运行时不请求远端 Hub。
- **预设（Presets）**：镜像内置只读模板（`preset.json` + `agent.md`），打开预设时创建空工作区并在运行时注入指令与绑定技能。
- **工作区副本**：生产环境以 `ObjectWorkspaceStore`（`workspace_files` 清单 + 对象存储）为准，`workspace-replica.ts` 维护 Worker 本地工作副本；支持 S3 presigned 直传与 `npm run workspace:fsck` 巡检孤儿对象。

### 4.6 定时任务、打卡与 IM 通道（`src/scheduler/`、`src/checkins/`、`src/channels/`）

- **Scheduler & Check-ins**：`TenantCronScheduler` 通过带心跳的 `job_run_claims` 租约防止多 Worker 重复执行同一时间片；每次自动/手动运行均创建独立 Durable 会话；纯提醒任务以 `notifyOnly` 写入通知并推送通道；`src/checkins/` 从科研任务派生当日完成视图与历史记录（`GET /api/checkins/today`、`GET /api/checkins/history`）。
- **Channels**：支持飞书原生 SDK（`feishu/`）、微信 iLink（`wechat/ilink-client.ts`）及 QQ/微信 Sidecar 桥接模式（`bridge/`）。`TenantChannelManager` 按租户懒加载通道与账本（落 `tenant_state`）；bridge 回调通过 PostgreSQL 归属声明反查租户，不信任请求体中的身份字段。

### 4.7 HTTP 服务与核心接口（`src/server.ts`、`src/server/`）

原生 `http.createServer`，通过 `src/server/route-dispatch.ts` 按前缀分发到 `src/server/routes/` 下各领域路由；静态资源由 `static-serve.ts` 提供；每个请求带 `x-request-id` 与单行访问日志；`SIGTERM`/`SIGINT` 经 `createGracefulShutdownHandler` 优雅关闭。

核心 API 路由一览：

| 路径前缀 | 说明 |
|---|---|
| `/api/auth/*`、`/api/session` | Better Auth 登录注册与前端会话探测 |
| `/api/chat`、`/api/chat/stream`、`/api/chat/events/:id` | 非流式/SSE 流式对话与断线事件重放 |
| `/api/sessions[/:id/*]` | 会话 CRUD、模型切换、归档、标题生成、编辑分叉、上下文用量、Markdown 导出 |
| `/api/btw/ask`、`/api/btw/bring-back` | 「顺便问问」无状态侧问与结果回写 |
| `/api/wiki/*` | L2 Wiki 读写、图谱与统计 |
| `/api/experiments[/:id]` | 实验记录检索、创建、读取、版本化更新与删除 |
| `/api/workspaces[/:id]`、`/api/workspace/*` | 工作区管理、文件读写、活动聚合（`/api/workspace/activity`）、上传/下载（支持 S3 presigned 直传） |
| `/api/skills[/:name/*]` | 技能列表、启停、租户上传/编辑/删除 |
| `/api/presets[/:id/open]` | 预设列表与一键打开 |
| `/api/jobs[/:id/*]`、`/api/checkins/*` | 定时任务 CRUD、手动流式/非流式执行、今日打卡与历史记录 |
| `/api/settings[/*]` | 合并配置查看（凭据脱敏）、默认模型/记忆/主题/通道开关设置 |
| `/health`、`/metrics` | 健康检查与 loopback-only Prometheus 指标 |

辅助基础设施：`src/logger.ts`（Pino 输出至 stdout）、`src/utils/fetch-logger.ts`（拦截记录 LLM 请求元数据，`LOG_LLM_BODY=1` 时记录截断正文）、`src/utils/proxy-bypass.ts`（管理 `NO_PROXY`）。

---

## 5. 前端架构（`apps/inno-agent/web/`）

- **入口与分层**：`web/src/main.tsx` → `web/src/react/App.tsx`。严格遵循 `React 组件 → web/src/stores/（EventEmitter）→ web/src/api/ → web/src/api/client.ts`。
- **组件与样式**：新组件全部使用 React 19 + Tailwind CSS 4（`web/src/react/`），禁止新增 Lit 组件；四套主题（`light` / `warm` / `ocean` / `innospark`）定义在 `web/src/themes.css`。
- **国际化**：`web/src/i18n/` + `react-i18next`，支持 `zh-CN`（默认）和 `en`，持久化键 `inno.locale`。
- **Vite 定制**：`web/vite.config.ts`（及共享插件 `web/vite-shared-plugins.ts`）包含 `stubLmStudioPlugin`、`link-katex-fonts`、`inno-dev-upload-api` 及 `manualChunks` 分包；开发代理固定指向 `http://127.0.0.1:3000`。

---

## 6. 配置与部署（`config.json`、`deploy/`）

- **配置合并**：`config.json` 由运维只读托管，保存部署参数与平台级 Provider / API Key / Tavily / Bridge / ContentHub 目录；租户自有 Provider 凭据、模型和个人选择存在 PostgreSQL `tenant_configs` 中，运行时经 `mergeTenantConfig`（`tenants/config.ts`）合并，平台 Provider ID 不可被租户覆盖。所有配置读写与默认值补全集中在 `apps/inno-agent/src/config.ts`。
- **生产部署（`deploy/`）**：
  - `Dockerfile.frontend`：构建 Vite 静态产物并由 Nginx 提供服务，反向代理 `/api` 与 `/health`（关闭缓冲、长超时、200m 上传上限）。
  - `Dockerfile.backend`：基于 `node:22-bookworm` 多阶段构建，仅含后端 `dist/`、`scripts/` 与运行时依赖（含 `python3` 用于 PPTX 转换）。
  - `docker-compose.yml`：编排 `frontend`、`inno-agent`、`postgres`（ParadeDB PG17）、`minio` 与 `minio-init`；仅 `postgres-data`、`minio-data`、`inno-agent-config` 三个持久化卷。

---

## 7. 深入参考文档

- [README.md](../../README.md) / [QUICKSTART.md](../../QUICKSTART.md) — 项目总览与 5 分钟快速启动
- [docs/MULTI_USER_DURABLE.md](../MULTI_USER_DURABLE.md) — 多租户与 Durable 改造详解
- [docs/DURABLE_RUNTIME.md](../DURABLE_RUNTIME.md) — `pi-durable` 运行时边界、恢复语义与单主约束
- [docs/WORKER_REGISTRY_DESIGN.md](../WORKER_REGISTRY_DESIGN.md) — PostgreSQL Worker 注册表设计
- [docs/PERMISSIONS.md](../PERMISSIONS.md) — 工作区文件权限与审批流
- [docs/SYSTEM_DEPENDENCIES.md](../SYSTEM_DEPENDENCIES.md) — 系统级构建与运行依赖
