export const EXPERIMENT_STATUSES = ["planned", "running", "completed", "failed", "archived"] as const;
export type ExperimentStatus = (typeof EXPERIMENT_STATUSES)[number];

export const EXPERIMENT_REFERENCE_KINDS = ["doi", "pubchem", "url", "file", "session"] as const;
export type ExperimentReferenceKind = (typeof EXPERIMENT_REFERENCE_KINDS)[number];

export interface ExperimentCondition {
	name: string;
	value: string;
	unit?: string;
}

export interface ExperimentReference {
	kind: ExperimentReferenceKind;
	value: string;
	label?: string;
}

/** Tenant-scoped electronic lab notebook entry. Timestamps are ISO 8601. */
export interface ExperimentRecord {
	id: string;
	title: string;
	status: ExperimentStatus;
	objective: string;
	hypothesis: string;
	protocol: string;
	conditions: ExperimentCondition[];
	observations: string;
	results: string;
	conclusion: string;
	tags: string[];
	references: ExperimentReference[];
	sessionId?: string;
	version: number;
	createdAt: string;
	updatedAt: string;
}

export interface ExperimentCreateInput {
	title: string;
	objective: string;
	status?: ExperimentStatus;
	hypothesis?: string;
	protocol?: string;
	conditions?: ExperimentCondition[];
	observations?: string;
	results?: string;
	conclusion?: string;
	tags?: string[];
	references?: ExperimentReference[];
	sessionId?: string;
}

export type ExperimentPatch = Partial<Omit<ExperimentCreateInput, "title" | "objective">> & {
	title?: string;
	objective?: string;
	/** Reject a write based on a stale detail view. */
	expectedVersion?: number;
};

export interface ExperimentListOptions {
	query?: string;
	status?: ExperimentStatus;
	limit?: number;
}

export interface ExperimentMutation {
	record: ExperimentRecord;
	duplicate: boolean;
}

export interface ExperimentBackend {
	list(options?: ExperimentListOptions): Promise<ExperimentRecord[]>;
	get(id: string): Promise<ExperimentRecord | null>;
	create(input: ExperimentCreateInput, operationId?: string): Promise<ExperimentMutation>;
	update(id: string, patch: ExperimentPatch, operationId?: string): Promise<ExperimentMutation | null>;
	delete(id: string): Promise<boolean>;
}

export class ExperimentValidationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ExperimentValidationError";
	}
}

export class ExperimentConflictError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ExperimentConflictError";
	}
}
