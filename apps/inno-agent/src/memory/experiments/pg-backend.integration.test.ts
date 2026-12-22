import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { readAuthRuntimeConfig } from "../../auth/config.js";
import { migrateAuthDatabase } from "../../auth/migration.js";
import { startTemporaryPostgres, type TemporaryPostgres } from "../../db/test-postgres.js";
import { TenantStore, type TenantContext } from "../../tenants/store.js";
import { migrateTenantDatabase } from "../../tenants/schema.js";
import { PgExperimentBackend } from "./pg-backend.js";
import { ExperimentConflictError } from "./types.js";

let postgres: TemporaryPostgres;
let pool: Pool;
let store: TenantStore;
let tenantA: TenantContext;
let tenantB: TenantContext;

beforeAll(async () => {
	postgres = await startTemporaryPostgres();
	await migrateAuthDatabase(readAuthRuntimeConfig({
		INNO_AUTH_MODE: "better-auth",
		DATABASE_URL: postgres.databaseUrl,
		BETTER_AUTH_SECRET: "experiment-integration-secret-at-least-32-characters",
		BETTER_AUTH_URL: "http://127.0.0.1",
	}));
	pool = new Pool({ connectionString: postgres.databaseUrl });
	await migrateTenantDatabase(pool);
	store = new TenantStore(pool);
	for (const id of ["experiment-user-a", "experiment-user-b"]) {
		await pool.query(
			`INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
			 VALUES ($1, $2, $3, false, NOW(), NOW())`,
			[id, id, `${id}@example.com`],
		);
	}
	tenantA = await store.ensurePersonalTenant("experiment-user-a");
	tenantB = await store.ensurePersonalTenant("experiment-user-b");
});

afterAll(async () => {
	await pool?.end();
	await postgres?.close();
});

describe("PostgreSQL experiment memory", () => {
	it("enforces tenant isolation, optimistic versions and replay idempotency", async () => {
		const a = new PgExperimentBackend(pool, tenantA.tenantId);
		const b = new PgExperimentBackend(pool, tenantB.tenantId);
		const created = await a.create({
			title: "Solvent screening",
			objective: "Compare ethyl acetate and ethanol",
			tags: ["green-chemistry"],
		}, "session-a:create-1");
		const replay = await a.create({
			title: "Solvent screening",
			objective: "Compare ethyl acetate and ethanol",
		}, "session-a:create-1");
		expect(replay.record.id).toBe(created.record.id);
		expect(replay.duplicate).toBe(true);
		expect(await a.list({ query: "GREEN-CHEMISTRY" })).toHaveLength(1);
		expect(await b.get(created.record.id)).toBeNull();
		expect(await b.list({ query: "Solvent" })).toEqual([]);

		const updated = await a.update(created.record.id, {
			expectedVersion: 1,
			status: "running",
			observations: "Both solutions were clear at 25 °C",
		}, "session-a:update-1");
		expect(updated?.record.version).toBe(2);
		const updateReplay = await a.update(created.record.id, {
			expectedVersion: 1,
			status: "failed",
		}, "session-a:update-1");
		expect(updateReplay?.record.status).toBe("running");
		expect(updateReplay?.duplicate).toBe(true);
		await expect(a.update(created.record.id, { expectedVersion: 1, status: "failed" })).rejects.toBeInstanceOf(ExperimentConflictError);
		expect(await b.update(created.record.id, { status: "failed" })).toBeNull();
		expect(await b.delete(created.record.id)).toBe(false);
		expect((await a.get(created.record.id))?.status).toBe("running");
	});
});
