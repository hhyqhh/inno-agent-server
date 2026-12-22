import {
	EXPERIMENT_REFERENCE_KINDS,
	EXPERIMENT_STATUSES,
	ExperimentValidationError,
	type ExperimentCondition,
	type ExperimentCreateInput,
	type ExperimentPatch,
	type ExperimentReference,
	type ExperimentStatus,
} from "./types.js";

function text(value: unknown, field: string, max: number, required = false): string {
	if (value === undefined || value === null) {
		if (required) throw new ExperimentValidationError(`${field} is required`);
		return "";
	}
	if (typeof value !== "string") throw new ExperimentValidationError(`${field} must be a string`);
	const normalized = value.trim();
	if (required && !normalized) throw new ExperimentValidationError(`${field} is required`);
	if (normalized.length > max) throw new ExperimentValidationError(`${field} exceeds ${max} characters`);
	if (normalized.includes("\0")) throw new ExperimentValidationError(`${field} contains a NUL character`);
	return normalized;
}

function status(value: unknown): ExperimentStatus | undefined {
	if (value === undefined) return undefined;
	if (typeof value !== "string" || !EXPERIMENT_STATUSES.includes(value as ExperimentStatus)) {
		throw new ExperimentValidationError(`status must be one of ${EXPERIMENT_STATUSES.join(", ")}`);
	}
	return value as ExperimentStatus;
}

function conditions(value: unknown): ExperimentCondition[] | undefined {
	if (value === undefined) return undefined;
	if (!Array.isArray(value) || value.length > 100) throw new ExperimentValidationError("conditions must be an array of at most 100 items");
	return value.map((item, index) => {
		if (!item || typeof item !== "object" || Array.isArray(item)) throw new ExperimentValidationError(`conditions[${index}] must be an object`);
		const input = item as Record<string, unknown>;
		const unit = text(input.unit, `conditions[${index}].unit`, 50);
		return {
			name: text(input.name, `conditions[${index}].name`, 200, true),
			value: text(input.value, `conditions[${index}].value`, 500, true),
			...(unit ? { unit } : {}),
		};
	});
}

function tags(value: unknown): string[] | undefined {
	if (value === undefined) return undefined;
	if (!Array.isArray(value) || value.length > 30) throw new ExperimentValidationError("tags must be an array of at most 30 strings");
	return [...new Set(value.map((item, index) => text(item, `tags[${index}]`, 80, true)))];
}

function references(value: unknown): ExperimentReference[] | undefined {
	if (value === undefined) return undefined;
	if (!Array.isArray(value) || value.length > 50) throw new ExperimentValidationError("references must be an array of at most 50 items");
	return value.map((item, index) => {
		if (!item || typeof item !== "object" || Array.isArray(item)) throw new ExperimentValidationError(`references[${index}] must be an object`);
		const input = item as Record<string, unknown>;
		if (typeof input.kind !== "string" || !EXPERIMENT_REFERENCE_KINDS.includes(input.kind as ExperimentReference["kind"])) {
			throw new ExperimentValidationError(`references[${index}].kind is invalid`);
		}
		const kind = input.kind as ExperimentReference["kind"];
		const referenceValue = text(input.value, `references[${index}].value`, 1000, true);
		if (kind === "url" && !referenceValue.startsWith("https://")) {
			throw new ExperimentValidationError(`references[${index}].value must use HTTPS`);
		}
		const label = text(input.label, `references[${index}].label`, 300);
		return { kind, value: referenceValue, ...(label ? { label } : {}) };
	});
}

function optionalSessionId(value: unknown): string | undefined {
	if (value === undefined) return undefined;
	return text(value, "sessionId", 200, true);
}

export function validateExperimentCreate(input: unknown): ExperimentCreateInput {
	if (!input || typeof input !== "object" || Array.isArray(input)) throw new ExperimentValidationError("request body must be an object");
	const body = input as Record<string, unknown>;
	const nextStatus = status(body.status);
	const nextConditions = conditions(body.conditions);
	const nextTags = tags(body.tags);
	const nextReferences = references(body.references);
	const nextSessionId = optionalSessionId(body.sessionId);
	return {
		title: text(body.title, "title", 300, true),
		objective: text(body.objective, "objective", 20_000, true),
		...(nextStatus ? { status: nextStatus } : {}),
		...(body.hypothesis !== undefined ? { hypothesis: text(body.hypothesis, "hypothesis", 20_000) } : {}),
		...(body.protocol !== undefined ? { protocol: text(body.protocol, "protocol", 50_000) } : {}),
		...(nextConditions ? { conditions: nextConditions } : {}),
		...(body.observations !== undefined ? { observations: text(body.observations, "observations", 50_000) } : {}),
		...(body.results !== undefined ? { results: text(body.results, "results", 50_000) } : {}),
		...(body.conclusion !== undefined ? { conclusion: text(body.conclusion, "conclusion", 50_000) } : {}),
		...(nextTags ? { tags: nextTags } : {}),
		...(nextReferences ? { references: nextReferences } : {}),
		...(nextSessionId ? { sessionId: nextSessionId } : {}),
	};
}

export function validateExperimentPatch(input: unknown): ExperimentPatch {
	if (!input || typeof input !== "object" || Array.isArray(input)) throw new ExperimentValidationError("request body must be an object");
	const body = input as Record<string, unknown>;
	const patch: ExperimentPatch = {};
	if (body.title !== undefined) patch.title = text(body.title, "title", 300, true);
	if (body.objective !== undefined) patch.objective = text(body.objective, "objective", 20_000, true);
	const nextStatus = status(body.status);
	if (nextStatus) patch.status = nextStatus;
	for (const field of ["hypothesis", "protocol", "observations", "results", "conclusion"] as const) {
		if (body[field] !== undefined) patch[field] = text(body[field], field, field === "hypothesis" ? 20_000 : 50_000);
	}
	const nextConditions = conditions(body.conditions);
	if (nextConditions) patch.conditions = nextConditions;
	const nextTags = tags(body.tags);
	if (nextTags) patch.tags = nextTags;
	const nextReferences = references(body.references);
	if (nextReferences) patch.references = nextReferences;
	const nextSessionId = optionalSessionId(body.sessionId);
	if (nextSessionId) patch.sessionId = nextSessionId;
	if (body.expectedVersion !== undefined) {
		if (!Number.isInteger(body.expectedVersion) || (body.expectedVersion as number) < 1) {
			throw new ExperimentValidationError("expectedVersion must be a positive integer");
		}
		patch.expectedVersion = body.expectedVersion as number;
	}
	if (Object.keys(patch).length === 0) throw new ExperimentValidationError("provide at least one field to update");
	return patch;
}

export function validateExperimentListQuery(params: URLSearchParams): { query?: string; status?: ExperimentStatus; limit: number } {
	const query = params.get("query")?.trim() || undefined;
	if (query && query.length > 500) throw new ExperimentValidationError("query exceeds 500 characters");
	const rawStatus = params.get("status") || undefined;
	const nextStatus = status(rawStatus);
	const rawLimit = params.get("limit");
	const limit = rawLimit === null ? 50 : Number(rawLimit);
	if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new ExperimentValidationError("limit must be an integer from 1 to 100");
	return { ...(query ? { query } : {}), ...(nextStatus ? { status: nextStatus } : {}), limit };
}
