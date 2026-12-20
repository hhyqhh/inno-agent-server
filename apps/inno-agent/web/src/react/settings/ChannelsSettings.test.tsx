import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChannelsSettings } from "./ChannelsSettings.js";
import { settingsStore } from "../../stores/settings-store.js";
import { feishuQrRegister, wechatQrLogin } from "../../api/settings.js";
import type { InnoSettings } from "../../types/settings.js";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("../../api/settings.js", () => ({
	feishuQrRegister: vi.fn(),
	feishuQrStatus: vi.fn(),
	wechatQrLogin: vi.fn(),
	wechatQrStatus: vi.fn(),
	wechatStatus: vi.fn(async () => ({ connected: false })),
}));

function settingsFixture(managed: boolean): InnoSettings {
	return {
		defaultProvider: "openai",
		defaultModel: "gpt-4o",
		providers: {},
		feishu: { appId: "cli_managed", appSecret: "masked" },
		channels: {
			feishu: { enabled: true, personalOnly: true, allowedUserIds: ["feishu-user"] },
			wechat: { enabled: true, allowedUserIds: ["wechat-user"] },
		},
		serverManaged: { channelCredentials: managed },
	};
}

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

describe("ChannelsSettings", () => {
	it("hides Feishu and WeChat credential-producing QR flows when managed", () => {
		render(<ChannelsSettings settings={settingsFixture(true)} />);
		expect(screen.queryByRole("button", { name: "settings.feishu.qrRegister" })).toBeNull();
		expect(screen.queryByRole("button", { name: "settings.channels.wechat.scanLogin" })).toBeNull();
		expect(screen.queryByDisplayValue("cli_managed")).toBeNull();
		expect(feishuQrRegister).not.toHaveBeenCalled();
		expect(wechatQrLogin).not.toHaveBeenCalled();
	});

	it("keeps status, enable switches, access controls, and credential-free save when managed", async () => {
		const save = vi.spyOn(settingsStore, "saveChannels").mockResolvedValue(undefined);
		render(<ChannelsSettings settings={settingsFixture(true)} />);

		expect(screen.getByText("settings.channels.feishu.configured")).toBeTruthy();
		expect(screen.getAllByRole("switch")).toHaveLength(2);
		expect(screen.getByRole("checkbox", { name: "settings.channels.personalOnly" })).toBeTruthy();
		expect(screen.getAllByLabelText("settings.channels.allowedUserIds")).toHaveLength(2);

		fireEvent.click(screen.getByRole("button", { name: "settings.channels.save" }));
		await waitFor(() => expect(save).toHaveBeenCalledOnce());
		expect(save).toHaveBeenCalledWith({
			channels: {
				feishu: { enabled: true, personalOnly: true, allowedUserIds: ["feishu-user"] },
				qq: { enabled: false, personalOnly: true, allowedUserIds: [] },
				wechat: { enabled: true, allowedUserIds: ["wechat-user"] },
			},
		});
		expect(save.mock.calls[0][0].feishu).toBeUndefined();
		expect(save.mock.calls[0][0].bridge).toBeUndefined();
	});

	it("retains both QR registration actions when credentials are unmanaged", async () => {
		vi.mocked(feishuQrRegister).mockReturnValue(new Promise(() => {}));
		render(<ChannelsSettings settings={settingsFixture(false)} />);
		const feishuButton = screen.getByRole("button", { name: "settings.feishu.qrRegister" });
		expect(screen.getByRole("button", { name: "settings.channels.wechat.scanLogin" })).toBeTruthy();
		fireEvent.click(feishuButton);
		await waitFor(() => expect(feishuQrRegister).toHaveBeenCalledOnce());
	});
});
