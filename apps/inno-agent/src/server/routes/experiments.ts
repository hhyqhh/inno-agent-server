import type { IncomingMessage as HttpReq, ServerResponse } from "node:http";
import { logger } from "../../logger.js";
import { resolveExperimentBackend } from "../../memory/experiments/backend.js";
import {
	ExperimentConflictError,
	ExperimentValidationError,
} from "../../memory/experiments/types.js";
import {
	validateExperimentCreate,
	validateExperimentListQuery,
	validateExperimentPatch,
} from "../../memory/experiments/validation.js";
import { resolveTenantDataDir } from "../../tenants/paths.js";
import { json, matchRoute, readBody } from "../http-helpers.js";

export interface ExperimentRouteContext {
	dataDir: string;
}

/** Tenant-scoped electronic lab notebook API. */
export async function handleExperimentRoutes(
	req: HttpReq,
	res: ServerResponse,
	method: string,
	rawUrl: string,
	ctx: ExperimentRouteContext,
): Promise<boolean> {
	const url = new URL(rawUrl, "http://inno.local");
	const path = url.pathname;
	if (path !== "/api/experiments" && !path.startsWith("/api/experiments/")) return false;
	const backend = resolveExperimentBackend(resolveTenantDataDir(req, ctx.dataDir, "experiments"));

	try {
		if (method === "GET" && path === "/api/experiments") {
			const options = validateExperimentListQuery(url.searchParams);
			json(res, 200, { experiments: await backend.list(options) });
			return true;
		}
		if (method === "POST" && path === "/api/experiments") {
			const input = validateExperimentCreate(await readBody(req));
			const mutation = await backend.create(input);
			logger.info({ experimentId: mutation.record.id, version: mutation.record.version }, "experiment created via HTTP");
			json(res, 201, mutation.record);
			return true;
		}

		const itemMatch = matchRoute(method, method, path, "/api/experiments/:experimentId");
		if (!itemMatch || !["GET", "PATCH", "DELETE"].includes(method)) return false;
		const { experimentId } = itemMatch;
		if (method === "GET") {
			const record = await backend.get(experimentId);
			if (!record) json(res, 404, { error: "Experiment not found" });
			else json(res, 200, record);
			return true;
		}
		if (method === "PATCH") {
			const patch = validateExperimentPatch(await readBody(req));
			const mutation = await backend.update(experimentId, patch);
			if (!mutation) json(res, 404, { error: "Experiment not found" });
			else {
				logger.info({ experimentId, version: mutation.record.version }, "experiment updated via HTTP");
				json(res, 200, mutation.record);
			}
			return true;
		}
		const deleted = await backend.delete(experimentId);
		if (!deleted) json(res, 404, { error: "Experiment not found" });
		else {
			logger.info({ experimentId }, "experiment deleted via HTTP");
			json(res, 200, { deleted: true });
		}
		return true;
	} catch (error) {
		if (error instanceof ExperimentValidationError) {
			json(res, 400, { error: error.message });
			return true;
		}
		if (error instanceof ExperimentConflictError) {
			json(res, 409, { error: error.message });
			return true;
		}
		throw error;
	}
}
