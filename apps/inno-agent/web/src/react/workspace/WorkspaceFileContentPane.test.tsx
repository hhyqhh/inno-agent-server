import { memo, useMemo } from "react";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { previewTabKey, workspaceStore } from "../../stores/workspace-store.js";
import type { WorkspaceFileDetail } from "../../types/workspace.js";
import { FileContentPane } from "./WorkspaceFileContentPane.js";
import { useWorkspaceFileBarLeading } from "../WorkspaceFileBar.js";
import { renderWithTooltipProvider as render } from "../test-utils.js";

const pushNoticeMock = vi.hoisted(() => vi.fn());
vi.mock("../ui/index.js", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../ui/index.js")>();
	return { ...actual, pushNotice: pushNoticeMock };
});

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("../WorkspaceStartPage.js", () => ({
	WorkspaceStartPage: ({ onToggleTree }: { onToggleTree?: () => void }) => <div>Start page<button onClick={onToggleTree}>Toggle tree</button></div>,
}));
vi.mock("./WorkspacePreviewPanes.js", () => ({
	CodeEditorPane: ({ value, onChange }: { value: string; onChange(value: string): void }) => <textarea aria-label="File editor" value={value} onChange={(event) => onChange(event.target.value)} />,
	MarkdownEditorPane: ({ value, onChange }: { value: string; onChange(value: string): void }) => <textarea aria-label="File editor" value={value} onChange={(event) => onChange(event.target.value)} />,
	Preview: memo(function Preview({ file }: { file: WorkspaceFileDetail }) {
		const leading = useMemo(() => <span>Preview tools</span>, []);
		useWorkspaceFileBarLeading(leading);
		return <div>{file.content}</div>;
	}),
	StreamingPreviewPane: ({ preview }: { preview: { title: string; content: string } }) => <div>{preview.title}{preview.content}</div>,
}));

function file(content = "original"): WorkspaceFileDetail {
	return { path: "draft.md", name: "draft.md", content, updatedAt: "now", size: content.length, kind: "markdown", mimeType: "text/markdown" };
}

function activateFile(editing = false, editBuffer = "original") {
	const current = file();
	workspaceStore.previewTabs = [{
		path: current.path,
		name: current.name,
		workspaceId: "owner",
		file: current,
		isLoading: false,
		isEditing: editing,
		editBuffer,
		isSaving: false,
		error: "",
		requestId: 1,
	}];
	workspaceStore.activePreviewPath = previewTabKey(workspaceStore.previewTabs[0]);
}

describe("WorkspaceFileContentPane", () => {
	beforeEach(() => {
		workspaceStore.previewTabs = [];
		workspaceStore.activePreviewPath = null;
		workspaceStore.streamingPreview = null;
		workspaceStore.error = "";
		pushNoticeMock.mockClear();
	});

	afterEach(() => {
		cleanup();
		workspaceStore.previewTabs = [];
		workspaceStore.activePreviewPath = null;
		workspaceStore.streamingPreview = null;
		vi.restoreAllMocks();
	});

	it("routes start tabs to the launchpad and preserves the tree toggle", () => {
		const toggle = vi.fn();
		workspaceStore.newStartPage();
		render(<FileContentPane sidebarOpen={false} onToggleSidebar={toggle} />);
		expect(screen.getByText("Start page")).toBeTruthy();
		expect(screen.queryByText("Preview tools")).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Toggle tree" }));
		expect(toggle).toHaveBeenCalledOnce();
	});

	it("restores preview-owned leading controls after switching through a start tab", () => {
		activateFile();
		const key = workspaceStore.activePreviewPath!;
		render(<FileContentPane sidebarOpen />);
		expect(screen.getByText("Preview tools")).toBeTruthy();
		expect(screen.getByText("original")).toBeTruthy();
		act(() => workspaceStore.newStartPage());
		expect(screen.getByText("Start page")).toBeTruthy();
		expect(screen.queryByText("Preview tools")).toBeNull();
		act(() => workspaceStore.activatePreview(key));
		expect(screen.getByText("Preview tools")).toBeTruthy();
		expect(screen.getByText("original")).toBeTruthy();
	});

	it("saves an edited text file with Cmd/Ctrl+S", async () => {
		activateFile(true, "edited");
		const save = vi.spyOn(workspaceStore, "saveFile").mockResolvedValue(true);
		render(<FileContentPane sidebarOpen />);
		fireEvent.keyDown(window, { key: "s", metaKey: true });
		await waitFor(() => expect(save).toHaveBeenCalledOnce());
		fireEvent.keyDown(window, { key: "S", ctrlKey: true });
		await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
		expect(pushNoticeMock).toHaveBeenCalledTimes(2);
	});

	it("does not announce a save that the store reports as failed", async () => {
		activateFile(true, "edited");
		const save = vi.spyOn(workspaceStore, "saveFile").mockResolvedValue(false);
		render(<FileContentPane sidebarOpen />);
		fireEvent.keyDown(window, { key: "s", metaKey: true });
		await waitFor(() => expect(save).toHaveBeenCalledOnce());
		expect(pushNoticeMock).not.toHaveBeenCalled();
	});

	it("guards dirty editors with beforeunload and discard confirmation", () => {
		activateFile(true, "edited");
		const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
		render(<FileContentPane sidebarOpen />);
		const beforeUnload = new Event("beforeunload", { cancelable: true });
		window.dispatchEvent(beforeUnload);
		expect(beforeUnload.defaultPrevented).toBe(true);
		fireEvent.click(screen.getByRole("button", { name: "wordEditor.back" }));
		expect(confirm).toHaveBeenCalledOnce();
		expect(workspaceStore.isEditing).toBe(true);
		confirm.mockReturnValue(true);
		fireEvent.click(screen.getByRole("button", { name: "wordEditor.back" }));
		expect(workspaceStore.isEditing).toBe(false);
	});

	it("renders an empty single-pane preview without stale file chrome", () => {
		const { container } = render(<FileContentPane sidebarOpen={false} emptyWhenUnselected />);
		expect(container.firstChild).toBeNull();
	});
});
