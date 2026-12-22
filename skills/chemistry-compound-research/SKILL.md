---
name: chemistry-compound-research
description: >-
  查询和核对化合物身份、结构及基础分子描述符。用户提供化合物名称、CID、分子式、
  InChIKey 或 SMILES，要求结构校验、规范化、InChI/InChIKey、理化属性或结构图时使用。
---

# 化合物研究

组合 PubChem 的权威数据库记录与 RDKit 的本地结构计算，明确两者的数据来源和能力边界。

## 工具选择

### `chemistry_compound_lookup`

- 用 PubChem 查询名称、CID、InChIKey 或分子式。
- 适合获取 CID、分子式、分子量、IUPAC 名称、SMILES、InChIKey、XLogP、TPSA、氢键供体/受体数量及来源链接。
- 优先使用 CID 或 InChIKey 消歧；俗名可能对应多个条目，分子式通常不是唯一结构。
- 查询不到时如实报告，不把相似名称或相似结构当作目标化合物。

### `chemistry_analyze_molecule`

- 用 RDKit 校验 SMILES，计算规范化 SMILES、InChI、InChIKey、原子/键数量和描述符。
- 仅在用户需要二维结构图时设置 `includeSvg=true`，避免无必要的大结果。
- RDKit 输出是输入结构的计算结果，不证明该结构就是用户所称的物质，也不替代数据库核验。

## 推荐流程

1. 明确输入类型与研究目的；名称含糊时先查询并列出候选，不擅自选择。
2. 用 PubChem 获取身份与来源；需要结构核对时，再对确认的 SMILES 调用 RDKit。
3. 交叉检查分子式、InChIKey 和规范化 SMILES。数据库与本地结果不一致时保留双方输出并解释可能原因，如互变异构、立体化学、盐或电荷表示差异。
4. 回答中附 PubChem CID/链接，并区分“数据库报告值”和“RDKit 计算值”。保留有效数字，不伪造测量精度。
5. 若化合物进入实验记录，将 CID 或 DOI 等作为参考写入对应记录。

## 边界

- 基础描述符不能直接推出生物活性、毒性、反应可行性或安全性。
- 安全操作建议必须参考具体 SDS、SOP、浓度、用量和实验环境；不能仅凭分子结构给出安全保证。
- 不虚构数据库未返回的字段，不把计算描述符表述为实验测量值。
