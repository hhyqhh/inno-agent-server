import { StringEnum } from "@earendil-works/pi-ai";
import type { ToolRegistration } from "@earendil-works/pi-durable";
import { Type } from "typebox";
import { defineInnoTool } from "../../agent/inno-tool.js";
import { logger } from "../../logger.js";
import { resolveExperimentBackend, type ExperimentTarget } from "./backend.js";
import { EXPERIMENT_REFERENCE_KINDS, EXPERIMENT_STATUSES } from "./types.js";
import { validateExperimentCreate, validateExperimentPatch } from "./validation.js";

const ConditionSchema = Type.Object({
	name: Type.String({ minLength: 1, maxLength: 200, description: "Condition name, e.g. temperature or reaction time" }),
	value: Type.String({ minLength: 1, maxLength: 500, description: "Recorded value; keep the original observation" }),
	unit: Type.Optional(Type.String({ maxLength: 50, description: "Unit when applicable, e.g. °C, min, mM" })),
});

const ReferenceSchema = Type.Object({
	kind: StringEnum(EXPERIMENT_REFERENCE_KINDS),
	value: Type.String({ minLength: 1, maxLength: 1000, description: "DOI, PubChem CID/URL, HTTPS URL, workspace path, or session ID" }),
	label: Type.Optional(Type.String({ maxLength: 300 })),
});

const MutableFields = {
	status: Type.Optional(StringEnum(EXPERIMENT_STATUSES)),
	hypothesis: Type.Optional(Type.String({ maxLength: 20_000 })),
	protocol: Type.Optional(Type.String({ maxLength: 50_000 })),
	conditions: Type.Optional(Type.Array(ConditionSchema, { maxItems: 100 })),
	observations: Type.Optional(Type.String({ maxLength: 50_000, description: "Timestamped raw observations, not interpretations" })),
	results: Type.Optional(Type.String({ maxLength: 50_000, description: "Measurements, yields, spectra, analysis and uncertainty" })),
	conclusion: Type.Optional(Type.String({ maxLength: 50_000 })),
	tags: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 80 }), { maxItems: 30 })),
	references: Type.Optional(Type.Array(ReferenceSchema, { maxItems: 50 })),
};

export interface ExperimentToolOptions {
	target: ExperimentTarget;
	sessionId: string;
	isEnabled?: () => boolean;
}

function disabledResult() {
	return {
		content: [{ type: "text" as const, text: "实验记录记忆已在设置中关闭，当前不读取也不更新实验记录。" }],
		details: { disabled: true },
	};
}

export function createExperimentTools(options: ExperimentToolOptions): ToolRegistration[] {
	const backend = () => resolveExperimentBackend(options.target);
	const enabled = () => options.isEnabled?.() !== false;
	const operationId = (name: string, callId: string) => `${name}:${options.sessionId}:${callId}`;

	return [
		defineInnoTool({
			name: "list_experiments",
			label: "检索实验记录",
			description: "检索当前租户的科研实验记录。可按标题、目标、方案、观测、结果、标签等全文关键词和状态筛选；返回最近更新的记录摘要。",
			parameters: Type.Object({
				query: Type.Optional(Type.String({ maxLength: 500 })),
				status: Type.Optional(StringEnum(EXPERIMENT_STATUSES)),
				limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50, default: 10 })),
			}),
			async execute(params) {
				if (!enabled()) return disabledResult();
				const records = await backend().list({ query: params.query, status: params.status, limit: params.limit ?? 10 });
				const summaries = records.map((record) => ({
					id: record.id,
					title: record.title,
					status: record.status,
					objective: record.objective.slice(0, 500),
					tags: record.tags,
					version: record.version,
					updatedAt: record.updatedAt,
				}));
				return {
					content: [{ type: "text" as const, text: JSON.stringify({ experiments: summaries }, null, 2) }],
					details: { count: summaries.length, experiments: summaries },
				};
			},
		}),
		defineInnoTool({
			name: "get_experiment",
			label: "读取实验记录",
			description: "按实验 ID 读取完整实验记录，包括条件、原始观测、结果、结论和来源引用。修改记录前应先读取最新版本。",
			parameters: Type.Object({ experimentId: Type.String({ minLength: 1 }) }),
			async execute(params) {
				if (!enabled()) return disabledResult();
				const record = await backend().get(params.experimentId);
				if (!record) {
					return {
						content: [{ type: "text" as const, text: `未找到实验记录: ${params.experimentId}` }],
						details: { error: "not_found" },
						isError: true,
					};
				}
				return {
					content: [{ type: "text" as const, text: JSON.stringify(record, null, 2) }],
					details: { experiment: record },
				};
			},
		}),
		defineInnoTool({
			name: "create_experiment",
			label: "创建实验记录",
			description: "创建结构化科研实验记录。标题和目标必填；尽量记录假设、可复现方案、带单位的条件、原始观测、结果和来源。区分事实、推断与未测数据。",
			parameters: Type.Object({
				title: Type.String({ minLength: 1, maxLength: 300 }),
				objective: Type.String({ minLength: 1, maxLength: 20_000 }),
				...MutableFields,
			}),
			async execute(params, api) {
				if (!enabled()) return disabledResult();
				const input = validateExperimentCreate({ ...params, sessionId: options.sessionId });
				const mutation = await backend().create(input, operationId("create_experiment", api.callId));
				return {
					content: [{ type: "text" as const, text: `${mutation.duplicate ? "实验记录已恢复" : "实验记录已创建"}: ${mutation.record.id}（版本 ${mutation.record.version}）` }],
					details: { experiment: mutation.record, duplicate: mutation.duplicate },
				};
			},
		}),
		defineInnoTool({
			name: "update_experiment",
			label: "更新实验记录",
			description: "更新已有实验记录。必须先用 get_experiment 获取最新版本并传入 expectedVersion；适用于补充条件、逐步追加观测、录入结果或修改状态。归档请把 status 设为 archived。",
			parameters: Type.Object({
				experimentId: Type.String({ minLength: 1 }),
				expectedVersion: Type.Integer({ minimum: 1 }),
				title: Type.Optional(Type.String({ minLength: 1, maxLength: 300 })),
				objective: Type.Optional(Type.String({ minLength: 1, maxLength: 20_000 })),
				...MutableFields,
			}),
			async execute(params, api) {
				if (!enabled()) return disabledResult();
				const { experimentId, expectedVersion, ...fields } = params;
				const patch = validateExperimentPatch({ ...fields, expectedVersion });
				const mutation = await backend().update(experimentId, patch, operationId("update_experiment", api.callId));
				if (!mutation) {
					return {
						content: [{ type: "text" as const, text: `未找到实验记录: ${experimentId}` }],
						details: { error: "not_found" },
						isError: true,
					};
				}
				return {
					content: [{ type: "text" as const, text: `${mutation.duplicate ? "实验更新已恢复" : "实验记录已更新"}: ${experimentId}（版本 ${mutation.record.version}）` }],
					details: { experiment: mutation.record, duplicate: mutation.duplicate },
				};
			},
		}),
	];
}

/** Inject only bounded summaries; full records stay available through tools. */
export async function buildExperimentInstructions(
	baseInstructions: string,
	target: ExperimentTarget,
	enabled: boolean,
): Promise<string> {
	if (!enabled) return baseInstructions;
	const records = await resolveExperimentBackend(target).list({ limit: 8 });
	const summaries = records.map((record) => ({
		id: record.id,
		title: record.title,
		status: record.status,
		objective: record.objective.slice(0, 500),
		tags: record.tags,
		version: record.version,
		updatedAt: record.updatedAt,
	}));
	logger.debug({ recentExperiments: records.length }, "experiment context injected into durable instructions");
	return `${baseInstructions}\n\n## 最近实验记录（摘要）\n${JSON.stringify(summaries, null, 2)}\n\n需要完整条件、观测或结果时调用 get_experiment；不要仅凭摘要补全缺失数据。`;
}
