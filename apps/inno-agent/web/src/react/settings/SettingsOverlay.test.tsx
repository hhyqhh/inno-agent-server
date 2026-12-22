import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithTooltipProvider as render } from "../test-utils.js";
import { SettingsOverlay } from "./SettingsOverlay.js";
import { appStore } from "../../stores/app-store.js";
import { settingsStore } from "../../stores/settings-store.js";
import type { InnoSettings } from "../../types/settings.js";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }) }));
vi.mock("../../i18n/index.js", () => ({ setLocale: vi.fn() }));
vi.mock("../../api/settings.js", () => ({
	saveThemeSettings: vi.fn(async () => ({})),
	getWebAccessSettings: vi.fn(async () => ({ defaultProvider: "auto", providers: [] })),
	saveWebAccessSettings: vi.fn(async () => ({ defaultProvider: "auto", providers: [] })),
	feishuQrRegister: vi.fn(),
	feishuQrStatus: vi.fn(),
	wechatQrLogin: vi.fn(),
	wechatQrStatus: vi.fn(),
	wechatStatus: vi.fn(async () => ({ connected: false })),
}));
vi.mock("../../api/wiki.js", () => ({
	getWikiStats: vi.fn(async () => ({ pageCount: 2, totalSize: 1024 })),
}));

function settingsFixture(): InnoSettings {
	return {
		defaultProvider: "openai",
		defaultModel: "gpt-4o",
		providers: {},
		availableModels: [],
		configuredModels: [],
		memory: { experimentMemoryEnabled: true, l2Enabled: true, l3Enabled: true },
		smartInput: { enabled: true, allowDrag: true, allowRightClick: true, allowAgentCommands: true, rules: [] },
		channels: {},
	} as InnoSettings;
}

afterEach(() => {
	cleanup();
	appStore.closeSettings();
	appStore.setSettingsTab("general");
	settingsStore.settings = null;
	vi.restoreAllMocks();
});

describe("SettingsOverlay", () => {
	it("renders four navigation groups and keeps Channels with Integrations", () => {
		vi.spyOn(settingsStore, "load").mockResolvedValue(undefined);
		settingsStore.settings = settingsFixture();
		appStore.openSettings("general");
		render(<SettingsOverlay />);

		for (const group of ["basic", "intelligence", "extensions", "system"]) {
			expect(screen.getByText(`settings.navGroups.${group}`)).toBeTruthy();
		}
		const integrations = screen.getByRole("button", { name: "settings.tabs.integrations" });
		const channels = screen.getByRole("button", { name: "settings.tabs.channels" });
		expect(integrations.parentElement).toBe(channels.parentElement);

		fireEvent.click(channels);
		expect(channels.getAttribute("aria-current")).toBe("page");
		expect(screen.getAllByText("settings.tabs.channels").length).toBeGreaterThan(1);
	});

	it("reveals the sticky header title on scroll and resets when switching tabs", () => {
		vi.spyOn(settingsStore, "load").mockResolvedValue(undefined);
		settingsStore.settings = settingsFixture();
		appStore.openSettings("general");
		const { container } = render(<SettingsOverlay />);
		const header = container.querySelector(".inno-settings-sticky-bar") as HTMLElement;
		const scroller = container.querySelector(".inno-centered-scroll") as HTMLElement;

		expect(header.getAttribute("data-scrolled")).toBe("false");
		Object.defineProperty(scroller, "scrollTop", { value: 64, writable: true, configurable: true });
		fireEvent.scroll(scroller);
		expect(header.getAttribute("data-scrolled")).toBe("true");
		expect(header.textContent).toContain("settings.tabs.general");

		fireEvent.click(screen.getByRole("button", { name: "settings.tabs.lab" }));
		expect(header.getAttribute("data-scrolled")).toBe("false");
		expect(header.textContent).toContain("settings.tabs.lab");
		expect(scroller.scrollTop).toBe(0);
	});

	it("labels memory switches and saves experiment memory changes", () => {
		vi.spyOn(settingsStore, "load").mockResolvedValue(undefined);
		const saveMemory = vi.spyOn(settingsStore, "saveMemory").mockResolvedValue(undefined);
		settingsStore.settings = settingsFixture();
		appStore.openSettings("memory");
		render(<SettingsOverlay />);

		for (const namespace of ["experiments", "l2", "memory"]) {
			expect(screen.getByRole("switch", { name: `settings.${namespace}.title` })).toBeTruthy();
		}
		fireEvent.click(screen.getByRole("switch", { name: "settings.experiments.title" }));
		expect(saveMemory).toHaveBeenCalledWith({ experimentMemoryEnabled: false });
	});

	it("keeps the floating two-column modal and centered 680px content on narrow desktops", () => {
		vi.spyOn(settingsStore, "load").mockResolvedValue(undefined);
		appStore.openSettings("general");
		const { container } = render(<SettingsOverlay />);
		const dialog = screen.getByRole("dialog", { name: "settings.title" });
		const aside = container.querySelector("aside") as HTMLElement;
		const content = container.querySelector(".inno-centered-scroll > div") as HTMLElement;

		expect(dialog.className).toContain("max-[440px]:flex-col");
		expect(dialog.className).not.toContain("max-md:flex-col");
		expect(aside.className).toContain("w-[clamp(152px,30vw,220px)]");
		expect(aside.className).not.toContain("md:max-[820px]:w-[64px]");
		expect(content.className).toContain("max-w-[680px]");
	});

	it("ignores backdrop drag-out and Escape while a nested dialog is open", () => {
		vi.spyOn(settingsStore, "load").mockResolvedValue(undefined);
		appStore.openSettings("general");
		const { container } = render(<SettingsOverlay />);
		const backdrop = container.querySelector(".inno-modal-backdrop") as HTMLElement;
		const dialog = screen.getByRole("dialog", { name: "settings.title" });

		fireEvent.pointerDown(dialog);
		fireEvent.click(backdrop);
		expect(appStore.settingsOpen).toBe(true);

		const nested = document.createElement("dialog");
		nested.open = true;
		document.body.appendChild(nested);
		try {
			fireEvent.keyDown(window, { key: "Escape" });
			expect(appStore.settingsOpen).toBe(true);
		} finally {
			nested.remove();
		}

		fireEvent.keyDown(window, { key: "Escape" });
		expect(appStore.settingsOpen).toBe(false);
	});
});
