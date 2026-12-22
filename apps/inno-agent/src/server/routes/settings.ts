import type { IncomingMessage as HttpReq, ServerResponse } from "node:http";
import { probeProviderModels } from "../../agent/model-probe.js";
import {
	normalizeSmartInputConfig,
	normalizeUiConfig,
	setDefaultModel,
	upsertProvider,
	type InnoConfig,
	type InnoModelConfig,
	type InnoProviderConfig,
	type InnoSmartInputConfig,
} from "../../config.js";
import { logger } from "../../logger.js";
import type { RuntimePaths } from "../../runtime.js";
import { requireRequestTenant } from "../../tenants/http.js";
import { getCurrentTenantStore } from "../../tenants/current.js";
import {
	loadTenantConfig,
	mergeTenantConfig,
	persistTenantConfig,
} from "../../tenants/config.js";
import { json, readBody } from "../http-helpers.js";

/**
 * Server state the settings routes touch. `config` is reassigned on every
 * write endpoint, so it flows through getter/setter; the three callbacks are
 * owned by server.ts (they serve other route domains too).
 */
export interface SettingsRouteContext {
	paths: RuntimePaths;
	getConfig: () => InnoConfig;
	setConfig: (config: InnoConfig) => void;
	reloadFeishuChannel: () => Promise<void>;
	syncChannelOwnership?: (previous: InnoConfig, next: InnoConfig) => Promise<void>;
	scheduleSkillsReload: () => void;
	/** Drop the cached sandbox manager so the next session open reads the new settings. */
	invalidateSandbox?: () => void;
}

// ---------------------------------------------------------------------------
// Helpers moved verbatim from server.ts (only used by this route domain).
// ---------------------------------------------------------------------------

function maskSecret(value: string | undefined): string {
	return value ? `****${value.slice(-4)}` : "";
}

function providerModelToRuntimeModel(model: InnoModelConfig, provider: string, baseUrl: string) {
	return {
		id: model.id,
		name: model.name,
		provider,
		reasoning: model.reasoning,
		input: model.input,
		contextWindow: model.contextWindow,
		maxTokens: model.maxTokens,
		baseUrl,
	};
}

function buildSafeSettings(config: InnoConfig) {
	// Durable sessions pin their own model, so the settings view is derived only
	// from the persisted config; there is no process-wide "current model".
	const configuredModels = Object.entries(config.providers).flatMap(([providerId, providerConfig]) =>
		providerConfig.models.map((model) => providerModelToRuntimeModel(model, providerId, providerConfig.baseUrl)),
	);
	const availableModels = configuredModels;

	return {
		...config,
		defaultProvider: config.defaultProvider,
		defaultModel: config.defaultModel,
		configuredModels,
		availableModels,
		providers: Object.fromEntries(
			Object.entries(config.providers).map(([providerId, providerConfig]) => [
				providerId,
				{
					...providerConfig,
					apiKey: maskSecret(providerConfig.apiKey),
					headers: providerConfig.headers
						? Object.fromEntries(Object.entries(providerConfig.headers).map(([key, value]) => [key, maskSecret(value)]))
						: undefined,
				},
			]),
		),
		feishu: config.feishu
			? { ...config.feishu, appSecret: config.feishu.appSecret ? "****" : "" }
			: undefined,
		bridge: config.bridge
			? { token: maskSecret(config.bridge.token) }
			: undefined,
		tavily: config.tavily
			? { apiKey: maskSecret(config.tavily.apiKey) }
			: undefined,
		// The spread above would otherwise carry the sandbox API key through unmasked.
		sandbox: config.sandbox
			? { ...config.sandbox, apiKey: maskSecret(config.sandbox.apiKey) }
			: undefined,
		// Deploy-time import source only — never a runtime settings surface.
		contentHub: undefined,
	};
}

function parseModelConfig(value: unknown): InnoModelConfig {
	if (!value || typeof value !== "object") throw new Error("Invalid model");
	const record = value as Record<string, unknown>;
	const id = typeof record.id === "string" ? record.id.trim() : "";
	if (!id) throw new Error("Model id is required");
	return {
		id,
		name: typeof record.name === "string" && record.name.trim() ? record.name.trim() : id,
		reasoning: Boolean(record.reasoning),
		input: Array.isArray(record.input) && record.input.includes("image") ? ["text", "image"] : ["text"],
		contextWindow: typeof record.contextWindow === "number" ? record.contextWindow : Number(record.contextWindow ?? 128000),
		maxTokens: typeof record.maxTokens === "number" ? record.maxTokens : Number(record.maxTokens ?? 8192),
	};
}

function parseStringHeaders(value: unknown): Record<string, string> | undefined {
	if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
	const headers: Record<string, string> = {};
	for (const [key, headerValue] of Object.entries(value as Record<string, unknown>)) {
		const normalizedKey = key.trim();
		if (normalizedKey && typeof headerValue === "string") headers[normalizedKey] = headerValue;
	}
	return Object.keys(headers).length > 0 ? headers : undefined;
}

function parseProviderPayload(body: Record<string, unknown>): {
	providerId: string;
	provider: InnoProviderConfig;
	makeDefault: boolean;
	preserveApiKey: boolean;
	preserveHeaders: boolean;
} {
	const providerId = typeof body.providerId === "string" ? body.providerId.trim() : "";
	if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(providerId)) {
		throw new Error("Provider id must use letters, numbers, dot, underscore, or dash");
	}
	const headers = parseStringHeaders(body.headers);
	return {
		providerId,
		provider: {
			baseUrl: typeof body.baseUrl === "string" ? body.baseUrl.trim() : "",
			apiKey: typeof body.apiKey === "string" ? body.apiKey : "",
			api: typeof body.api === "string" ? body.api.trim() : "openai-completions",
			...(headers ? { headers } : {}),
			...(body.authHeader === true ? { authHeader: true } : {}),
			...(body.bypassProxy === true ? { bypassProxy: true } : {}),
			models: (Array.isArray(body.models) ? body.models : []).map(parseModelConfig),
		},
		makeDefault: Boolean(body.makeDefault),
		preserveApiKey: Boolean(body.preserveApiKey),
		preserveHeaders: !Object.prototype.hasOwnProperty.call(body, "headers"),
	};
}



/**
 * /api/settings* and /api/mcp* route domain. Returns true when the request
 * was handled. Extracted verbatim from server.ts during the P2 route split —
 * behavior unchanged.
 */
export async function handleSettingsRoutes(
	req: HttpReq,
	res: ServerResponse,
	method: string,
	url: string,
	ctx: SettingsRouteContext,
): Promise<boolean> {
	const tenant = requireRequestTenant(req);
	// Per-request view of the tenant's config. Tenant records start empty and
	// never inherit deployment-owner credentials from the deployment file.
	const tenantStore = getCurrentTenantStore();
	let config = await loadTenantConfig(tenantStore, tenant.tenantId);
	const save = async (next: InnoConfig): Promise<void> => {
		config = await persistTenantConfig(tenantStore, tenant.tenantId, next);
	};
	// Durable runtimes read the config when a session is opened, so there is no
	// live process-wide registry to synchronise after a settings change.
	const sync = (): void => {};
	// The read surface combines the operator catalog with this tenant's own
	// providers and selections. Provider writes below persist only the tenant
	// record, never the deployment config.
	const effective = () => mergeTenantConfig(ctx.getConfig(), config);
	const safeSettings = () => {
		const resolved = effective();
		const view = buildSafeSettings(resolved);
		const platformProviders = ctx.getConfig().providers;
		// Platform providers remain read-only. Tenant-owned providers are
		// editable, and the source map lets the UI distinguish the two.
		return {
			...view,
			sandbox: undefined,
			sandboxEditable: false,
			providerSources: Object.fromEntries(Object.keys(resolved.providers).map((id) => [
				id,
				platformProviders[id] ? "server" : "tenant",
			])),
			serverManaged: { providers: false, tavily: true, channelCredentials: true },
		};
	};
	const rejectSharedRuntime = (feature: string): true => {
		json(res, 409, { error: `${feature} is unavailable until its runtime is tenant-scoped` });
		return true;
	};

	if (method === "GET" && url === "/api/settings") {
		json(res, 200, safeSettings());
		return true;
	}

	if (method === "POST" && url === "/api/settings/model") {
		const body = (await readBody(req)) as Record<string, unknown>;
		const provider = typeof body.provider === "string" ? body.provider.trim() : "";
		const model = typeof body.model === "string" ? body.model.trim() : "";
		if (!provider || !model) {
			json(res, 400, { error: "Missing provider or model" });
			return true;
		}

		setDefaultModel(effective(), provider, model);
		config.defaultProvider = provider;
		config.defaultModel = model;
		await save(config);
		json(res, 200, { defaultProvider: provider, defaultModel: model });
		return true;
	}

	if ((method === "PUT" || method === "POST" || method === "PATCH") && url === "/api/settings/providers") {
		try {
			const payload = parseProviderPayload((await readBody(req)) as Record<string, unknown>);
			if (payload.provider.bypassProxy) {
				json(res, 400, { error: "bypassProxy is process-global and unavailable for tenant providers" });
				return true;
			}
			if (ctx.getConfig().providers[payload.providerId]) {
				json(res, 403, { error: "Platform providers are managed by the server operator" });
				return true;
			}
			const previousDefault = { provider: config.defaultProvider, model: config.defaultModel };
			const next = upsertProvider(config, payload.providerId, payload.provider, {
				makeDefault: payload.makeDefault,
				preserveApiKey: payload.preserveApiKey,
				preserveHeaders: payload.preserveHeaders,
			});
			if (!payload.makeDefault) {
				next.defaultProvider = previousDefault.provider;
				next.defaultModel = previousDefault.model;
			}
			// Renaming the selected model must not leave a dangling selection.
			const selected = next.providers[next.defaultProvider];
			if (selected && !selected.models.some((model) => model.id === next.defaultModel)) {
				next.defaultModel = selected.models[0]?.id ?? "";
			}
			await save(next);
			json(res, 200, safeSettings());
		} catch (err) {
			json(res, 400, { error: err instanceof Error ? err.message : String(err) });
		}
		return true;
	}

	// Probe through the server to avoid browser CORS and credential exposure.
	// A stored key can only be reused from this tenant's own provider; allowing
	// a platform provider ID here would leak its key to an attacker-controlled URL.
	if (method === "POST" && url === "/api/settings/providers/probe-models") {
		const body = (await readBody(req)) as Record<string, unknown>;
		const baseUrl = typeof body.baseUrl === "string" ? body.baseUrl.trim() : "";
		const api = typeof body.api === "string" ? body.api : undefined;
		let apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
		const providerId = typeof body.providerId === "string" ? body.providerId.trim() : "";
		if ((!apiKey || apiKey.startsWith("****")) && providerId) {
			const owned = config.providers[providerId];
			if (!owned) {
				json(res, 403, { error: "Stored provider credentials are only available for tenant-owned providers" });
				return true;
			}
			apiKey = owned.apiKey;
		}
		try {
			json(res, 200, await probeProviderModels({ baseUrl, apiKey, api }));
		} catch (err) {
			json(res, 400, { error: err instanceof Error ? err.message : String(err) });
		}
		return true;
	}

	// Match model deletion before the broader provider deletion route.
	if (method === "DELETE" && /^\/api\/settings\/providers\/[^/]+\/models\/[^/]+$/.test(url)) {
		const rest = url.slice("/api/settings/providers/".length);
		const [providerPart, modelPart] = rest.split("/models/");
		const providerId = decodeURIComponent(providerPart);
		const modelId = decodeURIComponent(modelPart);
		const owned = config.providers[providerId];
		if (!owned) {
			json(res, 404, { error: `Tenant provider ${providerId} not found` });
			return true;
		}
		if (!owned.models.some((model) => model.id === modelId)) {
			json(res, 404, { error: `Model ${providerId}/${modelId} not found` });
			return true;
		}
		if (config.defaultProvider === providerId && config.defaultModel === modelId) {
			json(res, 400, { error: "Cannot delete the default model; switch to another model first" });
			return true;
		}
		const models = owned.models.filter((model) => model.id !== modelId);
		if (models.length === 0) delete config.providers[providerId];
		else config.providers[providerId] = { ...owned, models };
		await save(config);
		json(res, 200, safeSettings());
		return true;
	}

	if (method === "DELETE" && url.startsWith("/api/settings/providers/")) {
		const providerId = decodeURIComponent(url.slice("/api/settings/providers/".length));
		if (!config.providers[providerId]) {
			json(res, 404, { error: `Tenant provider ${providerId} not found` });
			return true;
		}
		delete config.providers[providerId];
		if (config.defaultProvider === providerId) {
			const platform = ctx.getConfig();
			const fallback = Object.entries(config.providers)[0];
			config.defaultProvider = platform.defaultProvider || fallback?.[0] || "";
			config.defaultModel = platform.defaultModel || fallback?.[1].models[0]?.id || "";
		}
		await save(config);
		json(res, 200, safeSettings());
		return true;
	}

	if (method === "PUT" && url === "/api/settings/channels") {
		const body = (await readBody(req)) as Record<string, unknown>;
		const previous = structuredClone(config);
		// Channel credentials (feishu appId/appSecret, bridge token, sidecar
		// endpoints, mode) are server-managed — reject them outright so a
		// stale client cannot silently shadow the operator config.
		if (body.feishu !== undefined || body.bridge !== undefined) {
			json(res, 403, { error: "Channel credentials are managed by the server operator" });
			return true;
		}
		try {
			// Update channels config
			if (body.channels && typeof body.channels === "object") {
				const channels = body.channels as Record<string, unknown>;
				config.channels = config.channels ?? {};
				for (const name of ["feishu", "qq", "wechat"] as const) {
					const ch = channels[name];
					if (ch && typeof ch === "object") {
						const chObj = ch as Record<string, unknown>;
						(config.channels as Record<string, unknown>)[name] = {
							...((config.channels as Record<string, unknown>)?.[name] as object ?? {}),
							enabled: typeof chObj.enabled === "boolean" ? chObj.enabled : false,
							...(typeof chObj.personalOnly === "boolean" ? { personalOnly: chObj.personalOnly } : {}),
							...(Array.isArray(chObj.allowedUserIds) ? { allowedUserIds: chObj.allowedUserIds.filter((v: unknown) => typeof v === "string") } : {}),
						};
						if (chObj.mode !== undefined || chObj.sidecarBaseUrl !== undefined) {
							throw new Error("Channel endpoints are managed by the server operator");
						}
					}
				}
			}
			if (tenant && ctx.syncChannelOwnership) await ctx.syncChannelOwnership(previous, config);
			try {
				await save(config);
			} catch (error) {
				if (tenant && ctx.syncChannelOwnership) {
					try { await ctx.syncChannelOwnership(config, previous); }
					catch (rollbackError) { logger.error({ err: rollbackError }, "failed to roll back channel ownership after settings save failure"); }
				}
				throw error;
			}
		} catch (err) {
			logger.warn({ err }, "failed to update channel settings");
			const statusCode = err && typeof err === "object" && "statusCode" in err
				? Number((err as { statusCode?: unknown }).statusCode) || 400
				: 400;
			json(res, statusCode, { error: err instanceof Error ? err.message : String(err) });
			return true;
		}

		// Hot-reload Feishu channel: stop old instance, create new one if configured.
		try {
			await ctx.reloadFeishuChannel();
		} catch (err) {
			logger.warn({ err }, "feishu channel hot-reload failed");
		}

		json(res, 200, safeSettings());
		return true;
	}

	// --- Memory Settings (experiment records / L2 / L3) ---
	if (method === "PUT" && url === "/api/settings/memory") {
		const body = (await readBody(req)) as Record<string, unknown>;
		const keys = ["experimentMemoryEnabled", "l2Enabled", "l3Enabled"] as const;
		if (keys.every((k) => typeof body[k] !== "boolean")) {
			json(res, 400, { error: "Provide at least one of experimentMemoryEnabled / l2Enabled / l3Enabled (boolean)" });
			return true;
		}
		for (const k of keys) {
			if (body[k] !== undefined && typeof body[k] !== "boolean") {
				json(res, 400, { error: `${k} must be a boolean` });
				return true;
			}
		}
		// Merge over current values so a partial payload leaves the other
		// memory domains untouched. normalizeMemoryConfig backfills defaults.
		const current = config.memory ?? { experimentMemoryEnabled: true, l2Enabled: true, l3Enabled: true };
		config.memory = {
			experimentMemoryEnabled: typeof body.experimentMemoryEnabled === "boolean" ? body.experimentMemoryEnabled : current.experimentMemoryEnabled,
			l2Enabled: typeof body.l2Enabled === "boolean" ? body.l2Enabled : current.l2Enabled,
			l3Enabled: typeof body.l3Enabled === "boolean" ? body.l3Enabled : current.l3Enabled,
		};
		await save(config);
		sync();
		json(res, 200, safeSettings());
		return true;
	}

	if (method === "PUT" && url === "/api/settings/smart-input") {
		const body = (await readBody(req)) as Record<string, unknown>;
		const next = normalizeSmartInputConfig(body as Partial<InnoSmartInputConfig>);
		config.smartInput = next;
		await save(config);
		sync();
		json(res, 200, safeSettings());
		return true;
	}

	if (method === "PUT" && url === "/api/settings/github") {
		return rejectSharedRuntime("Content Hub credentials");
	}


	// --- Sandbox settings (platform-level): tenants neither see nor edit them. ---
	if (method === "PUT" && url === "/api/settings/sandbox") {
		json(res, 403, { error: "Sandbox settings are managed by the server operator" });
		return true;
	}

	// PUT /api/settings/theme — persist UI theme preference
	if (method === "PUT" && url === "/api/settings/theme") {
		const body = (await readBody(req)) as Record<string, unknown>;
		const theme = typeof body.theme === "string" ? body.theme.trim() : "";
		// Legacy values (warm/ocean/innospark) stay accepted so older clients do
		// not break; the web UI normalizes them to "light" on read.
		const ALLOWED_THEMES = ["light", "dark", "warm", "ocean", "innospark"];
		if (!ALLOWED_THEMES.includes(theme)) {
			json(res, 400, { error: `Invalid theme. Allowed: ${ALLOWED_THEMES.join(", ")}` });
			return true;
		}
		config.ui = { ...normalizeUiConfig(config.ui), theme };
		await save(config);
		json(res, 200, safeSettings());
		return true;
	}

	// PUT /api/settings/markdown — persist user-facing Markdown parsing preferences
	if (method === "PUT" && url === "/api/settings/markdown") {
		const body = (await readBody(req)) as Record<string, unknown>;
		if (typeof body.mathSingleDollar !== "boolean") {
			json(res, 400, { error: "mathSingleDollar must be a boolean" });
			return true;
		}
		config.ui = {
			...normalizeUiConfig(config.ui),
			mathSingleDollar: body.mathSingleDollar,
		};
		await save(config);
		json(res, 200, safeSettings());
		return true;
	}

	return false;
}
