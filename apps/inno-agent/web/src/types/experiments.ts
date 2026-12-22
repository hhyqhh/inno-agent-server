export type ExperimentStatus = "planned" | "running" | "completed" | "failed" | "archived";
export type ExperimentReferenceKind = "doi" | "pubchem" | "url" | "file" | "session";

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

export type ExperimentUpdateInput = Partial<ExperimentCreateInput> & { expectedVersion?: number };

export interface ExperimentListOptions {
	query?: string;
	status?: ExperimentStatus;
	limit?: number;
}
