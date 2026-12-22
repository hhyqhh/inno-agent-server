# 测试规范

## 1. 两层测试体系

| 套件 | 命令 | 依赖 | 命名规范 | 适用场景 |
|---|---|---|---|---|
| 单元测试 | `npm test` | 无外部依赖（无 PG / 无真实网络） | `*.test.ts` / `*.test.tsx` | 纯逻辑、路由单测、faux-model Durable 行为、前端组件/Store |
| 集成测试 | `npm run test:integration` | ParadeDB PG17（自动 Docker 或 `INNO_TEST_DATABASE_URL`） | `*.integration.test.ts` | Better Auth、租户隔离、PG Storage/Lease/Fencing、跨 Worker 恢复、实验记录/L2/L3 持久化 |

## 2. 何时必须补测试

- **修复 Bug**：优先先写一个能稳定复现该 Bug 的回归测试，再提交修复。
- **新增核心逻辑 / API / 存储行为**：必须附带对应的单测或集成测试。
- **涉及租户隔离、权限边界、锁/租约、数据恢复**：必须覆盖**反向用例**（例如跨租户访问被拒绝、过期租约写入失败）。

## 3. Mock 与隔离原则

- 单元测试**不得**访问真实外部 LLM、真实 S3、真实飞书/微信接口或真实 PostgreSQL；统一使用项目现有的 faux-model、内存/文件测试替身（如 `MemoryObjectStore`、`FileStateKv`、`local-backend.ts`）。
- 测试不得依赖固定端口冲突或污染仓库根目录下真实文件；需要临时文件时使用 `os.tmpdir()` 并在 `afterEach` / `afterAll` 中清理。
- 避免依赖脆弱的真实墙钟等待（如长 `setTimeout`）导致 CI 抖动。

## 4. 环境门控测试说明

- E2B 沙箱联调测试（需 `E2B_API_KEY`）与 S3 联调测试（需 `INNO_TEST_S3_*`）默认按环境变量跳过，改到对应模块时建议本地配齐环境变量实测一次。
