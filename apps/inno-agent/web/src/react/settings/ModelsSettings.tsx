import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Trash2, Pencil, X, ChevronDown, ChevronRight, Check, ExternalLink, Cpu } from "lucide-react";
import { settingsStore } from "../../stores/settings-store.js";
import type { InnoModelInfo, InnoProviderModel as ProviderModel, InnoSettings } from "../../types/settings.js";
import { useStoreSnapshot } from "../hooks.js";
import { checkboxCls } from "../ui/checkbox.js";
import { Button, IconButton, promptConfirm } from "../ui/index.js";
import { SettingsSection, SettingsGroup, SettingsCard } from "./primitives.js";
import { formatTokens, modelKey } from "./shared.js";
import { AddProviderWizard, ProviderIcon } from "./AddProviderWizard.js";
import { findPreset, presetDisplayName } from "./provider-presets.js";
import { BrandIcon } from "./BrandIcon.js";
import { vendorIconForModel } from "./vendor-icons.js";

const apiOptions = ["openai-completions", "openai-responses", "anthropic-messages"];

function extractHost(url?: string): string | null {
	if (!url) return null;
	try {
		return new URL(url).host;
	} catch {
		return null;
	}
}

const inputCls = "w-full rounded-md border border-[var(--inno-border)] bg-[var(--inno-surface)] px-2.5 py-1.5 text-xs text-[var(--inno-text)] focus:border-[var(--inno-accent)] focus:outline-none";
const labelCls = "mb-0.5 block text-xs text-[var(--inno-text-muted)]";

interface ModelEditFormState {
	baseUrl: string;
	apiKey: string;
	api: string;
	modelId: string;
	modelName: string;
	contextWindow: string;
	maxTokens: string;
	reasoning: boolean;
	supportsImages: boolean;
	authHeader: boolean;
	bypassProxy: boolean;
	makeDefault: boolean;
}

/* ---------- Model Edit Form (inline) ---------- */

function ModelEditForm({ model, settings, onClose }: {
	model: InnoModelInfo;
	settings: NonNullable<typeof settingsStore.settings>;
	onClose: () => void;
}) {
	const { t } = useTranslation();
	const provider = settings.providers[model.provider];
	const [form, setForm] = useState<ModelEditFormState>({
		baseUrl: provider?.baseUrl ?? "",
		apiKey: "",
		api: provider?.api ?? "openai-completions",
		modelId: model.id,
		modelName: model.name || model.id,
		contextWindow: String(model.contextWindow),
		maxTokens: String(model.maxTokens),
		reasoning: model.reasoning,
		supportsImages: model.input.includes("image"),
		authHeader: provider?.authHeader === true,
		bypassProxy: provider?.bypassProxy === true,
		makeDefault: settings.defaultProvider === model.provider && settings.defaultModel === model.id,
	});
	const [showAdvanced, setShowAdvanced] = useState(false);
	const [formError, setFormError] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);

	async function handleSave() {
		const contextWindow = Number(form.contextWindow);
		const maxTokens = Number(form.maxTokens);
		if (!form.baseUrl.trim()) return setFormError(t("settings.errors.baseUrlRequired"));
		if (!form.modelId.trim()) return setFormError(t("settings.errors.modelRequired"));
		if (!Number.isFinite(contextWindow) || contextWindow <= 0 || !Number.isFinite(maxTokens) || maxTokens <= 0) {
			return setFormError(t("settings.errors.tokensInvalid"));
		}
		setSaving(true);
		try {
			const providerModel: ProviderModel = {
				id: form.modelId.trim(),
				name: form.modelName.trim() || form.modelId.trim(),
				reasoning: form.reasoning,
				input: form.supportsImages ? ["text", "image"] : ["text"],
				contextWindow: Math.trunc(contextWindow),
				maxTokens: Math.trunc(maxTokens),
			};
			// Merge with the provider's other models (upsert replaces the whole
			// list); the edited model goes first so makeDefault targets it.
			const models = [providerModel, ...(provider?.models ?? []).filter((m) => m.id !== model.id)];
			await settingsStore.saveProvider({
				providerId: model.provider,
				baseUrl: form.baseUrl.trim(),
				apiKey: form.apiKey,
				api: form.api,
				authHeader: form.authHeader,
				bypassProxy: form.bypassProxy,
				models,
				makeDefault: form.makeDefault,
				// Empty key field means "keep the stored key".
				preserveApiKey: true,
			});
			onClose();
		} catch (err) {
			setFormError(err instanceof Error ? err.message : "Save failed");
		} finally {
			setSaving(false);
		}
	}

	return (
		<div className="rounded-lg bg-[var(--inno-surface)] p-3">
			<div className="mb-2 flex items-center justify-between">
				<div className="flex items-center gap-2">
					<ProviderIcon providerId={model.provider} size={22} />
					<span className="text-xs font-medium text-[var(--inno-text)]">{t("settings.editModel", "Edit Model")}</span>
				</div>
				<button className="flex h-6 w-6 items-center justify-center rounded text-[var(--inno-text-subtle)] hover:bg-[var(--inno-surface-muted)] hover:text-[var(--inno-text)]" onClick={onClose}><X size={14} /></button>
			</div>
			<div className="grid grid-cols-2 gap-2">
				<div>
					<label className={labelCls}>{t("settings.form.modelId")}</label>
					<input className={inputCls} value={form.modelId} onChange={(e) => setForm({ ...form, modelId: e.target.value })} />
				</div>
				<div>
					<label className={labelCls}>{t("settings.form.modelName")}</label>
					<input className={inputCls} value={form.modelName} onChange={(e) => setForm({ ...form, modelName: e.target.value })} />
				</div>
				<div className="col-span-2">
					<label className={labelCls}>
						{t("settings.form.apiKey")} {provider?.apiKey ? <span className="text-[var(--inno-text-subtle)]">(••••••••)</span> : null}
					</label>
					<input className={inputCls} type="password" placeholder={provider?.apiKey ? t("settings.form.apiKeyPreserved") ?? "" : ""} value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} />
				</div>
				<div className="col-span-2">
					<label className={labelCls}>{t("settings.form.baseUrl")}</label>
					<input className={inputCls} value={form.baseUrl} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} />
				</div>
				<div>
					<label className={labelCls}>{t("settings.form.contextWindow")}</label>
					<input className={inputCls} value={form.contextWindow} onChange={(e) => setForm({ ...form, contextWindow: e.target.value })} />
				</div>
				<div>
					<label className={labelCls}>{t("settings.form.maxTokens")}</label>
					<input className={inputCls} value={form.maxTokens} onChange={(e) => setForm({ ...form, maxTokens: e.target.value })} />
				</div>
			</div>

			<button className="mt-2 flex items-center gap-1 text-xs text-[var(--inno-text-subtle)] hover:text-[var(--inno-text)]" onClick={() => setShowAdvanced((v) => !v)}>
				{showAdvanced ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
				{t("settings.wizard.advanced", "高级选项")}
			</button>
			{showAdvanced && (
				<div className="mt-1.5 grid gap-2 rounded-md bg-[var(--inno-surface-muted)] p-2.5">
					<div>
						<label className={labelCls}>{t("settings.form.apiType", "API Type")}</label>
						<select className={inputCls} value={form.api} onChange={(e) => setForm({ ...form, api: e.target.value })}>
							{apiOptions.map((api) => <option key={api} value={api}>{api}</option>)}
						</select>
					</div>
					<div className="flex flex-wrap items-center gap-3 text-xs text-[var(--inno-text-muted)]">
						<label className="flex items-center gap-1.5"><input type="checkbox" className={checkboxCls} checked={form.reasoning} onChange={(e) => setForm({ ...form, reasoning: e.target.checked })} /> {t("settings.form.reasoning")}</label>
						<label className="flex items-center gap-1.5"><input type="checkbox" className={checkboxCls} checked={form.supportsImages} onChange={(e) => setForm({ ...form, supportsImages: e.target.checked })} /> {t("settings.form.supportsImages")}</label>
						<label className="flex items-center gap-1.5"><input type="checkbox" className={checkboxCls} checked={form.authHeader} onChange={(e) => setForm({ ...form, authHeader: e.target.checked })} /> {t("settings.form.authHeader")}</label>
						<label className="flex items-center gap-1.5"><input type="checkbox" className={checkboxCls} checked={form.bypassProxy} onChange={(e) => setForm({ ...form, bypassProxy: e.target.checked })} /> {t("settings.form.bypassProxy")}</label>
					</div>
					<p className="text-xs text-[var(--inno-text-subtle)]">{t("settings.form.supportsImagesHint")}</p>
				</div>
			)}

			<label className="mt-2 flex items-center gap-1.5 text-xs text-[var(--inno-text-muted)]">
				<input type="checkbox" className={checkboxCls} checked={form.makeDefault} onChange={(e) => setForm({ ...form, makeDefault: e.target.checked })} />
				{t("settings.form.makeDefault")}
			</label>
			{formError ? <div className="mt-2 rounded bg-[var(--inno-danger-bg)] px-2 py-1 text-xs text-[var(--inno-danger)]">{formError}</div> : null}
			<div className="mt-2 flex gap-2">
				<button className="rounded-md inno-primary-button px-3 py-1.5 text-xs text-white disabled:opacity-50" disabled={saving} onClick={() => void handleSave()}>
					{saving ? t("settings.savingProvider") : t("settings.saveProvider")}
				</button>
				<button className="rounded-md border border-[var(--inno-border)] px-3 py-1.5 text-xs text-[var(--inno-text-muted)] hover:bg-[var(--inno-surface-muted)]" onClick={onClose}>
					{t("common.cancel", "Cancel")}
				</button>
			</div>
		</div>
	);
}

/* ---------- Models category page ---------- */

export function ModelsSettings({ settings }: { settings: InnoSettings }) {
	const { t, i18n } = useTranslation();
	const managed = settings.serverManaged?.providers ?? false;
	const tenantProviders = Object.fromEntries(
		Object.entries(settings.providers).filter(([providerId]) => settings.providerSources?.[providerId] === "tenant"),
	);
	const [editingModel, setEditingModel] = useState<string | null>(null);
	const { isSavingModel, storeError } = useStoreSnapshot(settingsStore, () => ({
		isSavingModel: settingsStore.isSavingModel,
		storeError: settingsStore.error,
	}));

	// Only configured models are manageable; availableModels also contains the
	// built-in provider catalog, whose rows cannot be edited or deleted.
	const models = settings.configuredModels ?? [];

	const groups = new Map<string, InnoModelInfo[]>();
	for (const model of models) {
		const list = groups.get(model.provider) ?? [];
		list.push(model);
		groups.set(model.provider, list);
	}

	// Disambiguate duplicate preset headers with the provider ID or endpoint host.
	const presetCounts = new Map<string, number>();
	for (const providerId of groups.keys()) {
		const presetId = findPreset(providerId, settings.providers[providerId]?.baseUrl)?.id;
		if (presetId) presetCounts.set(presetId, (presetCounts.get(presetId) ?? 0) + 1);
	}

	return (
		<SettingsSection title={t("settings.tabs.models")} description={t("settings.sections.models.desc", "配置模型提供商与默认模型")}>
			{storeError ? (
				<div className="rounded-lg bg-[var(--inno-danger-bg)] px-3.5 py-2.5 text-sm text-[var(--inno-danger)]">
					{storeError}
				</div>
			) : null}

			{groups.size === 0 ? (
				<SettingsCard className="flex flex-col items-center justify-center px-6 py-12 text-center">
					<div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--inno-settings-control-bg)] text-[var(--inno-text-subtle)] shadow-[var(--inno-settings-control-shadow)]">
						<Cpu size={20} />
					</div>
					<p className="text-sm font-medium text-[var(--inno-text)]">{t("settings.modelsEmpty", "尚未配置模型")}</p>
					<p className="mt-1 text-xs text-[var(--inno-text-subtle)]">{t("settings.modelsEmptyHint", "点击右上角「添加模型」接入模型提供商")}</p>
				</SettingsCard>
			) : (
				<div className="grid gap-6">
					{[...groups.entries()].map(([providerId, providerModels]) => {
						const providerConfig = settings.providers[providerId];
						const providerManaged = managed || settings.providerSources?.[providerId] === "server";
						const preset = findPreset(providerId, providerConfig?.baseUrl);
						const presetLabel = preset ? presetDisplayName(preset, i18n.language) : providerId;
						const host = extractHost(providerConfig?.baseUrl);
						const presetHost = extractHost(preset?.baseUrl);
						const isDuplicatePreset = preset ? (presetCounts.get(preset.id) ?? 0) > 1 : false;
						const showProviderIdTag = Boolean(preset && (isDuplicatePreset || providerId.toLowerCase() !== preset.id));

						return (
							<SettingsGroup
								key={providerId}
								title={
									<span className="inline-flex min-w-0 items-center gap-2">
										{preset?.iconSrc ? <ProviderIcon providerId={providerId} size={18} /> : null}
										<span className="truncate">{presetLabel}</span>
										{showProviderIdTag ? (
											<span className="shrink-0 rounded-full bg-[var(--inno-settings-card-bg)] px-2 py-0.5 font-mono text-xs font-normal text-[var(--inno-text-subtle)]">
												{providerId}
											</span>
										) : null}
										{host && host !== presetLabel && host !== presetHost && (isDuplicatePreset || !preset) ? (
											<span className="truncate font-mono text-xs font-normal text-[var(--inno-text-subtle)]">{host}</span>
										) : null}
									</span>
								}
								action={preset?.docsUrl ? (
									<a
										className="mr-1 inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs text-[var(--inno-text-subtle)] transition-colors hover:bg-[var(--inno-settings-card-bg)] hover:text-[var(--inno-text)]"
										href={preset.docsUrl}
										target="_blank"
										rel="noreferrer"
									>
										{t("settings.wizard.docs", "文档")}
										<ExternalLink size={12} />
									</a>
								) : undefined}
							>
								<SettingsCard divided className="overflow-hidden">
									{providerModels.map((model) => {
										const key = modelKey(model);
										const current = settings.defaultProvider === model.provider && settings.defaultModel === model.id;
										const isEditing = !providerManaged && editingModel === key;

										if (isEditing) {
											return (
												<div key={key} className="!p-0">
													<ModelEditForm model={model} settings={settings} onClose={() => setEditingModel(null)} />
												</div>
											);
										}

										const modelBrandIcon = vendorIconForModel(model.id);

										return (
											<div key={key} className="group flex items-center justify-between gap-4 transition-colors">
												<div className="flex min-w-0 flex-1 items-center gap-3.5">
													<span
														className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--inno-settings-control-bg)] text-[var(--inno-text-subtle)] shadow-[var(--inno-settings-control-shadow)]"
														aria-hidden="true"
													>
														{modelBrandIcon ? (
															<BrandIcon icon={modelBrandIcon} size={18} />
														) : preset?.iconSrc ? (
															<ProviderIcon providerId={providerId} size={18} />
														) : (
															<Cpu size={16} />
														)}
													</span>
													<div className="min-w-0 flex-1">
														<div className="flex flex-wrap items-center gap-1.5">
															<span className="truncate text-sm font-medium text-[var(--inno-text)]">{model.name || model.id}</span>
															{model.reasoning ? (
																<span className="shrink-0 rounded-full bg-[var(--inno-settings-control-bg)] px-2 py-0.5 text-xs text-[var(--inno-text-muted)] shadow-[var(--inno-settings-control-shadow)]">
																	{t("settings.form.reasoning")}
																</span>
															) : null}
															{model.input.includes("image") ? (
																<span className="shrink-0 rounded-full bg-[var(--inno-settings-control-bg)] px-2 py-0.5 text-xs text-[var(--inno-text-muted)] shadow-[var(--inno-settings-control-shadow)]">
																	{t("settings.wizard.vision", "视觉")}
																</span>
															) : null}
														</div>
														<div className="mt-1 flex items-center gap-1.5 text-xs tabular-nums text-[var(--inno-text-subtle)]">
															<span>{formatTokens(model.contextWindow)} context</span>
															<span aria-hidden="true">·</span>
															<span>{formatTokens(model.maxTokens)} max</span>
														</div>
													</div>
												</div>

												<div className="flex shrink-0 items-center gap-1.5">
													{!providerManaged ? (
														<>
															<IconButton
																size="xs"
																shape="pill"
																className="opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
																title={t("common.edit", "编辑")}
																aria-label={t("common.edit", "编辑")}
																onClick={() => setEditingModel(key)}
															>
																<Pencil size={13} />
															</IconButton>
															<IconButton
																variant="danger"
																size="xs"
																shape="pill"
																className="opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
																title={t("common.delete", "删除")}
																aria-label={t("common.delete", "删除")}
																onClick={() => {
																	void promptConfirm({
																		message: t("settings.confirmDeleteModel", "确定删除模型「{{id}}」吗？此操作不可撤销。", { id: `${model.provider}/${model.id}` }),
																		confirmLabel: t("common.delete", "删除"),
																		danger: true,
																	}).then((confirmed) => {
																		if (confirmed) void settingsStore.deleteModel(model.provider, model.id);
																	});
																}}
															>
																<Trash2 size={13} />
															</IconButton>
														</>
													) : null}
													{current ? (
														<span className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--inno-accent-soft)] px-3 text-xs font-medium text-[var(--inno-accent)]">
															<Check size={12} strokeWidth={2.5} />
															{t("settings.current")}
														</span>
													) : (
														<Button
															variant="secondary"
															size="xs"
															shape="pill"
															disabled={isSavingModel}
															onClick={() => void settingsStore.switchModel(model.provider, model.id)}
														>
															{t("settings.use")}
														</Button>
													)}
												</div>
											</div>
										);
									})}
								</SettingsCard>
							</SettingsGroup>
						);
					})}
				</div>
			)}

			{/* New Provider — tenant-owned providers never expose platform credentials. */}
			{!managed ? <AddProviderWizard providers={tenantProviders} /> : null}
		</SettingsSection>
	);
}
