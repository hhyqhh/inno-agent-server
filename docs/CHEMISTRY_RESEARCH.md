# 化学科研能力设计

本文档描述 `innoagent-chem` 分支将原学习者画像替换为科研实验记录后的领域模型、工具边界和存储契约。通用运行时与多租户约束仍见 [架构地图](./guidelines/architecture-map.md) 和 [Durable 运行时](../DURABLE_RUNTIME.md)。

## 1. 实验记录记忆

实验记录是租户隔离的电子实验 notebook，不是对用户学习状态的推断。每条记录包含：

- 标题、状态、研究目标与假设；
- 可复现步骤及带名称、数值、单位的结构化条件；
- 原始观察、结果和结论，三者分别保存；
- 标签、DOI / PubChem / HTTPS / 文件 / 会话引用；
- 创建与更新时间、递增 `version` 和可选来源 `sessionId`。

生产后端为 `PgExperimentBackend`：`experiment_records` 保存当前记录与检索列，`experiment_operations` 保存 Durable 工具操作结果。创建和更新在事务内执行，工具按 `tool:sessionId:callId` 去重；更新通过行锁与 `expectedVersion` 防止并发覆盖。所有 SQL 都带 `tenant_id`。

Agent 工具为 `list_experiments`、`get_experiment`、`create_experiment`、`update_experiment`。提示词只注入最多 8 条有界摘要，完整内容必须显式读取。HTTP API 为：

| 方法 | 路径 | 行为 |
|---|---|---|
| GET | `/api/experiments?query=&status=&limit=` | 检索当前租户记录 |
| POST | `/api/experiments` | 创建记录 |
| GET | `/api/experiments/:id` | 读取完整记录 |
| PATCH | `/api/experiments/:id` | 版本化更新 |
| DELETE | `/api/experiments/:id` | 删除记录 |

## 2. 化学工具

| 工具 | 实现 | 用途与边界 |
|---|---|---|
| `chemistry_compound_lookup` | NIH PubChem PUG REST | 按名称、CID、InChIKey、分子式查询身份和基础属性；返回来源链接 |
| `chemistry_analyze_molecule` | 官方 `@rdkit/rdkit` WebAssembly | 本地校验/规范化 SMILES，计算 InChI、InChIKey、描述符和可选 SVG |
| `chemistry_literature_search` | Crossref REST | 主题检索或 DOI 单篇核验；只代表题录证据，不代表阅读全文 |
| `chemistry_dilution_calculator` | 确定性算术 | 计算 `C1V1=C2V2`；实际配制仍按 SOP 和定容流程 |

外部 JSON 请求固定到官方 HTTPS 端点，不跟随重定向，设置 15 秒超时和 2 MiB 响应上限。PubChem 404 映射为“未找到”，其他传输错误不吞掉。RDKit 分子对象在每次计算后释放，初始化失败允许后续重试。

### 调研来源

- [PubChem PUG REST](https://pubchem.ncbi.nlm.nih.gov/docs/pug-rest) 与 [使用教程](https://pubchem.ncbi.nlm.nih.gov/docs/pug-rest-tutorial)
- [RDKit JS](https://github.com/rdkit/rdkit-js) 与 [API 文档](https://rdkitjs.com/)
- [Crossref REST API](https://www.crossref.org/documentation/retrieve-metadata/rest-api/)
- [FAIR Guiding Principles](https://www.nature.com/articles/sdata201618)：实验元数据强调可检索标识、丰富条件、来源与可复现记录

首版不依赖平台或租户 API Key，也未引入第二套化学运行时。OpenAlex 等扩展来源可在有明确分页、配额和归属需求后单独评估。

## 3. 内置技能

`skills/` 新增：

- `chemistry-experiment-records`：先查再建、事实与解释分离、版本化更新、原始观察和负面结果保留、SDS/SOP 边界。
- `chemistry-compound-research`：PubChem 身份核验与 RDKit 结构计算交叉检查，区分数据库值和计算值。
- `chemistry-literature-research`：Crossref 题录检索、DOI 核验与引用纪律，不编造全文证据。

技能正文按既有机制发布到对象存储，不在运行时新增本地持久化目录。

## 4. 数据迁移与安全

迁移 23 创建实验记录表和索引，并删除旧 `l1_events` / `l1_profiles`。这是产品转换中明确的数据丢弃，不提供学习者画像到实验记录的语义迁移。

实验记录、设置和工作区继续遵守认证、租户隔离与对象存储约束。化学工具不执行宿主机命令；网页只把经过类型约束的 DOI、数字 CID 和 HTTPS URL 渲染为外部链接。科研输出不能替代机构风险评估、SDS、SOP 或具备资质人员的审核。
