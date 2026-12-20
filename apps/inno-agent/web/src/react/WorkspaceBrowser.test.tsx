import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDragDropManager } from "react-dnd";
import { previewTabKey, workspaceStore } from "../stores/workspace-store.js";
import { workspacesStore } from "../stores/workspaces-store.js";
import { sessionsStore } from "../stores/sessions-store.js";
import type { WorkspaceFileDetail } from "../types/workspace.js";
import { WorkspaceBrowser } from "./WorkspaceBrowser.js";
import { InnoDndProvider } from "./ui/dnd-backend.js";
import { renderWithTooltipProvider as render } from "./test-utils.js";

vi.mock("@earendil-works/pi-web-ui", () => ({}));
vi.mock("./office/DocxPreview.js", () => ({ default: () => <div>Word preview</div> }));
vi.mock("./office/XlsxPreview.js", () => ({ default: () => <div>Workbook preview</div> }));
vi.mock("./office/PptxPreview.js", () => ({ default: () => <div>Presentation preview</div> }));
vi.mock("./LazyCodeEditor.js", () => ({
	LazyCodeEditor: ({ value, onChange }: { value: string; onChange(value: string): void }) => (
		<textarea aria-label="File editor" value={value} onChange={(event) => onChange(event.target.value)} />
	),
}));
vi.mock("react-i18next", () => {
	const t = (key: string, fallback?: string) => typeof fallback === "string" ? fallback : key;
	return { useTranslation: () => ({ t }) };
});

Object.defineProperties(HTMLDialogElement.prototype, {
	showModal: { configurable: true, value: function(this: HTMLDialogElement) { this.open = true; } },
	close: { configurable: true, value: function(this: HTMLDialogElement) { this.open = false; } },
});

function Browser({ onPreviewFile = vi.fn(), variant = "sidebar" }: {
	onPreviewFile?: (width: number) => void;
	variant?: "sidebar" | "workspace" | "preview";
}) {
	const dndManager = useDragDropManager();
	return <WorkspaceBrowser variant={variant} onPreviewFile={onPreviewFile} dndManager={dndManager} />;
}

function textFile(content = "Preview content"): WorkspaceFileDetail {
	return { name: "report.txt", path: "report.txt", kind: "text", mimeType: "text/plain", size: 100, updatedAt: "2026-10-24T00:00:00.000Z", content };
}

function activateFile(file: WorkspaceFileDetail, workspaceId: string | null = null) {
	workspaceStore.previewTabs = [{ path: file.path, name: file.name, workspaceId, file, isLoading: false, isEditing: false, editBuffer: "", isSaving: false, error: "", requestId: 0 }];
	workspaceStore.activePreviewPath = previewTabKey(workspaceStore.previewTabs[0]);
}

describe("Workspace browser variants and ownership", () => {
	beforeEach(() => {
		vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
		vi.stubGlobal("ResizeObserver", class {
			observe() {}
			unobserve() {}
			disconnect() {}
		});
		workspaceStore.tree = {
			name: "Project", path: "", root: "project", type: "directory",
			children: [
				{ name: "report.md", path: "report.md", type: "file", size: 100 },
				{ name: "photo.png", path: "photo.png", type: "file", size: 200 },
				{ name: "data.csv", path: "data.csv", type: "file", size: 300 },
				{ name: "docs", path: "docs", type: "directory", children: [
					{ name: "report.pdf", path: "docs/report.pdf", type: "file", size: 400 },
				] },
			],
		};
		workspaceStore.previewTabs = [];
		workspaceStore.activePreviewPath = null;
		workspaceStore.streamingPreview = null;
		workspaceStore.error = "";
		workspaceStore.isLoadingTree = false;
		workspaceStore.isMutating = false;
		workspaceStore.activeWorkspaceId = null;
		sessionsStore.currentSessionId = null;
		workspacesStore.workspaces = [];
		vi.spyOn(workspaceStore, "loadTree").mockResolvedValue();
		vi.spyOn(workspaceStore, "selectFile").mockResolvedValue();
		vi.spyOn(workspacesStore, "load").mockResolvedValue();
	});

	afterEach(() => {
		cleanup();
		workspaceStore.previewTabs = [];
		workspaceStore.activePreviewPath = null;
		workspaceStore.streamingPreview = null;
		workspaceStore.tree = null;
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it("renders preview-only content without a duplicate tree or sidebar controls", () => {
		activateFile(textFile("Preview remains visible"), "owner");
		const { container } = render(<InnoDndProvider><Browser variant="preview" /></InnoDndProvider>);
		expect(screen.getByText("Preview remains visible")).toBeTruthy();
		expect(screen.getByRole("button", { name: "编辑" })).toBeTruthy();
		expect(container.querySelector(".inno-workspace-tree-pane")).toBeNull();
		expect(screen.queryByRole("tree")).toBeNull();
		expect(screen.queryByRole("textbox", { name: "files.searchFiles" })).toBeNull();
		expect(screen.queryByRole("button", { name: /sidebar/i })).toBeNull();
	});

	it("keeps preview content mounted while a compact tree closes and reopens", () => {
		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 350, 700));
		activateFile(textFile("Compact preview"));
		const { container } = render(<InnoDndProvider><Browser variant="workspace" /></InnoDndProvider>);
		const preview = screen.getByText("Compact preview");
		const tree = container.querySelector(".inno-workspace-tree-pane")!;
		expect(tree.hasAttribute("inert")).toBe(true);
		fireEvent.click(screen.getByRole("button", { name: "展开侧栏" }));
		expect(tree.hasAttribute("inert")).toBe(false);
		fireEvent.click(within(tree as HTMLElement).getByRole("button", { name: "收起侧栏" }));
		expect(tree.hasAttribute("inert")).toBe(true);
		expect(screen.getByText("Compact preview")).toBe(preview);
	});

	it("searches nested files, combines filters, and opens the displayed owner", () => {
		workspaceStore.activeWorkspaceId = "filtered-owner";
		const onPreviewFile = vi.fn();
		const { container } = render(<InnoDndProvider><Browser onPreviewFile={onPreviewFile} /></InnoDndProvider>);
		fireEvent.change(screen.getByRole("textbox", { name: "files.searchFiles" }), { target: { value: "report" } });
		expect(container.querySelectorAll("[data-ws-path]")).toHaveLength(2);
		fireEvent.click(container.querySelector('[data-ws-path="docs/report.pdf"]')!);
		expect(onPreviewFile).toHaveBeenCalledWith(560);
		expect(workspaceStore.selectFile).toHaveBeenCalledWith("docs/report.pdf", undefined, "filtered-owner");
		fireEvent.click(screen.getByRole("button", { name: "workspace.filters.images" }));
		expect(screen.getByText("files.noResults")).toBeTruthy();
		fireEvent.change(screen.getByRole("textbox", { name: "files.searchFiles" }), { target: { value: "" } });
		expect(container.querySelectorAll("[data-ws-path]")).toHaveLength(1);
		expect(container.querySelector('[data-ws-path="photo.png"]')).toBeTruthy();
	});

	it("opens a filtered file with the keyboard menu, restores focus, and downloads from its owner", async () => {
		workspaceStore.activeWorkspaceId = "menu-owner";
		const downloads: string[] = [];
		vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function(this: HTMLAnchorElement) {
			downloads.push(new URL(this.href).searchParams.get("workspaceId")!);
		});
		const onPreviewFile = vi.fn();
		const { container } = render(<InnoDndProvider><Browser onPreviewFile={onPreviewFile} /></InnoDndProvider>);
		fireEvent.change(screen.getByRole("textbox", { name: "files.searchFiles" }), { target: { value: "photo" } });
		const row = screen.getByRole("button", { name: /photo.png/ });
		row.focus();
		fireEvent.keyDown(row, { key: "F10", shiftKey: true });
		fireEvent.keyDown(await screen.findByRole("menu"), { key: "Escape" });
		expect(document.activeElement).toBe(row);
		fireEvent.keyDown(row, { key: "ContextMenu" });
		fireEvent.click(await screen.findByRole("menuitem", { name: "在文件预览中打开" }));
		expect(onPreviewFile).toHaveBeenCalledOnce();
		expect(workspaceStore.selectFile).toHaveBeenCalledExactlyOnceWith("photo.png", undefined, "menu-owner");
		fireEvent.keyDown(row, { key: "ContextMenu" });
		fireEvent.click(await screen.findByRole("menuitem", { name: "下载副本" }));
		expect(downloads).toEqual(["menu-owner"]);
		expect(container.querySelector(".inno-context-menu-anchor")).toBeNull();
	});

	it("scopes bubbling context events so coexisting trees open only one menu", async () => {
		const { container } = render(
			<InnoDndProvider>
				<Browser />
				<Browser variant="workspace" />
			</InnoDndProvider>,
		);
		fireEvent.contextMenu(container.querySelector('[data-ws-path="report.md"]')!, { clientX: 124, clientY: 186 });
		expect(screen.getAllByRole("menu")).toHaveLength(1);
		expect(screen.getAllByRole("menuitem", { name: "Rename" })).toHaveLength(1);
		const anchor = document.body.querySelector<HTMLElement>(":scope > .inno-context-menu-anchor");
		expect(anchor?.style.left).toBe("124px");
		expect(anchor?.style.top).toBe("186px");
		fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
		await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
	});

	it("supports flat multi-select, select all, deselect all, cancel, and Escape", () => {
		const { container } = render(<InnoDndProvider><Browser /></InnoDndProvider>);
		fireEvent.change(screen.getByRole("textbox", { name: "files.searchFiles" }), { target: { value: "report" } });
		fireEvent.click(screen.getByRole("button", { name: "Select multiple files" }));
		const first = container.querySelector<HTMLElement>('[data-ws-path="report.md"]')!;
		const nested = container.querySelector<HTMLElement>('[data-ws-path="docs/report.pdf"]')!;
		const footer = container.querySelector<HTMLElement>(".inno-sidebar-files-footer")!;
		fireEvent.click(first);
		expect(within(footer).getByRole("button", { name: "Delete" })).toBeTruthy();
		expect(footer.querySelector(".inno-ui-checkbox")?.getAttribute("aria-checked")).toBe("mixed");
		fireEvent.click(within(footer).getByRole("button", { name: "Select all" }));
		expect(first.getAttribute("aria-pressed")).toBe("true");
		expect(nested.getAttribute("aria-pressed")).toBe("true");
		fireEvent.click(within(footer).getByRole("button", { name: "Deselect all" }));
		expect(within(footer).queryByRole("button", { name: "Delete" })).toBeNull();
		fireEvent.click(first);
		fireEvent.keyDown(first, { key: "Escape" });
		expect(screen.queryByRole("button", { name: "Exit multi-select" })).toBeNull();
		expect(within(footer).getByText("files.fileCount")).toBeTruthy();
	});

	it("clears selection and pending deletion when the workspace owner changes", async () => {
		const { container } = render(<InnoDndProvider><Browser /></InnoDndProvider>);
		fireEvent.click(screen.getByRole("button", { name: "Select multiple files" }));
		fireEvent.click(container.querySelector('[data-ws-path="report.md"]')!);
		fireEvent.click(screen.getByRole("button", { name: "Delete" }));
		expect(await screen.findByRole("dialog", { name: "Delete?" })).toBeTruthy();
		act(() => { void workspaceStore.setActiveWorkspace("new-owner"); });
		expect(screen.queryByRole("dialog", { name: "Delete?" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Exit multi-select" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
	});

	it("normalizes Arborist's synthetic root when creating a root file", async () => {
		const create = vi.spyOn(workspaceStore, "createItem").mockResolvedValue();
		const { container } = render(<InnoDndProvider><Browser /></InnoDndProvider>);
		const treeContainer = container.querySelector(".workspace-scroll")!;
		fireEvent.contextMenu(treeContainer, { clientX: 40, clientY: 60 });
		fireEvent.click(await screen.findByRole("menuitem", { name: "New File" }));
		await waitFor(() => expect(create).toHaveBeenCalledExactlyOnceWith("", "untitled.txt", "file"));
	});

	it("filters synthetic root nodes recursively instead of rendering them as folders", () => {
		workspaceStore.tree!.children = [{
			name: "__REACT_ARBORIST_INTERNAL_ROOT__",
			path: "__REACT_ARBORIST_INTERNAL_ROOT__",
			type: "directory",
			children: [{ name: "hidden.txt", path: "__REACT_ARBORIST_INTERNAL_ROOT__/hidden.txt", type: "file" }],
		}, ...workspaceStore.tree!.children!];
		const { container } = render(<InnoDndProvider><Browser /></InnoDndProvider>);
		expect(container.querySelector('[data-ws-path="__REACT_ARBORIST_INTERNAL_ROOT__"]')).toBeNull();
		expect(container.querySelector('[data-ws-path="report.md"]')).toBeTruthy();
	});
});
