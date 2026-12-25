import type { TenantContext, WorkspaceFileRow, WorkspaceRow } from "../tenants/store.js";
import { WorkspaceStoreError } from "./workspace-store.js";

/** In-memory TenantStore: the exact workspace_files surface the stores use. */
export class FakeTenantStore {
	readonly rows = new Map<string, WorkspaceFileRow>();
	private readonly sessionWorkspaces = new Map<string, string>();
	private readonly workspaceRows = new Map<string, WorkspaceRow>();
	private readonly durableSessionWorkspaces = new Map<string, string>();

	/** Unit tests exercise the authenticated path; every resource reads as owned. */
	async ownsResource(_context: TenantContext, _kind: string, _resourceId: string): Promise<boolean> { return true; }
	async claimResource(_context: TenantContext, _kind: string, _resourceId: string): Promise<void> {}
	async releaseResource(_context: TenantContext, _kind: string, _resourceId: string): Promise<void> {}

	private key(context: TenantContext, workspaceId: string, relPath: string): string {
		return `${context.tenantId}/${workspaceId}/${relPath}`;
	}

	private rowKey(context: TenantContext, workspaceId: string): string {
		return `${context.tenantId}/${workspaceId}`;
	}

	async setSessionWorkspace(context: TenantContext, sessionId: string, workspaceId: string): Promise<void> {
		this.sessionWorkspaces.set(`${context.tenantId}/${sessionId}`, workspaceId);
	}

	async getSessionWorkspace(context: TenantContext, sessionId: string): Promise<string | null> {
		return this.sessionWorkspaces.get(`${context.tenantId}/${sessionId}`) ?? null;
	}

	async deleteSessionWorkspace(context: TenantContext, sessionId: string): Promise<void> {
		this.sessionWorkspaces.delete(`${context.tenantId}/${sessionId}`);
	}

	async listWorkspaceSessionIds(context: TenantContext, workspaceId: string): Promise<string[]> {
		const prefix = `${context.tenantId}/`;
		return [...this.sessionWorkspaces.entries()]
			.filter(([key, boundWorkspaceId]) => key.startsWith(prefix) && boundWorkspaceId === workspaceId)
			.map(([key]) => key.slice(prefix.length))
			.sort();
	}

	/** Test helper mirroring `durable_sessions.workspace_id` (the catalog column). */
	async setDurableSessionWorkspace(context: TenantContext, sessionId: string, workspaceId: string): Promise<void> {
		this.durableSessionWorkspaces.set(`${context.tenantId}/${sessionId}`, workspaceId);
	}

	async upsertWorkspaceRow(context: TenantContext, ws: { workspaceId: string; relPath: string; name: string; isTemp: boolean }): Promise<void> {
		const key = this.rowKey(context, ws.workspaceId);
		const existing = this.workspaceRows.get(key);
		const now = new Date().toISOString();
		this.workspaceRows.set(key, {
			workspaceId: ws.workspaceId, relPath: ws.relPath, name: ws.name, isTemp: ws.isTemp,
			createdAt: existing?.createdAt ?? now, updatedAt: now,
		});
	}

	async getWorkspaceRow(context: TenantContext, workspaceId: string): Promise<WorkspaceRow | null> {
		return this.workspaceRows.get(this.rowKey(context, workspaceId)) ?? null;
	}

	async listWorkspaceRows(context: TenantContext): Promise<WorkspaceRow[]> {
		const prefix = `${context.tenantId}/`;
		return [...this.workspaceRows.entries()]
			.filter(([key]) => key.startsWith(prefix))
			.map(([, row]) => row);
	}

	async deleteWorkspaceRow(context: TenantContext, workspaceId: string): Promise<void> {
		this.workspaceRows.delete(this.rowKey(context, workspaceId));
		const rowsPrefix = `${context.tenantId}/${workspaceId}/`;
		for (const key of [...this.rows.keys()]) {
			if (key.startsWith(rowsPrefix)) this.rows.delete(key);
		}
		for (const [key, bound] of [...this.sessionWorkspaces]) {
			if (key.startsWith(`${context.tenantId}/`) && bound === workspaceId) this.sessionWorkspaces.delete(key);
		}
	}

	async listSessionWorkspaces(context: TenantContext): Promise<Array<{ sessionId: string; workspaceId: string }>> {
		const prefix = `${context.tenantId}/`;
		const sessionIds = new Set<string>();
		for (const key of this.durableSessionWorkspaces.keys()) {
			if (key.startsWith(prefix)) sessionIds.add(key.slice(prefix.length));
		}
		for (const key of this.sessionWorkspaces.keys()) {
			if (key.startsWith(prefix)) sessionIds.add(key.slice(prefix.length));
		}
		const bindings: Array<{ sessionId: string; workspaceId: string }> = [];
		for (const sessionId of [...sessionIds].sort()) {
			const key = `${context.tenantId}/${sessionId}`;
			const binding = this.sessionWorkspaces.get(key);
			const hasWorkspace = binding ? this.workspaceRows.has(this.rowKey(context, binding)) : false;
			const workspaceId = (hasWorkspace ? binding : undefined)
				?? this.durableSessionWorkspaces.get(key)
				?? binding;
			if (workspaceId) bindings.push({ sessionId, workspaceId });
		}
		return bindings;
	}

	async listResourceIds(context: TenantContext, kind: string): Promise<Set<string>> {
		const prefix = `${context.tenantId}/`;
		if (kind === "workspace") {
			return new Set([...this.workspaceRows.keys()]
				.filter((key) => key.startsWith(prefix))
				.map((key) => key.slice(prefix.length)));
		}
		if (kind === "session") {
			const ids = new Set<string>();
			for (const key of [...this.sessionWorkspaces.keys(), ...this.durableSessionWorkspaces.keys()]) {
				if (key.startsWith(prefix)) ids.add(key.slice(prefix.length));
			}
			return ids;
		}
		return new Set();
	}

	async getWorkspaceFile(context: TenantContext, workspaceId: string, relPath: string): Promise<WorkspaceFileRow | null> {
		return this.rows.get(this.key(context, workspaceId, relPath)) ?? null;
	}

	async listWorkspaceFiles(context: TenantContext, workspaceId: string): Promise<WorkspaceFileRow[]> {
		const base = `${context.tenantId}/${workspaceId}/`;
		return [...this.rows.entries()]
			.filter(([key]) => key.startsWith(base))
			.map(([, row]) => row)
			.sort((a, b) => a.relPath.localeCompare(b.relPath));
	}

	async listWorkspaceFilesUnder(context: TenantContext, workspaceId: string, prefix: string, limit: number): Promise<WorkspaceFileRow[]> {
		const base = `${context.tenantId}/${workspaceId}/`;
		return [...this.rows.entries()]
			.filter(([key]) => key.startsWith(base) && key.slice(base.length).startsWith(prefix))
			.map(([, row]) => row)
			.sort((a, b) => a.relPath.localeCompare(b.relPath))
			.slice(0, limit);
	}

	async summarizeWorkspacePrefix(context: TenantContext, workspaceId: string, prefix: string): Promise<{ count: number; maxMtimeMs: number }> {
		const base = `${context.tenantId}/${workspaceId}/`;
		let count = 0;
		let maxMtimeMs = 0;
		for (const [key, row] of this.rows.entries()) {
			if (!key.startsWith(base) || !key.slice(base.length).startsWith(prefix)) continue;
			count++;
			maxMtimeMs = Math.max(maxMtimeMs, row.mtimeMs);
		}
		return { count, maxMtimeMs };
	}

	async putWorkspaceFile(context: TenantContext, workspaceId: string, row: WorkspaceFileRow): Promise<void> {
		this.rows.set(this.key(context, workspaceId, row.relPath), { ...row });
	}

	async deleteWorkspaceFiles(context: TenantContext, workspaceId: string, path: string, descendants: boolean): Promise<WorkspaceFileRow[]> {
		const removed: WorkspaceFileRow[] = [];
		const base = `${context.tenantId}/${workspaceId}/`;
		for (const [key, row] of [...this.rows.entries()]) {
			if (!key.startsWith(base)) continue;
			const rel = key.slice(base.length);
			if (rel === path || (descendants && rel.startsWith(`${path}/`))) {
				this.rows.delete(key);
				removed.push(row);
			}
		}
		return removed;
	}

	async moveWorkspaceFiles(context: TenantContext, workspaceId: string, from: string, to: string): Promise<WorkspaceFileRow[]> {
		const base = `${context.tenantId}/${workspaceId}/`;
		const conflict = [...this.rows.keys()].some((key) => {
			if (!key.startsWith(base)) return false;
			const rel = key.slice(base.length);
			return rel === to || rel.startsWith(`${to}/`);
		});
		if (conflict) throw new WorkspaceStoreError("exists", `destination exists: ${to}`, to);
		const moved: WorkspaceFileRow[] = [];
		for (const [key, row] of [...this.rows.entries()]) {
			if (!key.startsWith(base)) continue;
			const rel = key.slice(base.length);
			if (rel === from || rel.startsWith(`${from}/`)) {
				this.rows.delete(key);
				moved.push(row);
			}
		}
		for (const row of moved) {
			this.rows.set(this.key(context, workspaceId, to + row.relPath.slice(from.length)), row);
		}
		return moved;
	}

	async deleteAllWorkspaceFiles(context: TenantContext, workspaceId: string): Promise<void> {
		const base = `${context.tenantId}/${workspaceId}/`;
		for (const key of [...this.rows.keys()]) if (key.startsWith(base)) this.rows.delete(key);
	}

	async syncWorkspaceFiles(
		context: TenantContext,
		workspaceId: string,
		upserts: Array<{ relPath: string; size: number; mtimeMs: number; kind?: "file" | "directory" }>,
		deletes: string[],
	): Promise<void> {
		for (const up of upserts) {
			this.rows.set(this.key(context, workspaceId, up.relPath), {
				relPath: up.relPath, kind: up.kind ?? "file", size: up.size, mtimeMs: up.mtimeMs,
			});
		}
		for (const del of deletes) this.rows.delete(this.key(context, workspaceId, del));
	}
}

export const ctxA = { tenantId: "tenant-a", userId: "user-a", role: "owner" } as TenantContext;
export const ctxB = { tenantId: "tenant-b", userId: "user-b", role: "owner" } as TenantContext;
