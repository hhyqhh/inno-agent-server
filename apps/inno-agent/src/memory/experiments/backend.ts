import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
	ExperimentConflictError,
	type ExperimentBackend,
	type ExperimentCreateInput,
	type ExperimentListOptions,
	type ExperimentMutation,
	type ExperimentPatch,
	type ExperimentRecord,
} from "./types.js";

export type ExperimentTarget = string | ExperimentBackend;
type ExperimentBackendResolver = (resolvedDir: string) => ExperimentBackend | null;

let resolver: ExperimentBackendResolver | null = null;
const backends = new Map<string, ExperimentBackend>();

/** Production maps virtual tenant paths to PostgreSQL; tests may use memory only. */
export function setExperimentBackendResolver(next: ExperimentBackendResolver | null): void {
	resolver = next;
	backends.clear();
}

export function experimentBackendFor(dataDir: string): ExperimentBackend {
	const key = resolve(dataDir);
	if (resolver) {
		const backend = resolver(key);
		if (!backend) throw new Error(`Experiment backend resolver could not map tenant path: ${key}`);
		return backend;
	}
	let backend = backends.get(key);
	if (!backend) {
		backend = new InMemoryExperimentBackend();
		backends.set(key, backend);
	}
	return backend;
}

export function resolveExperimentBackend(target: ExperimentTarget): ExperimentBackend {
	return typeof target === "string" ? experimentBackendFor(target) : target;
}

export function createExperimentRecord(input: ExperimentCreateInput, now = new Date()): ExperimentRecord {
	const timestamp = now.toISOString();
	return {
		id: randomUUID(),
		title: input.title,
		status: input.status ?? "planned",
		objective: input.objective,
		hypothesis: input.hypothesis ?? "",
		protocol: input.protocol ?? "",
		conditions: structuredClone(input.conditions ?? []),
		observations: input.observations ?? "",
		results: input.results ?? "",
		conclusion: input.conclusion ?? "",
		tags: [...(input.tags ?? [])],
		references: structuredClone(input.references ?? []),
		...(input.sessionId ? { sessionId: input.sessionId } : {}),
		version: 1,
		createdAt: timestamp,
		updatedAt: timestamp,
	};
}

export function applyExperimentPatch(record: ExperimentRecord, patch: ExperimentPatch, now = new Date()): ExperimentRecord {
	if (patch.expectedVersion !== undefined && patch.expectedVersion !== record.version) {
		throw new ExperimentConflictError(`Experiment ${record.id} is at version ${record.version}`);
	}
	const { expectedVersion: _expectedVersion, ...fields } = patch;
	return {
		...record,
		...structuredClone(fields),
		id: record.id,
		createdAt: record.createdAt,
		version: record.version + 1,
		updatedAt: now.toISOString(),
	};
}

/** Unit-test backend. Production always resolves to PgExperimentBackend. */
export class InMemoryExperimentBackend implements ExperimentBackend {
	private readonly records = new Map<string, ExperimentRecord>();
	private readonly operations = new Map<string, ExperimentRecord>();
	private chain: Promise<unknown> = Promise.resolve();

	private serialize<T>(operation: () => T): Promise<T> {
		const next = this.chain.catch(() => undefined).then(operation);
		this.chain = next;
		return next;
	}

	list(options: ExperimentListOptions = {}): Promise<ExperimentRecord[]> {
		return this.serialize(() => {
			const query = options.query?.toLocaleLowerCase();
			return [...this.records.values()]
				.filter((record) => !options.status || record.status === options.status)
				.filter((record) => !query || JSON.stringify(record).toLocaleLowerCase().includes(query))
				.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
				.slice(0, options.limit ?? 50)
				.map((record) => structuredClone(record));
		});
	}

	get(id: string): Promise<ExperimentRecord | null> {
		return this.serialize(() => structuredClone(this.records.get(id) ?? null));
	}

	create(input: ExperimentCreateInput, operationId?: string): Promise<ExperimentMutation> {
		return this.serialize(() => {
			if (operationId && this.operations.has(operationId)) {
				return { record: structuredClone(this.operations.get(operationId)!), duplicate: true };
			}
			const record = createExperimentRecord(input);
			this.records.set(record.id, record);
			if (operationId) this.operations.set(operationId, record);
			return { record: structuredClone(record), duplicate: false };
		});
	}

	update(id: string, patch: ExperimentPatch, operationId?: string): Promise<ExperimentMutation | null> {
		return this.serialize(() => {
			if (operationId && this.operations.has(operationId)) {
				return { record: structuredClone(this.operations.get(operationId)!), duplicate: true };
			}
			const current = this.records.get(id);
			if (!current) return null;
			const record = applyExperimentPatch(current, patch);
			this.records.set(id, record);
			if (operationId) this.operations.set(operationId, record);
			return { record: structuredClone(record), duplicate: false };
		});
	}

	delete(id: string): Promise<boolean> {
		return this.serialize(() => this.records.delete(id));
	}
}
