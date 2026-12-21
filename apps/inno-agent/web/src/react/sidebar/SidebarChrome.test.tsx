import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithTooltipProvider as render } from "../test-utils.js";
import { SidebarUserMenu } from "./SidebarChrome.js";
import { appStore } from "../../stores/app-store.js";
import { themeStore } from "../../stores/theme-store.js";
import { setLocale } from "../../i18n/index.js";
import { signOut } from "../../api/auth.js";
import packageJson from "../../../package.json";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string) => key,
		i18n: { language: "zh-CN" },
	}),
}));
vi.mock("../../i18n/index.js", () => ({ setLocale: vi.fn() }));
vi.mock("../../api/auth.js", () => ({ signOut: vi.fn() }));

afterEach(() => {
	cleanup();
	themeStore.apply("light");
	vi.clearAllMocks();
});

function openRootMenu(compact = false) {
	render(<SidebarUserMenu compact={compact} />);
	const trigger = compact
		? screen.getByRole("button", { name: "nav.settings" })
		: screen.getByRole("button", { name: /Inno Agent/ });
	fireEvent.keyDown(trigger, { key: "Enter" });
}

describe("SidebarUserMenu", () => {
	it("renders the source cascading menu without unsupported update or scale actions", () => {
		openRootMenu();
		expect(screen.getByText(`v${packageJson.version}`)).toBeTruthy();
		expect(screen.getByRole("menuitem", { name: "nav.preferences" })).toBeTruthy();
		expect(screen.getByRole("menuitem", { name: "nav.settings" })).toBeTruthy();
		expect(screen.getByRole("menuitem", { name: "nav.about" })).toBeTruthy();
		expect(screen.queryByRole("menuitem", { name: "nav.checkUpdates" })).toBeNull();
	});

	it("opens general and about settings from top-level items", () => {
		const openSettings = vi.spyOn(appStore, "openSettings").mockImplementation(() => undefined);
		openRootMenu();
		fireEvent.click(screen.getByRole("menuitem", { name: "nav.settings" }));
		expect(openSettings).toHaveBeenCalledWith("general");

		cleanup();
		openRootMenu(true);
		fireEvent.click(screen.getByRole("menuitem", { name: "nav.about" }));
		expect(openSettings).toHaveBeenCalledWith("about");
	});

	it("signs out from the account menu", () => {
		vi.mocked(signOut).mockReturnValue(new Promise<void>(() => undefined));
		openRootMenu();
		fireEvent.click(screen.getByRole("menuitem", { name: "auth.signOut" }));
		expect(signOut).toHaveBeenCalledTimes(1);
	});

	it("keeps language and theme in preference submenus", async () => {
		const saveTheme = vi.spyOn(themeStore, "save").mockResolvedValue();
		openRootMenu();
		fireEvent.keyDown(screen.getByRole("menuitem", { name: "nav.preferences" }), { key: "ArrowRight" });

		const languageItem = await screen.findByRole("menuitem", { name: /nav\.language/ });
		const themeItem = screen.getByRole("menuitem", { name: /nav\.theme/ });
		expect(languageItem.textContent).toContain("settings.languageOptions.zh-CN");
		expect(themeItem.textContent).toContain("settings.themeOptions.light");

		fireEvent.keyDown(languageItem, { key: "ArrowRight" });
		fireEvent.click(await screen.findByRole("menuitemradio", { name: "settings.languageOptions.en" }));
		expect(setLocale).toHaveBeenCalledWith("en");

		fireEvent.keyDown(themeItem, { key: "ArrowRight" });
		fireEvent.click(await screen.findByRole("menuitemradio", { name: "settings.themeOptions.dark" }));
		expect(saveTheme).toHaveBeenCalledWith("dark");
	});
});
