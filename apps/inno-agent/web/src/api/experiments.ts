import { apiFetch } from "./client.js";
import type {
	ExperimentCreateInput,
	ExperimentListOptions,
	ExperimentRecord,
	ExperimentUpdateInput,
} from "../types/experiments.js";

export async function listExperiments(options: ExperimentListOptions = {}): Promise<ExperimentRecord[]> {
	const params = new URLSearchParams();
	if (options.query?.trim()) params.set("query", options.query.trim());
	if (options.status) params.set("status", options.status);
	if (options.limit) params.set("limit", String(options.limit));
	const suffix = params.size ? `?${params.toString()}` : "";
	const response = await apiFetch<{ experiments: ExperimentRecord[] }>(`/api/experiments${suffix}`);
	return response.experiments;
}

export async function getExperiment(id: string): Promise<ExperimentRecord> {
	return apiFetch<ExperimentRecord>(`/api/experiments/${encodeURIComponent(id)}`);
}

export async function createExperiment(input: ExperimentCreateInput): Promise<ExperimentRecord> {
	return apiFetch<ExperimentRecord>("/api/experiments", { method: "POST", body: JSON.stringify(input) });
}

export async function updateExperiment(id: string, input: ExperimentUpdateInput): Promise<ExperimentRecord> {
	return apiFetch<ExperimentRecord>(`/api/experiments/${encodeURIComponent(id)}`, {
		method: "PATCH",
		body: JSON.stringify(input),
	});
}

export async function deleteExperiment(id: string): Promise<void> {
	await apiFetch(`/api/experiments/${encodeURIComponent(id)}`, { method: "DELETE" });
}
