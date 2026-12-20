# 存量自研轮子替换台账（Migration Roadmap）

本台账用于指导协作者与 Coding Agent 在后续迭代中，**渐进式、可控地**将仓库存量自研轮子替换为成熟流行、可信任的开源组件。

---

## 1. 迁移铁律（所有协作者与 Agent 必读）

1. **存量冻结**：下表标记为 `冻结中` 的模块只允许修复缺陷，**禁止继续扩展新功能或新增同类自研轮子**；新功能直接使用对应的目标开源组件。
2. **严分「顺手渐进」与「独立专项」**：
   - **顺手渐进（低耦合）**：仅当替换是当前任务的必要组成部分、且不扩大 PR 范围时，可在业务 PR 中同步替换为目标开源组件；否则单独提交迁移 PR。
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
| `web/src/app.css` | 大量组件级传统手写 CSS | Tailwind CSS v4 + `themes.css` CSS 变量 | 顺手渐进 | P1 | `冻结中` | 改动页面/组件时顺手迁至 Tailwind，逐步瘦身 `app.css` |
| `web/src/utils/frontmatter.ts` | 手写 YAML frontmatter 解析 | 流行成熟解析库（如 `yaml` / `gray-matter` 等，前端轻量可用方案） | 顺手渐进 | P1 | `冻结中` | 替换并保持现有单测通过后删除旧实现 |
| `web/src/api/` 原生 SSE 解析 | 手写 `fetch` 流式 SSE 解析与重连 | 待团队决策（维持现有稳定实现 或 迁至 `@microsoft/fetch-event-source`） | 独立专项 | P2 | `待决策` | 决策后单开 PR 统一替换并验证断线重放 |
| `web/src/stores/event-emitter.ts` + 现有领域 Store | 自研 `EventEmitter` 状态层 | 维持现有 Store；替代方案须另行决策 | 独立专项 | P2 | `待决策` | 若未来启动迁移，须先专项修订前端 `AGENTS.md` 的状态管理选型，再按业务域逐个下线旧 Store，避免长期双轨 |

---

## 3. 后端存量轮子与冲突技术栈替换台账（`apps/inno-agent/`）

| 存量模块 / 路径 | 当前实现 | 目标开源组件 | 替换方式 | 优先级 | 状态 | 完成判据与注意事项 |
|---|---|---|---|---|---|---|
| `src/utils/metrics.ts` | 手写 Prometheus 计数器/直方图与文本导出 | `prom-client` | 独立小专项 | P1 | `冻结中` | 替换导出逻辑并通过 `/metrics` 指标测试 |
| `src/server.ts` + `route-dispatch.ts` + `static-serve.ts` + `http-helpers.ts` | 原生 `http.createServer` 上手写路由分发、静态资源协商、请求体与错误处理 | `Hono`（可用 Hono 脚手架参考基础结构） | 独立大专项 | P1 | `规划中` | 必须单开专项 PR，保持全部 API / SSE 兼容与集成测试通过，严禁业务 PR 顺手替换 |
| 原生 `pg` 手写 SQL + `src/db/migrations.ts` | 直接使用 `pg` 拼装 SQL 与自研 `schema_migrations` 迁移器 | `Prisma 7.x` | 独立大专项 | P1 | `规划中` | **注意：`Prisma 7.x` 相比 `6.x` 存在破坏性更新，严禁沿用 Prisma 6.x 旧用法**；需保留 ParadeDB 扩展（`vector` / `pg_trgm` / `pg_search`）与 `ds_*` 租约 fencing 语义，并验证存量库平滑升级 |
| 后端 `typebox` 校验（HTTP 入参、工具 Schema 等） | 使用 `typebox` 做运行时校验 | `Zod` | 按域渐进 / 专项 | P2 | `规划中` | 逐步替换 `typebox` 以实现前后端校验体系与 `react-hook-form` 统一；注意兼容 `pi-durable` 工具注册层的 Schema 要求 |
| `src/storage/file-lock.ts`、`file-store.ts` | 手写文件锁与 JSON 文件存储 | 逐步随本地文件依赖消除而下线（生产态已迁 PG） | 顺手渐进 | P2 | `冻结中` | 仅保留测试替身所需最小代码，生产路径零新增引用 |

---

## 4. 状态说明

- `待决策`：尚未确定目标开源组件或是否值得替换，**任何 Agent 不得擅自启动替换**。
- `规划中`：已明确目标开源组件，等待专项启动；**严禁在普通业务 PR 中顺手重构**，需单开专项 PR 推进。
- `冻结中`：已明确方向，禁止扩写旧轮子；满足替换方式要求时可推进替换。
- `迁移中`：已启动迁移，新代码必须走目标组件，老代码按计划下线。
- `已完成`：旧轮子已彻底清理并合入主分支。
