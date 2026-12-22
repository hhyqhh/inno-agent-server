import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithTooltipProvider as render } from "../test-utils.js";
import { ModelsSettings } from "./ModelsSettings.js";
import { settingsStore } from "../../stores/settings-store.js";
import type { InnoModelInfo, InnoSettings } from "../../types/settings.js";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, fallback?: string) => fallback ?? key,
		i18n: { language: "en" },
	}),
}));

const models: InnoModelInfo[] = [
	{
		id: "gpt-4o",
		name: "GPT-4o",
		provider: "openai",
		reasoning: false,
		input: ["text", "image"],
		contextWindow: 128000,
		maxTokens: 16384,
	},
	{
		id: "gpt-4o-mini",
		name: "GPT-4o mini",
		provider: "openai",
		reasoning: true,
		input: ["text"],
		contextWindow: 128000,
		maxTokens: 8192,
	},
];

function settingsFixture(managed = false): InnoSettings {
	return {
		defaultProvider: "openai",
		defaultModel: "gpt-4o",
		providers: {
			openai: {
				baseUrl: "https://api.openai.com/v1",
				apiKey: "masked",
				models: models.map(({ provider: _provider, ...model }) => model),
			},
		},
		availableModels: models,
		configuredModels: models,
		serverManaged: { providers: managed },
	};
}

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

describe("ModelsSettings", () => {
	it("hides every provider and model mutation when managed but keeps Use and current", () => {
		const switchModel = vi.spyOn(settingsStore, "switchModel").mockResolvedValue(undefined);
		const { container } = render(<ModelsSettings settings={settingsFixture(true)} />);

		expect(screen.queryByRole("button", { name: "编辑" })).toBeNull();
		expect(screen.queryByRole("button", { name: "删除" })).toBeNull();
		expect(screen.queryByText("settings.newProvider")).toBeNull();
		expect(screen.getByRole("button", { name: "settings.use" })).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "settings.use" }));
		expect(switchModel).toHaveBeenCalledWith("openai", "gpt-4o-mini");
		expect(screen.getByText("settings.current")).toBeTruthy();
		expect(screen.getByText("openai")).toBeTruthy();
		expect(screen.getByText("settings.form.reasoning")).toBeTruthy();
		expect(screen.getByText("视觉")).toBeTruthy();
		expect(container.querySelector(".inno-settings-card-divided")).toBeTruthy();
	});

	it("retains edit, delete, and add-provider controls when unmanaged", () => {
		render(<ModelsSettings settings={settingsFixture(false)} />);
		expect(screen.getAllByRole("button", { name: "编辑" })).toHaveLength(2);
		expect(screen.getAllByRole("button", { name: "删除" })).toHaveLength(2);
		expect(screen.getByText("settings.newProvider")).toBeTruthy();
	});

	it("allows tenant provider mutations while keeping platform providers read-only", () => {
		const settings = settingsFixture(false);
		const customModel: InnoModelInfo = {
			id: "my-model",
			name: "My model",
			provider: "custom",
			reasoning: false,
			input: ["text"],
			contextWindow: 32000,
			maxTokens: 4096,
		};
		settings.providerSources = { openai: "server", custom: "tenant" };
		settings.providers.custom = {
			baseUrl: "https://custom.example.com/v1",
			apiKey: "****cret",
			models: [{ id: customModel.id, name: customModel.name, reasoning: false, input: ["text"], contextWindow: 32000, maxTokens: 4096 }],
		};
		settings.configuredModels = [...models, customModel];
		render(<ModelsSettings settings={settings} />);

		expect(screen.getAllByRole("button", { name: "编辑" })).toHaveLength(1);
		expect(screen.getAllByRole("button", { name: "删除" })).toHaveLength(1);
		expect(screen.getByText("settings.newProvider")).toBeTruthy();
	});

	it("renders the source empty state without add-provider controls when managed", () => {
		const settings = settingsFixture(true);
		settings.providers = {};
		settings.configuredModels = [];
		const { container } = render(<ModelsSettings settings={settings} />);
		expect(screen.getByText("尚未配置模型")).toBeTruthy();
		expect(screen.queryByText("settings.newProvider")).toBeNull();
		expect(container.querySelector(".lucide-cpu")).toBeTruthy();
	});
});
