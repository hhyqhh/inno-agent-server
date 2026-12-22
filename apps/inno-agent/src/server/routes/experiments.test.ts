import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { setExperimentBackendResolver } from "../../memory/experiments/backend.js";
import type { TenantStore } from "../../tenants/store.js";
import { setRequestTenant } from "../../tenants/http.js";
import { handleExperimentRoutes } from "./experiments.js";

const dataDir = "/virtual-experiment-test";
const tenantStore = {} as TenantStore;

function request(tenantId: string, body?: unknown): IncomingMessage {
	const req = Object.assign(Readable.from(body === undefined ? [] : [JSON.stringify(body)]), { headers: {} }) as IncomingMessage;
	setRequestTenant(req, { tenantId, userId: `${tenantId}-user`, role: "owner" }, tenantStore);
	return req;
}

async function invoke(method: string, url: string, tenantId = "tenant-a", body?: unknown) {
	const req = request(tenantId, body);
	let status = 0;
	let text = "";
	const res = {
		writeHead(nextStatus: number) { status = nextStatus; return this; },
		end(chunk?: string) { text = chunk ?? ""; return this; },
	} as unknown as ServerResponse;
	const handled = await handleExperimentRoutes(req, res, method, url, { dataDir });
	return { handled, status, body: text ? JSON.parse(text) as any : null };
}

afterEach(() => setExperimentBackendResolver(null));

describe("experiment routes", () => {
	it("supports CRUD, filtering and optimistic version conflicts", async () => {
		const created = await invoke("POST", "/api/experiments", "tenant-a", {
			title: "Catalysis trial",
			objective: "Compare two catalysts",
			tags: ["catalysis"],
		});
		expect(created.status).toBe(201);
		const id = created.body.id as string;

		const listed = await invoke("GET", "/api/experiments?query=CATALYSIS&status=planned&limit=10");
		expect(listed.body.experiments).toHaveLength(1);
		expect((await invoke("GET", `/api/experiments/${id}`)).body.title).toBe("Catalysis trial");

		const updated = await invoke("PATCH", `/api/experiments/${id}`, "tenant-a", {
			expectedVersion: 1,
			status: "running",
			observations: "No color change after 10 min",
		});
		expect(updated.status).toBe(200);
		expect(updated.body.version).toBe(2);
		expect((await invoke("PATCH", `/api/experiments/${id}`, "tenant-a", { expectedVersion: 1, status: "failed" })).status).toBe(409);
		expect((await invoke("DELETE", `/api/experiments/${id}`)).status).toBe(200);
		expect((await invoke("GET", `/api/experiments/${id}`)).status).toBe(404);
	});

	it("does not expose another tenant's records and validates inputs", async () => {
		const created = await invoke("POST", "/api/experiments", "tenant-a", { title: "Private", objective: "Tenant A only" });
		const id = created.body.id as string;
		expect((await invoke("GET", `/api/experiments/${id}`, "tenant-b")).status).toBe(404);
		expect((await invoke("PATCH", `/api/experiments/${id}`, "tenant-b", { status: "failed" })).status).toBe(404);
		expect((await invoke("DELETE", `/api/experiments/${id}`, "tenant-b")).status).toBe(404);
		expect((await invoke("POST", "/api/experiments", "tenant-a", { title: "", objective: "missing title" })).status).toBe(400);
		expect((await invoke("GET", "/api/experiments?limit=1000")).status).toBe(400);
	});
});
