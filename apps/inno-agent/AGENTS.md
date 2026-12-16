# 后端开发规范（apps/inno-agent）

本文件补充根目录 `AGENTS.md`，适用于 `apps/inno-agent/src/` 下的全部后端代码。

## 1. 技术栈与选型约束

| 类别 | 指定选型 | 约束说明 |
|---|---|---|
| 运行时 | Node.js >= 22.19.0（ESM）+ TypeScript 5.x | `strict: true`、`Node16` 模块解析 |
| Agent 运行时 | `@earendil-works/pi-durable` + `pi-ai`（1.4.0） | 唯一运行时，禁止修改 SDK 内核 |
| HTTP 服务 | 原生 `http.createServer` | 不引入 Express / Fastify / Koa 等框架 |
| 认证 | `better-auth` + PostgreSQL | 强制启用，不引入其他认证框架 |
| 数据库 | 原生 `pg` + ParadeDB PG17 | 不引入 Prisma / TypeORM 等 ORM |
| 参数校验 | `typebox` | 不新引入 Zod / Joi 等重复校验库 |
| 日志 | `pino` + `pino-caller`（`src/logger.ts`） | 仅输出到 `stdout`，禁止 `console.log` |
| HTTP 客户端 / 定时 / 解析 | `undici`、`cron-parser`、`@llamaindex/liteparse`、`graphology` | 优先复用现有依赖，避免同功能重复引包 |

## 2. 模块与 TypeScript 约束

- **ESM + `Node16` 解析**：所有相对路径导入**必须带 `.js` 后缀**（例如 `import { foo } from "./bar.js"`），否则编译或运行必报错。
- **Strict 模式**：开启 `strict: true`，禁止新增无理由的 `any`；遇到外部不可信输入（HTTP body、配置、工具入参），统一用 `typebox` 或显式校验函数校验后再使用。
- **依赖版本注意**：后端 `@earendil-works/pi-durable` 和 `@earendil-works/pi-ai` 锁定在 `1.4.0`。查阅类型声明时必须看 `apps/inno-agent/node_modules/`，不要误看根目录为前端提升的旧版 `pi-ai`。

## 3. 路由与 HTTP 服务

- HTTP 服务基于原生 `http.createServer`，**不引入** Express/Fastify 等框架。
- 新增接口按业务域拆分到 `src/server/routes/<domain>.ts`，并通过 `src/server/route-dispatch.ts` 注册，避免继续膨胀 `src/server.ts`。
- 会话级核心行为集中在 `src/server/durable-routes.ts`。
- 认证与所有权校验必须在业务逻辑执行前完成，所有响应保持一致的错误结构与状态码。

## 4. 数据库、存储与分布式安全

- 生产环境依赖 **ParadeDB PostgreSQL 17**（启用 `vector`、`pg_trgm`、`pg_search`）及对象存储（S3 或本地 `fs`）。
- 文件型实现（`FileSessionCatalog`、`FileL2Backend`、`MemoryObjectStore` 等）**仅限单元测试使用**，不得作为生产回退路径。
- 涉及 `PgDurableStorage` 或跨 Worker 状态变更时，必须遵守租约与 epoch fencing 语义，禁止绕过锁/租约直接写 `ds_*` 表。
- 新增数据库表结构变更必须通过编号 Migration 脚本管理，保证幂等或可安全升级，禁止手动改库。

## 5. 日志与进程生命周期

- 统一使用 `src/logger.ts`（Pino）输出结构化日志到 `stdout`，禁止写本地日志文件，禁止使用 `console.log`。
- 新增后台定时器、连接池或长连接订阅时，必须接入 `createGracefulShutdownHandler`（`src/utils/process-fallback.ts`）确保 `SIGTERM`/`SIGINT` 可优雅关闭。
