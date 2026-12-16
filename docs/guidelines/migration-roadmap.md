# 存量自研轮子替换台账（Migration Roadmap）

本台账用于指导协作者与 Coding Agent 在后续迭代中，**渐进式、可控地**将仓库存量自研轮子替换为成熟流行、可信任的开源组件。

---

## 1. 迁移铁律（所有协作者与 Agent 必读）

1. **存量冻结**：下表标记为 `冻结中` 的模块只允许修复缺陷，**禁止继续扩展新功能或新增同类自研轮子**；新功能直接使用对应的目标开源组件。
2. **严分「顺手渐进」与「独立专项」**：
   - **顺手渐进（低耦合）**：在业务 PR 中恰好触及该组件/工具时，可顺手替换为目标开源组件。
   - **独立专项（高耦合）**：涉及全局架构（HTTP 路由框架、全局状态管理、数据库迁移器等），**严禁在普通业务 PR 中顺手重构**，必须单独开专项 PR，确保 `npm run build`、`npm test`、`npm run test:integration` 全绿。
3. **同一 PR 闭环更新**：每完成一项（或一个业务域）的替换，必须在同一个 PR 中：
   - 删除已无引用的旧轮子代码；
   - 更新本台账的「状态」列；
   - 同步更新对应子目录 `AGENTS.md` 的技术栈选型表。

---

## 2. 前端存量轮子替换台账（`apps/inno-agent/web/`）

| 存量模块 / 路径 | 当前自研内容 | 目标开源组件 | 替换方式 | 优先级 | 状态 | 完成判据（清理项） |
|---|---|---|---|---|---|---|
| `web/src/react/ui/*`、`PermissionDialog.tsx`、`QuestionDialog.tsx` | 手写 `ContextMenu`、`PopoverSurface`、`Switch`、`Spinner`、弹窗 | `shadcn/ui` + Radix 原语 + `sonner` + `cmdk` + `cva` + `tailwind-merge` | 顺手渐进 | P0 | `冻结中` | 对接 `themes.css` 变量；旧原语无引用后删除 |
| `web/src/app.css`（5500+ 行） | 大量组件级传统手写 CSS | Tailwind CSS v4 + `themes.css` CSS 变量 | 顺手渐进 | P1 | `冻结中` | 改动页面/组件时顺手迁至 Tailwind，逐步瘦身 `app.css` |
| `web/src/utils/frontmatter.ts` | 手写 YAML frontmatter 解析 | 流行成熟解析库（如 `yaml` / `gray-matter` 等，前端轻量可用方案） | 顺手渐进 | P1 | `冻结中` | 替换并保持现有单测通过后删除旧实现 |
| `web/src/api/` 原生 SSE 解析 | 手写 `fetch` 流式 SSE 解析与重连 | 待团队决策（维持现有稳定实现 或 迁至 `@microsoft/fetch-event-source`） | 独立专项 | P2 | `待决策` | 决策后单开 PR 统一替换并验证断线重放 |
| `web/src/stores/event-emitter.ts` + 12 个 Store | 自研 `EventEmitter` 状态层 | 待团队决策（维持现有 Store 或 按域迁至 `TanStack Query` + `Zustand`） | 独立专项 | P2 | `待决策` | 若启动迁移，须按业务域逐个下线旧 Store，避免长期双轨 |

---

## 3. 后端存量轮子替换台账（`apps/inno-agent/`）

| 存量模块 / 路径 | 当前自研内容 | 目标开源组件 | 替换方式 | 优先级 | 状态 | 完成判据（清理项） |
|---|---|---|---|---|---|---|
| `src/utils/metrics.ts` | 手写 Prometheus 计数器/直方图与文本导出 | `prom-client` | 独立小专项 | P1 | `冻结中` | 替换导出逻辑并通过 `/metrics` 指标测试 |
| `src/server.ts` + `route-dispatch.ts` + `static-serve.ts` + `http-helpers.ts` | 原生 `http.createServer` 上手写路由分发、静态资源协商、请求体与错误处理 | 待团队决策（如 `Fastify` / `Hono`，或继续维持轻量原生实现） | 独立大专项 | P2 | `待决策` | 决策后单开专项 PR，保持全部 API 兼容与集成测试通过 |
| `src/db/migrations.ts` | 手写 `schema_migrations` + advisory lock 编号迁移执行器 | 待团队决策（如 `node-pg-migrate` / `drizzle-kit`，或维持现有 80 行极简实现） | 独立专项 | P2 | `待决策` | 决策后须验证存量库平滑接管与空库迁移 |
| `src/storage/file-lock.ts`、`file-store.ts` | 手写文件锁与 JSON 文件存储 | 逐步随本地文件依赖消除而下线（生产态已迁 PG） | 顺手渐进 | P2 | `冻结中` | 仅保留测试替身所需最小代码，生产路径零新增引用 |

---

## 4. 状态说明

- `待决策`：尚未确定目标开源组件或是否值得替换，**任何 Agent 不得擅自启动替换**。
- `冻结中`：已明确方向，禁止扩写旧轮子；满足替换方式要求时可推进替换。
- `迁移中`：已启动迁移，新代码必须走目标组件，老代码按计划下线。
- `已完成`：旧轮子已彻底清理并合入主分支。
