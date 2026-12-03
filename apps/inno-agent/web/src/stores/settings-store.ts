import { EventEmitter } from "./event-emitter.js";
import { getSettings, switchBackendModel, upsertProvider, deleteProviderApi, deleteModelApi, saveChannelsSettings, saveMemorySettings, saveSmartInputSettings, saveMarkdownSettings, saveGithubSettings, saveTavilySettings, saveSandboxSettings, type MemorySettingsPatch, type SandboxSettingsPayload } from "../api/settings.js";
import type { InnoSettings, SmartInputSettings, UpsertProviderRequest, ChannelsSettingsPayload } from "../types/settings.js";

const UI_SCALE_STORAGE_KEY = "inno-ui-scale";

export function applyUiScale(scale: UiScale | undefined): void {
	const resolved: UiScale = scale === "compact" ? "compact" : "comfortable";
	if (typeof document !== "undefined") {
		document.documentElement.dataset.uiScale = resolved;
	}
	try {
		if (typeof localStorage !== "undefined") {
			localStorage.setItem(UI_SCALE_STORAGE_KEY, resolved);
		}
	} catch {
		// Ignore storage failures (e.g. private browsing / restricted env).
	}
}

// Fast-path hydration before /api/settings resolves so there is no font-size flash.
try {
	if (typeof document !== "undefined" && typeof localStorage !== "undefined") {
		const cached = localStorage.getItem(UI_SCALE_STORAGE_KEY);
		if (cached === "comfortable" || cached === "compact") {
			document.documentElement.dataset.uiScale = cached;
		}
	}
} catch {
	// Ignore storage read failures.
}

interface SettingsStoreEvents {
	change: void;
}

class SettingsStoreImpl extends EventEmitter<SettingsStoreEvents> {
	settings: InnoSettings | null = null;
	isLoading = false;
	isSavingModel = false;
	isSavingThinkingLevel = false;
	isSavingProvider = false;
	isSavingChannels = false;
	isSavingMemory = false;
	isSavingGithub = false;
	isSavingTavily = false;
	isSavingSandbox = false;
	isSavingSmartInput = false;
	isSavingMarkdown = false;
	error: string | null = null;

	async load(): Promise<void> {
		this.isLoading = true;
		this.error = null;
		this.emit("change", undefined);
		try {
			this.settings = await getSettings();
		} catch (err) {
			this.settings = null;
			this.error = err instanceof Error ? err.message : "Failed to load settings";
		} finally {
			this.isLoading = false;
			this.emit("change", undefined);
		}
	}

	async switchModel(provider: string, model: string): Promise<void> {
		this.isSavingModel = true;
		this.error = null;
		this.emit("change", undefined);
		try {
			const timeout = new Promise<never>((_, reject) =>
				setTimeout(() => reject(new Error("Switch model timed out")), 10_000),
			);
			const next = await Promise.race([switchBackendModel(provider, model), timeout]);
			// Wait for the fresh settings snapshot before committing defaultModel so
			// defaultModel and activeThinkingLevel update atomically in one render
			// (otherwise the slider sees the new model paired with the old level and
			// snaps to index 0 before sliding back).
			await this.load();
			if (!this.settings && next) {
				this.emit("change", undefined);
			}
		} catch (err) {
			this.error = err instanceof Error ? err.message : "Failed to switch model";
			this.emit("change", undefined);
		} finally {
			this.isSavingModel = false;
			this.emit("change", undefined);
		}
	}

	/** Set the thinking level a model's conversation turns use; null clears it back to the model's default. */
	async setThinkingLevel(provider: string, model: string, level: InnoThinkingLevel | null): Promise<void> {
		this.isSavingThinkingLevel = true;
		this.error = null;
		this.emit("change", undefined);
		try {
			await setModelThinkingLevel(provider, model, level);
			await this.load();
		} catch (err) {
			this.error = err instanceof Error ? err.message : "Failed to set thinking level";
			this.emit("change", undefined);
		} finally {
			this.isSavingThinkingLevel = false;
			this.emit("change", undefined);
		}
	}

	async saveProvider(payload: UpsertProviderRequest): Promise<void> {
		this.isSavingProvider = true;
		this.error = null;
		this.emit("change", undefined);
		try {
			this.settings = await upsertProvider(payload);
			await this.load();
		} catch (err) {
			this.error = err instanceof Error ? err.message : "Failed to save provider";
			this.emit("change", undefined);
		} finally {
			this.isSavingProvider = false;
			this.emit("change", undefined);
		}
	}

	async deleteProvider(providerId: string): Promise<void> {
		this.isSavingProvider = true;
		this.error = null;
		this.emit("change", undefined);
		try {
			this.settings = await deleteProviderApi(providerId);
			await this.load();
		} catch (err) {
			this.error = err instanceof Error ? err.message : "Failed to delete provider";
			this.emit("change", undefined);
		} finally {
			this.isSavingProvider = false;
			this.emit("change", undefined);
		}
	}

	async deleteModel(providerId: string, modelId: string): Promise<void> {
		this.isSavingProvider = true;
		this.error = null;
		this.emit("change", undefined);
		try {
			this.settings = await deleteModelApi(providerId, modelId);
			await this.load();
		} catch (err) {
			this.error = err instanceof Error ? err.message : "Failed to delete model";
			this.emit("change", undefined);
		} finally {
			this.isSavingProvider = false;
			this.emit("change", undefined);
		}
	}

	async saveChannels(payload: ChannelsSettingsPayload): Promise<void> {
		this.isSavingChannels = true;
		this.error = null;
		this.emit("change", undefined);
		try {
			this.settings = await saveChannelsSettings(payload);
		} catch (err) {
			this.error = err instanceof Error ? err.message : "Failed to save channels";
			this.emit("change", undefined);
		} finally {
			this.isSavingChannels = false;
			this.emit("change", undefined);
		}
	}

	async saveMemory(patch: MemorySettingsPatch): Promise<void> {
		this.isSavingMemory = true;
		this.error = null;
		this.emit("change", undefined);
		try {
			this.settings = await saveMemorySettings(patch);
		} catch (err) {
			this.error = err instanceof Error ? err.message : "Failed to save memory settings";
			this.emit("change", undefined);
			throw err;
		} finally {
			this.isSavingMemory = false;
			this.emit("change", undefined);
		}
	}

	async saveSmartInput(payload: SmartInputSettings): Promise<void> {
		this.isSavingSmartInput = true;
		this.error = null;
		this.emit("change", undefined);
		try {
			this.settings = await saveSmartInputSettings(payload);
		} catch (err) {
			this.error = err instanceof Error ? err.message : "Failed to save smart input settings";
			this.emit("change", undefined);
			throw err;
		} finally {
			this.isSavingSmartInput = false;
			this.emit("change", undefined);
		}
	}

	async saveMathSingleDollar(enabled: boolean): Promise<void> {
		this.isSavingMarkdown = true;
		this.error = null;
		this.emit("change", undefined);
		try {
			this.settings = await saveMarkdownSettings(enabled);
		} catch (err) {
			this.error = err instanceof Error ? err.message : "Failed to save Markdown settings";
			this.emit("change", undefined);
			throw err;
		} finally {
			this.isSavingMarkdown = false;
			this.emit("change", undefined);
		}
	}

	async saveGithub(token: string): Promise<void> {
		this.isSavingGithub = true;
		this.error = null;
		this.emit("change", undefined);
		try {
			this.settings = await saveGithubSettings(token);
		} catch (err) {
			this.error = err instanceof Error ? err.message : "Failed to save GitHub settings";
			this.emit("change", undefined);
			throw err;
		} finally {
			this.isSavingGithub = false;
			this.emit("change", undefined);
		}
	}


	async saveTavily(apiKey: string): Promise<void> {
		this.isSavingTavily = true;
		this.error = null;
		this.emit("change", undefined);
		try {
			this.settings = await saveTavilySettings(apiKey);
		} catch (err) {
			this.error = err instanceof Error ? err.message : "Failed to save Tavily settings";
			this.emit("change", undefined);
			throw err;
		} finally {
			this.isSavingTavily = false;
			this.emit("change", undefined);
		}
	}

	async saveSandbox(payload: SandboxSettingsPayload): Promise<void> {
		this.isSavingSandbox = true;
		this.error = null;
		this.emit("change", undefined);
		try {
			this.settings = await saveSandboxSettings(payload);
		} catch (err) {
			this.error = err instanceof Error ? err.message : "Failed to save sandbox settings";
			this.emit("change", undefined);
			throw err;
		} finally {
			this.isSavingSandbox = false;
			this.emit("change", undefined);
		}
	}

}

export const settingsStore = new SettingsStoreImpl();
