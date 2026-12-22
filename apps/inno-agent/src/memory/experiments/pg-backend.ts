import type { Pool, PoolClient } from "pg";
import { withTenantTransaction } from "../../tenants/schema.js";
import {
	applyExperimentPatch,
	createExperimentRecord,
} from "./backend.js";
import type {
	ExperimentBackend,
	ExperimentCreateInput,
	ExperimentListOptions,
	ExperimentMutation,
	ExperimentPatch,
	ExperimentRecord,
} from "./types.js";

function searchText(record: ExperimentRecord): string {
	return JSON.stringify(record).toLocaleLowerCase();
}

/** PostgreSQL experiment memory. Every statement is scoped by tenant ID. */
export class PgExperimentBackend implements ExperimentBackend {
	constructor(
		private readonly pool: Pool,
		private readonly tenantId: string,
	) {}

	private async runTx<T>(operation: (client: PoolClient) => Promise<T>): Promise<T> {
		const client = await this.pool.connect();
		try {
			return await withTenantTransaction(client, () => operation(client));
		} finally {
			client.release();
		}
	}

	private async runMutation(
		operationId: string | undefined,
		operation: (client: PoolClient) => Promise<ExperimentRecord | null>,
	): Promise<ExperimentMutation | null> {
		return this.runTx(async (client) => {
			if (operationId) {
				await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`${this.tenantId}:${operationId}`]);
				const previous = await client.query<{ record: ExperimentRecord }>(
					"SELECT record FROM experiment_operations WHERE tenant_id = $1 AND operation_id = $2",
					[this.tenantId, operationId],
				);
				if (previous.rows[0]) return { record: previous.rows[0].record, duplicate: true };
			}
			const record = await operation(client);
			if (!record) return null;
			if (operationId) {
				await client.query(
					"INSERT INTO experiment_operations (tenant_id, operation_id, record) VALUES ($1, $2, $3::jsonb)",
					[this.tenantId, operationId, JSON.stringify(record)],
				);
			}
			return { record, duplicate: false };
		});
	}

	async list(options: ExperimentListOptions = {}): Promise<ExperimentRecord[]> {
		const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
		const query = options.query?.trim().toLocaleLowerCase() || null;
		const result = await this.pool.query<{ record: ExperimentRecord }>(
			`SELECT record FROM experiment_records
			 WHERE tenant_id = $1
			   AND ($2::text IS NULL OR status = $2)
			   AND ($3::text IS NULL OR position($3 in search_text) > 0)
			 ORDER BY updated_at DESC, id ASC
			 LIMIT $4`,
			[this.tenantId, options.status ?? null, query, limit],
		);
		return result.rows.map((row) => row.record);
	}

	async get(id: string): Promise<ExperimentRecord | null> {
		const result = await this.pool.query<{ record: ExperimentRecord }>(
			"SELECT record FROM experiment_records WHERE tenant_id = $1 AND id = $2",
			[this.tenantId, id],
		);
		return result.rows[0]?.record ?? null;
	}

	async create(input: ExperimentCreateInput, operationId?: string): Promise<ExperimentMutation> {
		const result = await this.runMutation(operationId, async (client) => {
			const record = createExperimentRecord(input);
			await client.query(
				`INSERT INTO experiment_records (tenant_id, id, status, search_text, record, version, created_at, updated_at)
				 VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $7)`,
				[this.tenantId, record.id, record.status, searchText(record), JSON.stringify(record), record.version, record.createdAt],
			);
			return record;
		});
		if (!result) throw new Error("Experiment insert returned no record");
		return result;
	}

	async update(id: string, patch: ExperimentPatch, operationId?: string): Promise<ExperimentMutation | null> {
		return this.runMutation(operationId, async (client) => {
			const current = await client.query<{ record: ExperimentRecord }>(
				"SELECT record FROM experiment_records WHERE tenant_id = $1 AND id = $2 FOR UPDATE",
				[this.tenantId, id],
			);
			if (!current.rows[0]) return null;
			const record = applyExperimentPatch(current.rows[0].record, patch);
			await client.query(
				`UPDATE experiment_records
				 SET status = $4, search_text = $5, record = $6::jsonb, version = $7, updated_at = $8
				 WHERE tenant_id = $1 AND id = $2 AND version = $3`,
				[this.tenantId, id, current.rows[0].record.version, record.status, searchText(record), JSON.stringify(record), record.version, record.updatedAt],
			);
			return record;
		});
	}

	async delete(id: string): Promise<boolean> {
		const result = await this.pool.query(
			"DELETE FROM experiment_records WHERE tenant_id = $1 AND id = $2",
			[this.tenantId, id],
		);
		return result.rowCount === 1;
	}
}
