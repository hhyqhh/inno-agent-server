import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appStore } from "../stores/app-store.js";
import { sessionsStore } from "../stores/sessions-store.js";
import { workspaceStore } from "../stores/workspace-store.js";
import { InnoDndProvider } from "./ui/dnd-backend.js";
import { WorkspacePanel } from "./WorkspacePanel.js";
import { renderWithTooltipProvider as render } from "./test-utils.js";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("./WorkspaceBrowser.js", () => ({
	WorkspaceBrowser: ({ variant }: { variant: string }) => <article aria-label="File preview" data-variant={variant}>Preview content</article>,
}));

function renderPanel(props: Partial<Parameters<typeof WorkspacePanel>[0]> = {}) {
	return render(
		<InnoDndProvider>
			<WorkspacePanel
				mode="half"
				width={520}
				onModeChange={vi.fn()}
				onWidthChange={vi.fn()}
				onPreviewFile={vi.fn()}
				{...props}
			/>
		</InnoDndProvider>,
	);
}

describe("WorkspacePanel portable surfaces", () => {
	beforeEach(() => {
		vi.stubGlobal("innerWidth", 1400);
		vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
		appStore.workspaceWidth = 520;
		appStore.sidebarCollapsed = true;
		workspaceStore.previewTabs = [];
		workspaceStore.activePreviewPath = null;
		workspaceStore.streamingPreview = null;
		workspaceStore.activeSurface = "preview";
		sessionsStore.currentSessionId = null;
	});

	afterEach(() => {
		cleanup();
		workspaceStore.previewTabs = [];
		workspaceStore.activePreviewPath = null;
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it.each([
		[true, "workspace"],
		[false, "preview"],
	])("maps showFileTree=%s to the %s browser and links the active tab panel", async (showFileTree, variant) => {
		workspaceStore.previewTabs = [{
			path: "a.ts", name: "a.ts", isLoading: false, isEditing: false, isSaving: false, editBuffer: "", error: "", requestId: 1,
			file: { path: "a.ts", name: "a.ts", kind: "text", mimeType: "text/plain", size: 1, updatedAt: "now", content: "a" },
		}];
		workspaceStore.activePreviewPath = "a.ts";
		renderPanel({ showFileTree });
		const article = await screen.findByRole("article", { name: "File preview" });
		expect(article.getAttribute("data-variant")).toBe(variant);
		const tabPanel = screen.getByRole("tabpanel");
		expect(tabPanel.id).toBe("workspace-previews-panel");
		expect(tabPanel.getAttribute("aria-labelledby")).toBe(screen.getByRole("tab", { name: "a.ts" }).id);
	});

	it("restores merged and standalone headers without remounting the shared tab panel", async () => {
		const view = renderPanel({ merged: false });
		await screen.findByRole("article", { name: "File preview" });
		const tabPanel = screen.getByRole("tabpanel");
		expect(view.container.querySelector(".inno-workspace-panel-header")).toBeTruthy();
		view.rerender(
			<InnoDndProvider>
				<WorkspacePanel mode="half" width={520} merged onModeChange={vi.fn()} onWidthChange={vi.fn()} onPreviewFile={vi.fn()} />
			</InnoDndProvider>,
		);
		expect(view.container.querySelector(".workspace-panel--merged")).toBeTruthy();
		expect(view.container.querySelector(".inno-workspace-panel-header")).toBeNull();
		expect(screen.getByRole("tabpanel")).toBe(tabPanel);
	});

	it("supports keyboard resizing with normal and Shift arrow steps", () => {
		const onWidthChange = vi.fn();
		renderPanel({ onWidthChange });
		const separator = screen.getByRole("separator", { name: "workspace.resize" });
		expect(separator.getAttribute("aria-orientation")).toBe("vertical");
		expect(separator.getAttribute("aria-valuenow")).toBe("520");
		fireEvent.keyDown(separator, { key: "ArrowLeft" });
		fireEvent.keyDown(separator, { key: "ArrowRight" });
		fireEvent.keyDown(separator, { key: "ArrowLeft", shiftKey: true });
		expect(onWidthChange.mock.calls).toEqual([[528], [512], [552]]);
	});

	it("marks the preview TabPanel inert while the conversation is visible", async () => {
		renderPanel({ merged: true, mode: "full", conversationVisible: true });
		await screen.findByLabelText("File preview");
		const tabPanel = document.getElementById("workspace-previews-panel")!;
		expect(tabPanel.hasAttribute("inert")).toBe(true);
		expect(tabPanel.getAttribute("aria-hidden")).toBe("true");
	});
});
