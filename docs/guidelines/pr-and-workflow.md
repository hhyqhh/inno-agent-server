# Git、PR 与协作流程规范

## 1. 分支与 Commit 规范

- 建议采用 Conventional Commits 风格，便于生成变更记录与定位历史：
  - `feat(scope): ...` — 新功能
  - `fix(scope): ...` — 缺陷修复
  - `refactor(scope): ...` — 重构（不改变外部行为）
  - `test(scope): ...` — 测试补充/调整
  - `docs(scope): ...` — 文档与规范更新
  - `chore(scope): ...` — 构建、依赖、CI 维护
- 单个 Commit / PR 保持聚焦：不要把无关的重构、格式化和业务改动混在同一个 PR 中。

## 2. 数据库 Migration 规范

- 所有 PostgreSQL 表结构变更必须通过项目的编号 Migration 机制完成。
- 禁止修改已经合入主分支的历史 Migration 文件；如需调整，新增下一个编号的 Migration。
- 改动涉及 Schema 时，必须同步验证 `npm run test:integration` 在空库上能完整跑通迁移。

## 3. 配置与文档同步

- 新增或修改环境变量 → 同步更新 `.env.example`。
- 新增或修改 `config.json` 字段 → 同步更新 `config.example.json`。
- 变更架构边界、运行时约束或核心命令 → 同步更新 `AGENTS.md` 或对应 `docs/guidelines/*.md`。

## 4. PR 验收清单（人机共用）

提交 PR 前确认：
- [ ] `npm run build` 通过
- [ ] `npm test` 通过
- [ ] 涉及 DB / Auth / 多租户 / Durable 持久化时，`npm run test:integration` 通过
- [ ] 新增前端文案已补齐 `zh-CN` 和 `en` 词条，且在多主题下可读
- [ ] 未提交敏感信息、临时文件或无关改动
- [ ] CI（`.github/workflows/test.yml`）全绿
