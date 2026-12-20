import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { workspaceStore, isStartTab, previewTabKey } from "../stores/workspace-store.js";
import { workspacesStore } from "../stores/workspaces-store.js";
import { WorkspaceStartPage } from "./WorkspaceStartPage.js";
import { renderWithTooltipProvider as render } from "./test-utils.js";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }) }));

Object.defineProperties(HTMLDialogElement.prototype, {
	showModal: { configurable: true, value: function(this: HTMLDialogElement) { this.open = true; } },
	close: { configurable: true, value: function(this: HTMLDialogElement) { this.open = false; } },
});

beforeEach(() => {
	vi.spyOn(workspaceStore, "loadActivity").mockResolvedValue();
	workspaceStore.activity = { files: [], trackingIncomplete: false };
	workspaceStore.activityError = "";
	workspacesStore.workspaces = [
		{ id: "current", name: "Current project" },
		{ id: "other", name: "Other project" },
	] as typeof workspacesStore.workspaces;
	workspaceStore.activeWorkspaceId = "current";
	workspaceStore.isLoadingTree = false;
	workspaceStore.error = "";
	workspaceStore.tree = {
		name: "Current project",
		path: "",
		root: "project",
		type: "directory",
		children: [{
			name: "docs",
			path: "docs",
			type: "directory",
			children: [
				{ name: "older.md", path: "docs/older.md", type: "file", updatedAt: "2026-10-01T10:00:00Z" },
				{ name: "newer.md", path: "docs/newer.md", type: "file", updatedAt: "2026-10-23T10:00:00Z" },
			],
		}],
	};
	workspaceStore.recentFiles = [
		{ workspaceId: "current", path: "recent.ts", name: "recent.ts", openedAt: Date.now() },
		{ workspaceId: "other", path: "private.md", name: "private.md", openedAt: Date.now() },
	];
	workspaceStore.previewTabs = [{
		path: "draft.md",
		workspaceId: "current",
		name: "draft.md",
		isEditing: true,
		editBuffer: "unsaved draft",
		isSaving: false,
		isLoading: false,
		error: "",
		requestId: 1,
		file: { path: "draft.md", name: "draft.md", content: "original", updatedAt: "now", size: 8, kind: "markdown", mimeType: "text/markdown" },
	}];
	workspaceStore.openStartPage();
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.useRealTimers();
	delete document.documentElement.dataset.theme;
	workspaceStore.previewTabs = [];
	workspaceStore.activePreviewPath = null;
	workspaceStore.recentFiles = [];
	workspaceStore.tree = null;
	workspaceStore.error = "";
});

describe("File start page", () => {
	it.each(["light", "dark"])("merges recent and modified files and preserves compact drafts in %s mode", (theme) => {
		document.documentElement.dataset.theme = theme;
		const { container } = render(<WorkspaceStartPage />);
		expect(container.firstElementChild?.classList.contains("inno-workspace-start")).toBe(true);
		expect(screen.getByText("Current project")).toBeTruthy();
		expect(screen.queryByText("private.md")).toBeNull();
		const recent = screen.getByRole("region", { name: "workspaceStart.recent" });
		expect(within(recent).getAllByRole("button").map((button) => button.textContent)).toEqual([
			expect.stringContaining("recent.ts"),
			expect.stringContaining("newer.md"),
			expect.stringContaining("older.md"),
		]);
		fireEvent.click(screen.getByRole("button", { name: /draft.md/ }));
		expect(workspaceStore.activePreviewPath).toBe(previewTabKey({ path: "draft.md", workspaceId: "current" }));
		expect(workspaceStore.editBuffer).toBe("unsaved draft");
		expect(workspaceStore.previewTabs.some(isStartTab)).toBe(true);
	});

	it("keeps automatic backups out of recent files without hiding user copies", () => {
		const names = [
			"budget.backup-1793372128093-8b9d744f-88dd-47ea-914b-be27d1234567.xlsx",
			".office-backups/budget.xlsx/version.xlsx",
			"budget - 副本.xlsx",
		];
		for (const path of names) {
			workspaceStore.tree!.children!.push({ path, name: path.split("/").at(-1)!, type: "file", updatedAt: new Date().toISOString() });
			workspaceStore.recentFiles.push({ path, name: path.split("/").at(-1)!, workspaceId: "current", openedAt: Date.now() });
		}
		render(<WorkspaceStartPage />);
		expect(screen.queryByText(names[0])).toBeNull();
		expect(screen.queryByText("version.xlsx")).toBeNull();
		expect(screen.getByText("budget - 副本.xlsx")).toBeTruthy();
	});

	it("filters by top-level directory and search while hiding internal folders", () => {
		workspaceStore.tree!.children.push(
			{ name: ".skills", path: ".skills", type: "directory", children: [] },
			{ name: "__REACT_ARBORIST_INTERNAL_ROOT__", path: "__REACT_ARBORIST_INTERNAL_ROOT__", type: "directory", children: [] },
		);
		render(<WorkspaceStartPage />);
		fireEvent.keyDown(screen.getByRole("button", { name: "workspaceStart.filter" }), { key: "Enter" });
		expect(screen.queryByRole("menuitem", { name: ".skills" })).toBeNull();
		expect(screen.queryByRole("menuitem", { name: "__REACT_ARBORIST_INTERNAL_ROOT__" })).toBeNull();
		fireEvent.click(screen.getByRole("menuitem", { name: "docs" }));
		expect(screen.queryByText("recent.ts")).toBeNull();
		expect(screen.getByText("newer.md")).toBeTruthy();
		fireEvent.keyDown(screen.getByRole("button", { name: "workspaceStart.filter" }), { key: "Enter" });
		fireEvent.click(screen.getByRole("menuitem", { name: "workspaceStart.allDirectories" }));
		fireEvent.change(screen.getByRole("textbox", { name: "workspaceStart.search" }), { target: { value: "unmatched" } });
		expect(screen.getByRole("status").textContent).toBe("workspaceStart.noMatches");
	});

	it("uploads dropped files into the selected folder through the workspace store", async () => {
		const upload = vi.spyOn(workspaceStore, "uploadFiles").mockResolvedValue();
		render(<WorkspaceStartPage />);
		fireEvent.keyDown(screen.getByRole("button", { name: "workspaceStart.filter" }), { key: "Enter" });
		fireEvent.click(screen.getByRole("menuitem", { name: "docs" }));
		const file = new File(["hello"], "note.txt", { type: "text/plain" });
		fireEvent.drop(screen.getByRole("region", { name: "workspaceStart.recent" }), {
			dataTransfer: { files: [file], types: ["Files"], getData: () => "" },
		});
		await waitFor(() => expect(upload).toHaveBeenCalledWith("docs", [file]));
	});

	it("keeps upload and create actions in the compact launchpad", async () => {
		const upload = vi.spyOn(workspaceStore, "uploadFiles").mockResolvedValue();
		const create = vi.spyOn(workspaceStore, "createItem").mockResolvedValue();
		const select = vi.spyOn(workspaceStore, "selectFile").mockResolvedValue();
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-10-29T12:00:00Z"));
		const { container } = render(<WorkspaceStartPage />);
		const openRegion = screen.getByRole("region", { name: "workspaceStart.actions" });
		expect(openRegion.compareDocumentPosition(screen.getByRole("region", { name: "workspaceStart.recent" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
		expect(within(openRegion).getAllByRole("button")).toHaveLength(2);

		const file = new File(["hello"], "upload.txt", { type: "text/plain" });
		fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
		await vi.waitFor(() => expect(upload).toHaveBeenCalledWith("", [file]));
		fireEvent.keyDown(within(openRegion).getByRole("button", { name: "workspaceStart.new" }), { key: "Enter" });
		fireEvent.click(screen.getByRole("menuitem", { name: "workspaceStart.newMarkdown" }));
		const createdName = `笔记-${Date.now().toString().slice(-4)}.md`;
		await vi.waitFor(() => expect(create).toHaveBeenCalledWith("", createdName, "file"));
		expect(select).toHaveBeenCalledWith(createdName, undefined, "current", { replaceStartTab: true });
	});

	it("validates and creates a folder, then scopes the launchpad to it", async () => {
		const create = vi.spyOn(workspaceStore, "createItem").mockResolvedValue();
		render(<WorkspaceStartPage />);
		fireEvent.keyDown(screen.getByRole("button", { name: "workspaceStart.new" }), { key: "Enter" });
		fireEvent.click(screen.getByRole("menuitem", { name: "workspaceStart.newFolder" }));
		const dialog = screen.getByRole("dialog", { name: "workspaceStart.newFolder" });
		fireEvent.change(within(dialog).getByRole("textbox", { name: "workspaceStart.folderNameLabel" }), { target: { value: "bad/name" } });
		fireEvent.click(within(dialog).getByRole("button", { name: "workspaceStart.createAndOpen" }));
		expect(within(dialog).getByRole("alert").textContent).toBe("workspaceStart.folderNameInvalid");
		fireEvent.change(within(dialog).getByRole("textbox", { name: "workspaceStart.folderNameLabel" }), { target: { value: "notes" } });
		fireEvent.click(within(dialog).getByRole("button", { name: "workspaceStart.createAndOpen" }));
		await waitFor(() => expect(create).toHaveBeenCalledWith("", "notes", "directory"));
		await waitFor(() => expect(screen.queryByRole("dialog", { name: "workspaceStart.newFolder" })).toBeNull());
		expect(screen.getByRole("button", { name: "notes/" })).toBeTruthy();
	});

	it("revalidates recent files with their owner and retries tree errors", () => {
		const select = vi.spyOn(workspaceStore, "selectFile").mockResolvedValue();
		const reload = vi.spyOn(workspaceStore, "loadTree").mockResolvedValue();
		workspaceStore.error = "network";
		render(<WorkspaceStartPage />);
		fireEvent.click(screen.getByRole("button", { name: /recent.ts/ }));
		expect(select).toHaveBeenCalledWith("recent.ts", undefined, "current", { replaceStartTab: true });
		expect(screen.getByRole("alert").textContent).toBe("workspaceStart.loadFailed");
		fireEvent.click(screen.getByRole("button", { name: "workspaceStart.refresh" }));
		expect(reload).toHaveBeenCalledOnce();
	});

	it("shows other-workspace history only in All and opens with its owner", () => {
		const select = vi.spyOn(workspaceStore, "selectFile").mockResolvedValue();
		render(<WorkspaceStartPage />);
		fireEvent.keyDown(screen.getByRole("button", { name: "workspaceStart.filter" }), { key: "Enter" });
		fireEvent.click(screen.getByRole("menuitem", { name: "workspaceStart.scopeAll" }));
		fireEvent.click(screen.getByRole("button", { name: /private.md/ }));
		expect(select).toHaveBeenCalledWith("private.md", undefined, "other", { replaceStartTab: true });
		expect(workspaceStore.activeWorkspaceId).toBe("current");
		expect(screen.getByText(/Other project/)).toBeTruthy();
	});

	it("retains AI provenance when merging recent files and omits missing AI paths", () => {
		workspaceStore.recentFiles.unshift({ path: "draft.md", name: "draft.md", workspaceId: "current", openedAt: Date.now() });
		workspaceStore.recentFiles.unshift({ path: "docs/newer.md", name: "newer.md", workspaceId: "current", openedAt: Date.now() + 1000 });
		workspaceStore.activity.files = [{ path: "docs/newer.md", lastSeenAt: new Date(Date.now() + 2000).toISOString() }, { path: "missing.md", lastSeenAt: "2026-10-23" }];
		render(<WorkspaceStartPage />);
		expect(screen.getAllByText("draft.md")).toHaveLength(1);
		const newer = screen.getByRole("button", { name: /newer.md/ });
		expect(within(newer).getByText("workspaceStart.aiBadge")).toBeTruthy();
		expect(screen.getAllByText("newer.md")).toHaveLength(1);
		expect(screen.queryByText("missing.md")).toBeNull();
	});

	it("defaults to six files, expands, collapses, and searches beyond folded rows", () => {
		workspaceStore.recentFiles = Array.from({ length: 14 }, (_, index) => ({
			workspaceId: "current", path: `file-${index}.md`, name: `file-${index}.md`, openedAt: Date.now() - index * 1000,
		}));
		render(<WorkspaceStartPage />);
		const recent = screen.getByRole("region", { name: "workspaceStart.recent" });
		expect(within(recent).getAllByRole("button", { name: /file-\d+\.md/ })).toHaveLength(6);
		const expand = screen.getByRole("button", { name: "workspaceStart.showMore" });
		expect(expand.getAttribute("aria-expanded")).toBe("false");
		fireEvent.click(expand);
		expect(screen.getByText("file-13.md")).toBeTruthy();
		fireEvent.change(screen.getByRole("textbox", { name: "workspaceStart.search" }), { target: { value: "file-13" } });
		expect(screen.getByText("file-13.md")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "workspaceStart.showLess" })).toBeNull();
		fireEvent.change(screen.getByRole("textbox", { name: "workspaceStart.search" }), { target: { value: "" } });
		expect(screen.queryByText("file-13.md")).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "workspaceStart.showMore" }));
		fireEvent.click(screen.getByRole("button", { name: "workspaceStart.showLess" }));
		expect(within(recent).getAllByRole("button", { name: /file-\d+\.md/ })).toHaveLength(6);
	});

	it("applies file-type filters including code to drafts and recent files", () => {
		const names = ["report.DOCX", "guide.pdf", "slides.pptx", "table.xlsx", "photo.png", "lab.py"];
		workspaceStore.recentFiles = names.map((name) => ({ workspaceId: "current", path: name, name, openedAt: Date.now() }));
		render(<WorkspaceStartPage />);
		fireEvent.keyDown(screen.getByRole("button", { name: "workspaceStart.filter" }), { key: "Enter" });
		fireEvent.click(screen.getByRole("menuitem", { name: "workspaceStart.types.code" }));
		expect(screen.getByText("lab.py")).toBeTruthy();
		expect(screen.queryByText("slides.pptx")).toBeNull();
		for (const [kind, file] of [["ppt", "slides.pptx"], ["xls", "table.xlsx"], ["image", "photo.png"]]) {
			fireEvent.keyDown(screen.getByRole("button", { name: "workspaceStart.filter" }), { key: "Enter" });
			fireEvent.click(screen.getByRole("menuitem", { name: `workspaceStart.types.${kind}` }));
			expect(screen.getByText(file)).toBeTruthy();
			expect(screen.queryByText("draft.md")).toBeNull();
		}
	});

	it("labels temporary workspaces and omits repeated root-directory text", () => {
		workspaceStore.activeWorkspaceId = null;
		workspaceStore.tree!.name = ".tmp";
		workspaceStore.recentFiles = [{ workspaceId: null, name: "temp.docx", path: "temp.docx", openedAt: Date.now() }];
		render(<WorkspaceStartPage />);
		expect(screen.getAllByText("workspace.tempWorkspaceLabel").length).toBeGreaterThan(0);
		expect(screen.queryByText(".tmp")).toBeNull();
		expect(screen.getByText("temp.docx")).toBeTruthy();
	});

	it("ignores invalid timestamps and groups valid files by their latest event", () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(2026, 9, 29, 12));
		workspaceStore.recentFiles = [
			{ workspaceId: "current", name: "recent.ts", path: "recent.ts", openedAt: new Date(2026, 9, 28, 10).getTime() },
			{ workspaceId: "current", path: "invalid.md", name: "invalid.md", openedAt: 1e16 },
		];
		workspaceStore.tree!.children.push(
			{ name: "ai.md", path: "ai.md", type: "file", updatedAt: new Date(2026, 9, 27).toISOString() },
			{ path: "invalid-tree.md", name: "invalid-tree.md", type: "file", updatedAt: "not-a-date" },
		);
		workspaceStore.activity.files = [{ path: "ai.md", lastSeenAt: new Date(2026, 9, 29, 11).toISOString() }];
		render(<WorkspaceStartPage />);
		expect(screen.queryByText("invalid.md")).toBeNull();
		expect(screen.queryByText("invalid-tree.md")).toBeNull();
		expect(within(screen.getByRole("group", { name: "workspaceStart.today" })).getByText("ai.md")).toBeTruthy();
		expect(within(screen.getByRole("group", { name: "workspaceStart.yesterday" })).getByText("recent.ts")).toBeTruthy();
		expect(within(screen.getByRole("group", { name: "workspaceStart.earlier" })).getByText("older.md")).toBeTruthy();
	});
});
