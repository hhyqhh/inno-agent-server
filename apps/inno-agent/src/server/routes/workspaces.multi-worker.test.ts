import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import type { IncomingMessage as HttpReq, ServerResponse } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { RuntimePaths } from "../../runtime.js";
import { setRequestTenant } from "../../tenants/http.js";
import type { TenantStore } from "../../tenants/store.js";
import { FileStateKv } from "../../tenants/state-store.js";
import { MemoryObjectStore } from "../../object-store/object-store.js";
import { FakeTenantStore, ctxA } from "../../workspace/fake-tenant-store.js";
import { TEMP_WORKSPACE_ID, WorkspaceRegistry, type WorkspaceMeta } from "../../workspace/workspace-registry.js";
import { WorkspaceReplica } from "../../workspace/workspace-replica.js";
import { handleWorkspacesRoutes, type WorkspacesRouteContext } from "./workspaces.js";

function fakeReq(payload?: unknown): HttpReq & PassThrough {
	const stream = new PassThrough() as HttpReq & PassThrough;
	stream.headers = {};
	stream.end(payload === undefined ? undefined : JSON.stringify(payload));
	return stream;
}

function fakeRes(): ServerResponse & { statusCode: number; body: () => unknown } {
	let body = "";
	const res = {
		statusCode: 0,
		writeHead(status: number) {
			res.statusCode = status;
			return res;
		},
		end(chunk?: string) {
			body = chunk ?? "";
			return res;
		},
		body: () => (body ? JSON.parse(body) : undefined),
	} as unknown as ServerResponse & { statusCode: number; body: () => unknown };
	return res;
}

interface Worker {
	registry: WorkspaceRegistry;
	replica: WorkspaceReplica;
	ctx: WorkspacesRouteContext;
}

const tenantId = ctxA.tenantId;
const tenantTmpId = `tmp-${tenantId}`;

let dir: string;
let objects: MemoryObjectStore;
let store: FakeTenantStore;
let catalog: Map<string, string>;
let workerA: Worker;
let workerB: Worker;

function durableSessionsMock() {
	return {
		get: async (_req: unknown, id: string) => {
			const workspaceId = catalog.get(id);
			return workspaceId ? { id, workspaceId, messageCount: 1 } : undefined;
		},
		rebindWorkspace: async (_req: unknown, id: string, workspaceId: string) => {
			catalog.set(id, workspaceId);
			await store.setDurableSessionWorkspace(ctxA, id, workspaceId);
			return { id, workspaceId };
		},
	};
}

function makeWorker(label: string): Worker {
	const workspaceRoot = join(dir, label, "workspaces");
	const dataRoot = join(dir, label, "data");
	const registry = new WorkspaceRegistry(workspaceRoot);
	registry.ensureBootstrapped();
	const replica = new WorkspaceReplica(objects, store as unknown as TenantStore, registry);
	const ctx: WorkspacesRouteContext = {
		workspaceRegistry: registry,
		stateKv: new FileStateKv(dataRoot),
		paths: {} as RuntimePaths,
		tenantStore: store as unknown as TenantStore,
		installSkillZip: () => { throw new Error("not used"); },
		installSkillMarkdown: () => { throw new Error("not used"); },
		importWorkspaceZip: () => { throw new Error("not used"); },
		scheduleSkillsReload: () => undefined,
		durableSessions: durableSessionsMock() as never,
		workspaceReplica: replica,
	};
	return { registry, replica, ctx };
}

function withTenant(req: HttpReq): HttpReq {
	setRequestTenant(req, ctxA, store as unknown as TenantStore);
	return req;
}

async function createReplicatedWorkspace(worker: Worker, name: string, files: Record<string, string> = {}): Promise<WorkspaceMeta> {
	const ws = worker.registry.createWorkspace({ name });
	const root = worker.registry.resolveWorkspaceDir(ws.id)!;
	for (const [rel, content] of Object.entries(files)) {
		const target = join(root, rel);
		mkdirSync(dirname(target), { recursive: true });
		writeFileSync(target, content);
	}
	await worker.replica.replicateWorkspace(ctxA, ws);
	await worker.replica.push(ctxA, ws.id, root);
	return ws;
}

async function seedSession(sessionId: string, workspaceId: string): Promise<void> {
	catalog.set(sessionId, workspaceId);
	await store.setDurableSessionWorkspace(ctxA, sessionId, workspaceId);
	await store.setSessionWorkspace(ctxA, sessionId, workspaceId);
}

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "inno-multi-worker-"));
	objects = new MemoryObjectStore();
	store = new FakeTenantStore();
	catalog = new Map();
	workerA = makeWorker("worker-a");
	workerB = makeWorker("worker-b");
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

describe("multi-worker workspace consistency", () => {
	it("lists a cold worker's workspaces from PG without pulling files, then pulls on first real access", async () => {
		const ws = await createReplicatedWorkspace(workerA, "项目工作区", { "notes/plan.md": "plan v1" });
		const sessionId = "durable-session-1";
		workerA.registry.bindSession(sessionId, ws.id);
		await seedSession(sessionId, ws.id);

		const coldRoot = join(dir, "worker-b", "workspaces");
		expect(workerB.registry.getWorkspace(ws.id)).toBeNull();
		expect(existsSync(join(coldRoot, ws.relPath))).toBe(false);

		const listRes = fakeRes();
		await handleWorkspacesRoutes(withTenant(fakeReq()), listRes, "GET", "/api/workspaces", workerB.ctx);
		expect(listRes.statusCode).toBe(200);
		const listed = listRes.body() as Array<{ id: string; sessionIds: string[] }>;
		expect(listed.find((item) => item.id === ws.id)?.sessionIds).toContain(sessionId);

		// Listing is PG-only: it neither adopts the workspace nor pulls its files.
		expect(workerB.registry.getWorkspace(ws.id)).toBeNull();
		expect(existsSync(join(coldRoot, ws.relPath))).toBe(false);

		// The first real access materializes the workspace and restores files.
		const getRes = fakeRes();
		await handleWorkspacesRoutes(withTenant(fakeReq()), getRes, "GET", `/api/sessions/${sessionId}/workspace`, workerB.ctx);
		expect(getRes.statusCode).toBe(200);
		expect(getRes.body()).toMatchObject({ sessionId, workspaceId: ws.id });
		expect(readFileSync(join(coldRoot, ws.relPath, "notes", "plan.md"), "utf8")).toBe("plan v1");
	});

	it("does not overwrite a project workspace binding from a cold worker GET", async () => {
		const ws = await createReplicatedWorkspace(workerA, "项目工作区", { "a.txt": "a" });
		const sessionId = "durable-session-2";
		workerA.registry.bindSession(sessionId, ws.id);
		await seedSession(sessionId, ws.id);

		// Cold worker has no local session binding; before the fix this returned
		// tmp-<tenantId> and overwrote the PG binding.
		expect(workerB.registry.getSessionWorkspaceId(sessionId)).toBe(TEMP_WORKSPACE_ID);
		const res = fakeRes();
		await handleWorkspacesRoutes(withTenant(fakeReq()), res, "GET", `/api/sessions/${sessionId}/workspace`, workerB.ctx);

		expect(res.statusCode).toBe(200);
		expect(res.body()).toMatchObject({ workspaceId: ws.id });
		expect(await store.getSessionWorkspace(ctxA, sessionId)).toBe(ws.id);
		expect(catalog.get(sessionId)).toBe(ws.id);
		expect(workerB.registry.getSessionWorkspaceId(sessionId)).toBe(ws.id);
	});

	it("resolves a missing session_workspaces row from the catalog and repairs the PG binding", async () => {
		const ws = await createReplicatedWorkspace(workerA, "目录工作区", {});
		const sessionId = "durable-session-3";
		catalog.set(sessionId, ws.id);
		await store.setDurableSessionWorkspace(ctxA, sessionId, ws.id);

		const res = fakeRes();
		await handleWorkspacesRoutes(withTenant(fakeReq()), res, "GET", `/api/sessions/${sessionId}/workspace`, workerB.ctx);
		expect(res.statusCode).toBe(200);
		expect(res.body()).toMatchObject({ workspaceId: ws.id });
		expect(await store.getSessionWorkspace(ctxA, sessionId)).toBe(ws.id);
	});

	it("rebinds both session_workspaces and durable_sessions.workspace_id on a cold worker PUT", async () => {
		const ws1 = await createReplicatedWorkspace(workerA, "源工作区", { "a.txt": "a" });
		const ws2 = await createReplicatedWorkspace(workerA, "目标工作区", { "b.txt": "b" });
		const sessionId = "durable-session-4";
		await seedSession(sessionId, ws1.id);

		const res = fakeRes();
		await handleWorkspacesRoutes(
			withTenant(fakeReq({ workspaceId: ws2.id })),
			res,
			"PUT",
			`/api/sessions/${sessionId}/workspace`,
			workerB.ctx,
		);
		expect(res.statusCode).toBe(200);
		expect(res.body()).toEqual({ sessionId, workspaceId: ws2.id });
		expect(await store.getSessionWorkspace(ctxA, sessionId)).toBe(ws2.id);
		expect(catalog.get(sessionId)).toBe(ws2.id);
		expect(workerB.registry.getSessionWorkspaceId(sessionId)).toBe(ws2.id);
	});

	it("renames a workspace from a cold worker without pulling its files", async () => {
		const ws = await createReplicatedWorkspace(workerA, "旧名字", { "a.txt": "a" });
		const res = fakeRes();
		await handleWorkspacesRoutes(
			withTenant(fakeReq({ name: "新名字" })),
			res,
			"PATCH",
			`/api/workspaces/${encodeURIComponent(ws.id)}`,
			workerB.ctx,
		);
		expect(res.statusCode).toBe(200);
		expect(res.body()).toMatchObject({ id: ws.id, name: "新名字" });
		expect((await store.getWorkspaceRow(ctxA, ws.id))?.name).toBe("新名字");
		expect(workerB.registry.getWorkspace(ws.id)).toBeNull();
	});

	it("rejects deleting the tenant-specific tmp workspace and deletes cold workspaces from PG", async () => {
		const tempWs = workerA.registry.createWorkspace({ isTemp: true, tempId: tenantTmpId });
		await workerA.replica.replicateWorkspace(ctxA, tempWs);
		const tmpRes = fakeRes();
		await handleWorkspacesRoutes(
			withTenant(fakeReq()),
			tmpRes,
			"DELETE",
			`/api/workspaces/${encodeURIComponent(tenantTmpId)}`,
			workerB.ctx,
		);
		expect(tmpRes.statusCode).toBe(400);
		expect(await store.getWorkspaceRow(ctxA, tenantTmpId)).not.toBeNull();

		const ws = await createReplicatedWorkspace(workerA, "待删工作区", { "a.txt": "a" });
		const sessionId = "durable-session-5";
		await seedSession(sessionId, ws.id);
		const deleteRes = fakeRes();
		await handleWorkspacesRoutes(
			withTenant(fakeReq()),
			deleteRes,
			"DELETE",
			`/api/workspaces/${encodeURIComponent(ws.id)}`,
			workerB.ctx,
		);
		expect(deleteRes.statusCode).toBe(200);
		expect(await store.getWorkspaceRow(ctxA, ws.id)).toBeNull();
		expect(await store.getSessionWorkspace(ctxA, sessionId)).toBeNull();
		expect(workerB.registry.getWorkspace(ws.id)).toBeNull();
	});

	it("falls back sessions of deleted workspaces to the tenant tmp in GET /api/workspaces", async () => {
		const sessionId = "durable-session-6";
		await store.setDurableSessionWorkspace(ctxA, sessionId, "deleted-workspace");
		await store.setSessionWorkspace(ctxA, sessionId, "deleted-workspace");

		const res = fakeRes();
		await handleWorkspacesRoutes(withTenant(fakeReq()), res, "GET", "/api/workspaces", workerB.ctx);
		expect(res.statusCode).toBe(200);
		const listed = res.body() as Array<{ id: string; sessionIds: string[] }>;
		expect(listed.find((item) => item.id === "deleted-workspace")).toBeUndefined();
		expect(listed.find((item) => item.id === tenantTmpId)?.sessionIds).toContain(sessionId);
	});

	it("does not resurrect a workspace deleted on another worker through a stale local PATCH cache", async () => {
		const ws = await createReplicatedWorkspace(workerA, "被远端删除", {});
		await workerB.replica.materializeWorkspace(ctxA, ws.id);
		expect(workerB.registry.getWorkspace(ws.id)).not.toBeNull();

		await workerA.replica.deleteWorkspace(ctxA, ws.id);
		const patchRes = fakeRes();
		await handleWorkspacesRoutes(
			withTenant(fakeReq({ name: "不应复活" })),
			patchRes,
			"PATCH",
			`/api/workspaces/${encodeURIComponent(ws.id)}`,
			workerB.ctx,
		);
		expect(patchRes.statusCode).toBe(404);
		expect(await store.getWorkspaceRow(ctxA, ws.id)).toBeNull();
		expect(workerB.registry.getWorkspace(ws.id)).toBeNull();

		const deleteRes = fakeRes();
		await handleWorkspacesRoutes(
			withTenant(fakeReq()),
			deleteRes,
			"DELETE",
			`/api/workspaces/${encodeURIComponent(ws.id)}`,
			workerB.ctx,
		);
		expect(deleteRes.statusCode).toBe(404);
	});

	it("uses durable_sessions.workspace_id as fallback when no session_workspaces row exists", async () => {
		const ws = await createReplicatedWorkspace(workerA, "目录兜底工作区", {});
		const sessionId = "durable-session-7";
		await store.setDurableSessionWorkspace(ctxA, sessionId, ws.id);

		const res = fakeRes();
		await handleWorkspacesRoutes(withTenant(fakeReq()), res, "GET", "/api/workspaces", workerB.ctx);
		expect(res.statusCode).toBe(200);
		const listed = res.body() as Array<{ id: string; sessionIds: string[] }>;
		expect(listed.find((item) => item.id === ws.id)?.sessionIds).toContain(sessionId);
	});

	it("refreshes metadata only for already-materialized workspaces in GET /api/workspaces", async () => {
		const localWs = await createReplicatedWorkspace(workerA, "本地旧名", {});
		const remoteWs = await createReplicatedWorkspace(workerA, "远端旧名", {});
		await workerB.replica.materializeWorkspace(ctxA, localWs.id);
		expect(workerB.registry.getWorkspace(localWs.id)).toBeDefined();

		await store.upsertWorkspaceRow(ctxA, { workspaceId: localWs.id, relPath: localWs.relPath, name: "本地新名", isTemp: false });
		await store.upsertWorkspaceRow(ctxA, { workspaceId: remoteWs.id, relPath: remoteWs.relPath, name: "远端新名", isTemp: false });

		const res = fakeRes();
		await handleWorkspacesRoutes(withTenant(fakeReq()), res, "GET", "/api/workspaces", workerB.ctx);
		expect(res.statusCode).toBe(200);
		const listed = res.body() as Array<{ id: string; name: string }>;
		expect(listed.find((item) => item.id === localWs.id)?.name).toBe("本地新名");
		expect(listed.find((item) => item.id === remoteWs.id)?.name).toBe("远端新名");
		expect(workerB.registry.getWorkspace(localWs.id)?.name).toBe("本地新名");
		// A workspace that was never materialized on this worker must not be adopted.
		expect(workerB.registry.getWorkspace(remoteWs.id)).toBeNull();
	});
});

describe("WorkspaceReplica multi-worker consistency", () => {
	it("prefers the PostgreSQL binding over a stale local session cache", async () => {
		const ws1 = await createReplicatedWorkspace(workerA, "工作区一", {});
		const ws2 = await createReplicatedWorkspace(workerA, "工作区二", {});
		const sessionId = "durable-session-8";
		await seedSession(sessionId, ws1.id);

		expect(await workerB.replica.materializeSessionWorkspace(ctxA, sessionId, ws1.id)).toBe(ws1.id);
		expect(workerB.registry.getSessionWorkspaceId(sessionId)).toBe(ws1.id);

		// Worker A switches the binding; worker B still caches ws1 locally.
		await workerA.replica.setSessionBinding(ctxA, sessionId, ws2.id);
		expect(await workerB.replica.materializeSessionWorkspace(ctxA, sessionId, ws1.id)).toBe(ws2.id);
		expect(workerB.registry.getSessionWorkspaceId(sessionId)).toBe(ws2.id);
	});

	it("evicts a locally cached workspace deleted on another worker and refreshes renamed metadata", async () => {
		const ws1 = await createReplicatedWorkspace(workerA, "将被删除", { "a.txt": "a" });
		const ws2 = await createReplicatedWorkspace(workerA, "旧名", {});
		await workerB.replica.materializeWorkspace(ctxA, ws1.id);
		await workerB.replica.materializeWorkspace(ctxA, ws2.id);
		expect(workerB.registry.getWorkspace(ws1.id)).toBeDefined();
		expect(workerB.registry.getWorkspace(ws2.id)?.name).toBe("旧名");

		await workerA.replica.deleteWorkspace(ctxA, ws1.id);
		expect(await workerB.replica.materializeWorkspace(ctxA, ws1.id)).toBeNull();
		expect(workerB.registry.getWorkspace(ws1.id)).toBeNull();

		await store.upsertWorkspaceRow(ctxA, { workspaceId: ws2.id, relPath: ws2.relPath, name: "新名", isTemp: false });
		const refreshed = await workerB.replica.materializeWorkspace(ctxA, ws2.id);
		expect(refreshed?.name).toBe("新名");
		expect(workerB.registry.getWorkspace(ws2.id)?.name).toBe("新名");
	});

	it("falls back to the tenant-specific tmp workspace when the bound workspace is gone", async () => {
		const sessionId = "durable-session-9";
		await store.setSessionWorkspace(ctxA, sessionId, "gone-workspace");

		const wsId = await workerB.replica.materializeSessionWorkspace(ctxA, sessionId, "gone-workspace");
		expect(wsId).toBe(tenantTmpId);
		expect(wsId).not.toBe(TEMP_WORKSPACE_ID);
		expect(await store.getSessionWorkspace(ctxA, sessionId)).toBe(tenantTmpId);
		expect(workerB.registry.getSessionWorkspaceId(sessionId)).toBe(tenantTmpId);
		expect(workerB.registry.resolveWorkspaceDir(wsId)).toContain(join(".tmp", tenantTmpId));
	});
});
