import initRDKitModuleImport, { type MainModule, type Mol } from "@rdkit/rdkit";
import { StringEnum } from "@earendil-works/pi-ai";
import type { ToolRegistration } from "@earendil-works/pi-durable";
import { Type } from "typebox";
import { logger } from "../logger.js";
import { searchCrossrefWorks } from "../research/crossref.js";
import { lookupPubChemCompound } from "../research/pubchem.js";
import { defineInnoTool } from "./inno-tool.js";

let rdkitPromise: Promise<MainModule> | undefined;
const initRDKitModule = initRDKitModuleImport as unknown as (options?: unknown) => Promise<MainModule>;

function loadRDKit(): Promise<MainModule> {
	const pending = rdkitPromise ?? initRDKitModule().catch((error: unknown) => {
		rdkitPromise = undefined;
		throw error;
	});
	rdkitPromise = pending;
	return pending;
}

function withMol<T>(mol: Mol | null, operation: (mol: Mol) => T): T {
	if (!mol || !mol.is_valid()) {
		mol?.delete();
		throw new Error("RDKit could not parse the SMILES string");
	}
	try {
		return operation(mol);
	} finally {
		mol.delete();
	}
}

export async function analyzeMolecule(smiles: string, includeSvg = false) {
	const normalized = smiles.trim();
	if (!normalized || normalized.length > 5000) throw new Error("SMILES must contain 1-5000 characters");
	const rdkit = await loadRDKit();
	return withMol(rdkit.get_mol(normalized), (mol) => {
		const rawDescriptors = JSON.parse(mol.get_descriptors()) as unknown;
		const descriptors: Record<string, number> = {};
		if (rawDescriptors && typeof rawDescriptors === "object" && !Array.isArray(rawDescriptors)) {
			for (const [key, value] of Object.entries(rawDescriptors)) {
				if (typeof value === "number" && Number.isFinite(value)) descriptors[key] = value;
			}
		}
		const inchi = mol.get_inchi();
		return {
			canonicalSmiles: mol.get_smiles(),
			inchi,
			inchiKey: rdkit.get_inchikey_for_inchi(inchi),
			atomCount: mol.get_num_atoms(),
			bondCount: mol.get_num_bonds(),
			descriptors,
			...(includeSvg ? { svg: mol.get_svg(600, 400) } : {}),
			engine: `RDKit ${rdkit.version()}`,
		};
	});
}

function toolError(message: string, details: Record<string, unknown> = {}) {
	return {
		content: [{ type: "text" as const, text: message }],
		details: { error: "chemistry_tool_failed", ...details },
		isError: true,
	};
}

export function createChemistryTools(): ToolRegistration[] {
	return [
		defineInnoTool({
			name: "chemistry_compound_lookup",
			label: "查询化合物 (PubChem)",
			description: "通过 NIH PubChem PUG REST 查询化合物权威元数据。支持名称、CID、InChIKey 或分子式；返回分子式、分子量、IUPAC 名称、SMILES、InChIKey 与常用描述符，并附来源。无 API Key 要求。",
			parameters: Type.Object({
				query: Type.String({ minLength: 1, maxLength: 500, description: "Compound name, CID, InChIKey, or molecular formula" }),
				namespace: Type.Optional(StringEnum(["name", "cid", "inchikey", "formula"] as const, { description: "Query namespace; defaults to name" })),
			}),
			async execute(params) {
				try {
					const compound = await lookupPubChemCompound(params.query, params.namespace ?? "name");
					if (!compound) return toolError(`PubChem 未找到化合物: ${params.query}`, { error: "not_found" });
					return {
						content: [{ type: "text" as const, text: JSON.stringify(compound, null, 2) }],
						details: { compound },
					};
				} catch (error) {
					logger.warn({ err: error, namespace: params.namespace ?? "name" }, "PubChem compound lookup failed");
					return toolError(`PubChem 查询失败：${error instanceof Error ? error.message : String(error)}`);
				}
			},
		}),
		defineInnoTool({
			name: "chemistry_analyze_molecule",
			label: "分析分子结构 (RDKit)",
			description: "在本地用 RDKit WebAssembly 校验 SMILES，计算规范化 SMILES、InChI、InChIKey 和分子描述符。适合结构核对与后续计算；不替代 PubChem 等数据库的来源核验。",
			parameters: Type.Object({
				smiles: Type.String({ minLength: 1, maxLength: 5000 }),
				includeSvg: Type.Optional(Type.Boolean({ description: "Include a 2D SVG depiction in the result; defaults to false" })),
			}),
			async execute(params) {
				try {
					const analysis = await analyzeMolecule(params.smiles, params.includeSvg ?? false);
					return {
						content: [{ type: "text" as const, text: JSON.stringify(analysis, null, 2) }],
						details: { analysis },
					};
				} catch (error) {
					logger.warn({ err: error }, "RDKit molecule analysis failed");
					return toolError(`RDKit 结构分析失败：${error instanceof Error ? error.message : String(error)}`);
				}
			},
		}),
		defineInnoTool({
			name: "chemistry_literature_search",
			label: "检索科研文献 (Crossref)",
			description: "通过 Crossref 检索论文元数据；query 可输入研究主题、标题、作者或完整 DOI。返回 DOI、标题、作者、年份、期刊和可核验链接。元数据检索不等于阅读全文，不得据此编造实验结论。",
			parameters: Type.Object({
				query: Type.String({ minLength: 1, maxLength: 500 }),
				rows: Type.Optional(Type.Integer({ minimum: 1, maximum: 10, default: 5 })),
				fromYear: Type.Optional(Type.Integer({ minimum: 1000, maximum: 9999, description: "Only return works published on or after January 1 of this year" })),
			}),
			async execute(params) {
				try {
					const works = await searchCrossrefWorks(params.query, params.rows ?? 5, params.fromYear);
					return {
						content: [{ type: "text" as const, text: JSON.stringify({ works }, null, 2) }],
						details: { count: works.length, works },
					};
				} catch (error) {
					logger.warn({ err: error }, "Crossref literature search failed");
					return toolError(`Crossref 文献检索失败：${error instanceof Error ? error.message : String(error)}`);
				}
			},
		}),
		defineInnoTool({
			name: "chemistry_dilution_calculator",
			label: "计算溶液稀释",
			description: "按 C1V1=C2V2 计算储备液体积和稀释剂体积。浓度使用同一单位，体积使用同一单位；仅做算术，不判断具体化学品的安全操作条件。",
			parameters: Type.Object({
				stockConcentration: Type.Number({ exclusiveMinimum: 0, description: "C1" }),
				targetConcentration: Type.Number({ exclusiveMinimum: 0, description: "C2, must be lower than C1" }),
				finalVolume: Type.Number({ exclusiveMinimum: 0, description: "V2" }),
				concentrationUnit: Type.Optional(Type.String({ maxLength: 30, default: "mol/L" })),
				volumeUnit: Type.Optional(Type.String({ maxLength: 20, default: "mL" })),
			}),
			async execute(params) {
				if (params.targetConcentration > params.stockConcentration) {
					return toolError("目标浓度不能高于储备液浓度；这不是稀释。", { error: "invalid_concentrations" });
				}
				const stockVolume = params.targetConcentration * params.finalVolume / params.stockConcentration;
				const result = {
					stockVolume,
					diluentVolume: params.finalVolume - stockVolume,
					volumeUnit: params.volumeUnit ?? "mL",
					concentrationUnit: params.concentrationUnit ?? "mol/L",
					equation: "C1V1 = C2V2",
					note: "体积按理想加和估算；实际配制应按实验室 SOP 定容，而不是简单相加体积。",
				};
				return {
					content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
					details: result,
				};
			},
		}),
	];
}
