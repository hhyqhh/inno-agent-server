# Inno Agent 开发规范（AGENTS.md）

本文件是所有 Coding Agent 与人类协作者的**最高优先级入口规范**。改动任何代码前必须遵守以下红线；细分模块细节按底部「文档导航」按需阅读。

## 1. 项目定位与架构红线（Hard Invariants）

1. **单一运行时**：本项目仅使用 `pi-durable` 一套 Agent 运行时。严禁重新引入或模拟第二套执行路径（旧版 `pi-coding-agent` / JSONL 会话已移除）。
2. **禁止修改 PI SDK 内核**：所有学习与业务能力必须通过注册工具、扩展钩子或外围服务实现，不得修改 `@earendil-works/pi-*` 源码。
3. **无本地持久化状态（Local-Disk Zero）**：租户数据、会话、记忆（L1/L2/L3）、配置、任务、通道账本必须落 PostgreSQL 或对象存储。严禁在本地磁盘新增持久化数据目录或依赖本地文件跨请求/跨 Worker 共享状态。
4. **严格的租户隔离**：所有会话、工作区、记忆、文件、技能、任务与通道操作必须绑定并校验已认证的 `tenantId` / 资源所有权，严禁跨租户读写或退回全局共享状态。
5. **安全边界**：
   - Shell / 文件执行必须统一经 `ExecutionEnv` / `SandboxBackend` 抽象层接入：默认仅启用工作区受限文件环境（`WorkspaceFileEnv`）；生产开启 `config.sandbox.enabled` 时走远程 Sandbox（E2B）；现阶段过渡期允许通过 `INNO_EXEC_BACKEND=local` 启用 `LocalExecManager` 在 Worker 宿主机工作区内执行 bash（无交互式 PTY）。严禁在业务代码或工具中绕过该抽象层直接调用 `child_process` 执行宿主机命令，也严禁在工具层突破工作区路径 containment 校验。
   - 平台级凭据（平台 Provider API Key、Tavily、Sandbox、Bridge Token 等）仅由运维 `config.json` / 环境变量管理，严禁向租户开放写入。租户自有 Provider 的 API Key 必须绑定已认证的 `tenantId` 并存入 PostgreSQL，接口只返回掩码；严禁跨租户读取、复用平台 Key 探测自定义地址，或写回/覆盖平台配置。
6. **路径与配置单一入口**：
   - 运行时路径解析统一走 `apps/inno-agent/src/runtime.ts`，严禁在 `server.ts` 或业务代码中硬编码路径。
   - 配置读写统一走 `apps/inno-agent/src/config.ts`，严禁直接手写/覆盖 `config.json`。
7. **禁止重复造轮子（优先使用成熟开源组件）**：
   - 遇到通用能力（UI 基础组件、表单、表格、图表、解析、校验、日期处理、工具函数等），**严禁自行从零手写轮子**。
   - 选型顺序：优先复用仓库现有依赖 → 仓库未覆盖时，优先选用社区流行、维护活跃、可信任的开源组件（参考前后端子目录 `AGENTS.md` 白名单）→ **仅在不存在任何成熟可信任的开源组件时，才允许自行编写**（并需在 PR/回复中说明原因）。
   - 存量自研轮子一律冻结（只修 Bug、不扩新功能），渐进替换规则与边界见 `docs/guidelines/migration-roadmap.md`。

## 2. 仓库布局

- `apps/inno-agent/` — 后端 HTTP 服务（Node.js >= 22.19.0，TypeScript ESM，编译产物 `dist/`）
- `apps/inno-agent/web/` — 前端应用（React 19 + Tailwind 4 + Vite 6，工作区名 `inno-agent-web`）
- `apps/showcase/` — 静态演示查看器（`inno-agent-showcase`）
- `skills/` — 内置平台技能种子目录
- `deploy/` — 生产镜像与 `docker-compose.yml`
- `docs/` — 架构设计文档与开发规范（`docs/guidelines/`）

## 3. 常用命令与交付门禁（Verification）

> 所有命令均在仓库根目录执行。

```bash
# 全量编译（后端 tsc + 前端 tsc & vite build）
npm run build

# 单元测试（不依赖 PostgreSQL）
npm test
npx vitest run <单个测试文件路径>
npx vitest run -t "<测试名关键字>"

# 集成测试（需要 ParadeDB PG17，支持 Docker 自动拉起或设置 INNO_TEST_DATABASE_URL）
npm run test:integration

# 仅编译前端
npm --workspace inno-agent-web run build

# 本地开发启动
npm run dev:server     # 后端 :3000
npm run web:dev        # 前端 :5173（代理 /api -> 127.0.0.1:3000）
npm run restart        # 全量编译并重启前后端
npm run restart:fast   # 跳过编译仅重启
```

**交付前必须通过的检查（Definition of Done）：**
1. 任何代码改动必须通过 `npm run build`（零 TypeScript 报错）。
2. 必须通过相关单元测试与 `npm test`；改动涉及 PostgreSQL、Auth、租户隔离、Durable Storage、Worker 转发、L1/L2/L3 存储或路由主链路时，必须运行并确认 `npm run test:integration` 通过（若本地无 Docker/PG 环境，须在回复/PR 中明确说明未跑集成测试的原因）。
3. 改动仅限于当前任务范围：不要顺手格式化或重构无关文件，不要提交 `runtime/`、`workspace/`、临时调试日志或密钥。

## 4. 关键协作约束（DO / DON'T）

- **DO**：改动某个模块前，先阅读对应子目录 `AGENTS.md` 或下表中的规范文档。
- **DO**：新增/修改 API、配置项或环境变量时，同步更新 `config.example.json`、`.env.example` 或对应文档。
- **DO**：优先复现并补充自动化测试来证明修复或新功能生效。
- **DON'T**：不要在规范文档中维护易过时的静态统计数字（如总测试数、文件行数）。
- **DON'T**：不要静默吞掉异常，不要在生产代码中残留 `console.log`（后端统一使用 `src/logger.ts`）。
- **DON'T**：不要在前端新增 Lit 组件，不要在 Store 中直接调用 `fetch`。
- **DON'T**：不要为已有同类依赖覆盖的能力重复引入竞品库（例如并存两套状态库、两套 Markdown 渲染或两套图谱库），也不要手写已有成熟开源替代方案的通用轮子；具体选型见前后端子目录 `AGENTS.md`。

## 5. 按需阅读导航（When doing X, read Y）

| 任务场景 | 必读文档 |
|---|---|
| 后端开发（路由、Storage、Durable、Sandbox） | `apps/inno-agent/AGENTS.md` |
| 前端开发（React 组件、Store、i18n、主题、Vite） | `apps/inno-agent/web/AGENTS.md` |
| 通用编码风格、错误处理、日志、配置规范 | `docs/guidelines/coding-standards.md` |
| 新增通用能力 / 触及存量自研轮子替换 | `docs/guidelines/migration-roadmap.md` |
| 编写单测 / 集成测试 / Mock 约定 | `docs/guidelines/testing.md` |
| Git 提交、PR 规范、数据库 Migration 流程 | `docs/guidelines/pr-and-workflow.md` |
| 完整模块架构地图与接口总览 | `docs/guidelines/architecture-map.md` |
| 多租户与 Durable 架构细节 | `docs/MULTI_USER_DURABLE.md`、`docs/DURABLE_RUNTIME.md` |
| 文件权限与 Sandbox 边界 | `docs/PERMISSIONS.md` |
