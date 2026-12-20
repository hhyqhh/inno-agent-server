import { createContext, useCallback, useContext, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Tree, type TreeApi, type CreateHandler, type RenameHandler, type DeleteHandler, type MoveHandler, type NodeRendererProps } from "react-arborist";
import type { DragDropManager } from "dnd-core";
import { AlertTriangle, AppWindow, ChevronRight, Download, File, FilePlus, FileSpreadsheet, FileText, FileType, Folder, FolderOpen, FolderPlus, Globe, ListChecks, PanelLeftClose, Pencil, Presentation, RefreshCw, Search, Sparkles, Trash2, X } from "lucide-react";
import { workspaceStore } from "../stores/workspace-store.js";
import { workspacesStore } from "../stores/workspaces-store.js";
import { sessionsStore } from "../stores/sessions-store.js";
import { appStore } from "../stores/app-store.js";
import { getSessionWorkspace } from "../api/workspaces.js";
import { triggerDownload, workspaceFileUrl, workspaceFolderZipUrl } from "../api/workspace.js";
import type { ArboristNode, WorkspaceFileKind, WorkspaceTreeNode as WorkspaceTreeNodeData } from "../types/workspace.js";
import { useStoreSnapshot } from "./hooks.js";
import { Button, ConfirmCard, ContextMenu, Dialog, focusWithoutTooltip, IconButton, Input, PromptButton, Tooltip, type ContextMenuItem } from "./ui/index.js";
import { getLongPressHandlers } from "./ui/long-press.js";
import { FileName } from "./FileName.js";
import { buildDragFilePanel, hiddenDragImage } from "./chat/smart-input/drag-utils.js";
import { DEFAULT_UPLOAD_MAX_LABEL, getOversizedFiles } from "../utils/upload-limits.js";
import { artifactToneForName, collectFilesByExtension, filesFromDataTransfer, FILTER_EXTS, FILTER_ORDER, formatSize, isCsvName, type ArtifactFilter } from "./workspace/workspace-file-utils.js";
import { FileContentPane } from "./workspace/WorkspaceFileContentPane.js";

export type PreviewFileHandler = (minimumWidth: number) => void | Promise<void>;

const ARBORIST_INTERNAL_ROOT_ID = "__REACT_ARBORIST_INTERNAL_ROOT__";
const TREE_PANE_WIDTH = 260;
const PREVIEW_MIN_WIDTH = 150;
const WORKSPACE_BROWSER_GAP = 12;
const WORKSPACE_BROWSER_PADDING = 12;
const CONTENT_REVEAL_WIDTH = TREE_PANE_WIDTH + PREVIEW_MIN_WIDTH + WORKSPACE_BROWSER_GAP + WORKSPACE_BROWSER_PADDING * 2;
const DEFAULT_PREVIEW_PANEL_WIDTH = 560;

function toPortableArboristNodes(nodes: WorkspaceTreeNodeData[]): ArboristNode[] {
	return nodes.filter((node) => node.name !== ARBORIST_INTERNAL_ROOT_ID && node.path !== ARBORIST_INTERNAL_ROOT_ID).map((node) => ({
		id: node.path || node.name,
		name: node.name,
		isLeaf: node.type === "file",
		path: node.path,
		size: node.size,
		updatedAt: node.updatedAt,
		children: node.children ? toPortableArboristNodes(node.children) : undefined,
	}));
}

function normalizeArboristParentId(parentId: string | null | undefined): string {
	return !parentId || parentId === ARBORIST_INTERNAL_ROOT_ID ? "" : parentId;
}

function nodeIcon(name: string, isDir: boolean, isOpen: boolean) {
	if (isDir) return isOpen ? <FolderOpen size={14} /> : <Folder size={14} />;
	const lower = name.toLowerCase();
	if (lower.endsWith(".md")) return <FileText size={14} />;
	if (lower.endsWith(".pdf")) return <FileType size={14} />;
	if (lower.endsWith(".html") || lower.endsWith(".htm")) return <Globe size={14} />;
	if (lower.endsWith(".pptx")) return <Presentation size={14} />;
	if (lower.endsWith(".xlsx")) return <FileSpreadsheet size={14} />;
	if (lower.endsWith(".doc") || lower.endsWith(".docx")) return <FileText size={14} />;
	return <File size={14} />;
}

function artifactIcon(name: string, kind?: WorkspaceFileKind) {
	const lower = name.toLowerCase();
	if (kind === "image") return <FileType size={17} />;
	if (lower.endsWith(".pptx")) return <Presentation size={17} />;
	if (lower.endsWith(".xlsx") || isCsvName(lower)) return <FileSpreadsheet size={17} />;
	if (lower.endsWith(".pdf")) return <FileType size={17} />;
	if (lower.endsWith(".html") || lower.endsWith(".htm")) return <Globe size={17} />;
	if (lower.endsWith(".docx") || lower.endsWith(".md") || lower.endsWith(".markdown")) return <FileText size={17} />;
	return <File size={17} />;
}

interface WorkspaceDragItem { name: string; path: string; source: "workspace" }
interface WorkspaceMultiSelectState {
	enabled: boolean;
	selectedIds: ReadonlySet<string>;
	selectedFiles: ReadonlyArray<WorkspaceDragItem>;
	toggleFile(path: string): void;
	addFile(path: string): void;
	exit(): void;
}
const WorkspaceMultiSelectContext = createContext<WorkspaceMultiSelectState>({
	enabled: false,
	selectedIds: new Set(),
	selectedFiles: [],
	toggleFile: () => undefined,
	addFile: () => undefined,
	exit: () => undefined,
});
const WorkspaceTreeNodeContext = createContext<{ isSidebar: boolean; onPreviewFile?: PreviewFileHandler }>({ isSidebar: false });

function collectSelectedWorkspaceFiles(nodes: ArboristNode[], selectedIds: ReadonlySet<string>, out: WorkspaceDragItem[] = []): WorkspaceDragItem[] {
	for (const node of nodes) {
		if (node.isLeaf && selectedIds.has(node.path)) out.push({ name: node.name, path: node.path, source: "workspace" });
		if (node.children) collectSelectedWorkspaceFiles(node.children, selectedIds, out);
	}
	return out;
}

function revealAndSelectTreeFile(tree: TreeApi<ArboristNode> | null, path: string): void {
	if (!tree || !path) return;
	tree.openParents(path);
	const selectVisibleNode = () => {
		const node = tree.get(path);
		if (!node) return false;
		if (!node.isSelected) node.select();
		tree.scrollTo(path);
		return true;
	};
	if (!selectVisibleNode()) window.requestAnimationFrame(selectVisibleNode);
}

function WorkspaceTreeNode({ node, style, dragHandle }: NodeRendererProps<ArboristNode>) {
	const { isSidebar, onPreviewFile } = useContext(WorkspaceTreeNodeContext);
	const rowRef = useRef<HTMLDivElement>(null);
	const isDir = !node.isLeaf;
	const isFileDragSource = node.isLeaf && !node.isEditing;
	const multiSelect = useContext(WorkspaceMultiSelectContext);
	const selected = multiSelect.enabled ? multiSelect.selectedIds.has(node.data.path) : !isSidebar && node.isSelected;
	return (
		<div
			ref={(element) => {
				rowRef.current = element;
				if (!isFileDragSource) dragHandle?.(element);
			}}
			draggable={isFileDragSource}
			style={style}
			data-ws-path={node.data.path}
			data-selected={selected}
			className={isSidebar ? `inno-sidebar-file-row group text-sm${isFileDragSource ? " inno-smart-ws-drag-row" : ""}` : `group flex cursor-pointer select-none items-center gap-1.5 rounded-md px-2 py-1 text-xs ${selected ? "bg-[var(--inno-accent-soft)] text-[var(--inno-accent)]" : "text-[var(--inno-text-muted)] hover:bg-[var(--inno-surface-muted)] hover:text-[var(--inno-text)]"} ${isFileDragSource ? "inno-smart-ws-drag-row" : ""}`}
			onDragStart={(event) => {
				if (!isFileDragSource) return;
				event.stopPropagation();
				const item = { name: node.data.name, path: node.data.path, source: "workspace" as const };
				const items = multiSelect.enabled && multiSelect.selectedIds.has(node.data.path) && multiSelect.selectedFiles.length > 0 ? [...multiSelect.selectedFiles] : [item];
				const payload = items.length === 1 ? items[0] : { source: "workspace" as const, items };
				if (items.length > 1) event.currentTarget.dataset.multiDrag = "1";
				event.dataTransfer.setData("application/x-inno-file", JSON.stringify(payload));
				event.dataTransfer.setData("text/plain", `ws:${node.data.path}`);
				event.dataTransfer.effectAllowed = "copy";
				const dragImage = buildDragFilePanel(items, true);
				window.dispatchEvent(new CustomEvent("inno-smart-dragstart", { detail: { items } }));
				if (document.body.classList.contains("inno-smart-dragging")) event.dataTransfer.setDragImage(hiddenDragImage(), 0, 0);
				else event.dataTransfer.setDragImage(dragImage, 6, dragImage.offsetHeight + 2);
				window.setTimeout(() => dragImage.remove(), 0);
			}}
			onDragEnd={(event) => {
				if (!isFileDragSource) return;
				event.stopPropagation();
				if (event.currentTarget.dataset.multiDrag === "1") {
					delete event.currentTarget.dataset.multiDrag;
					multiSelect.exit();
				}
				window.dispatchEvent(new CustomEvent("inno-smart-dragend"));
			}}
			onClick={(event) => {
				event.stopPropagation();
				if (isDir) { node.toggle(); return; }
				if (multiSelect.enabled) { multiSelect.toggleFile(node.data.path); return; }
				if (!isSidebar && node.isSelected) {
					node.deselect();
					if (onPreviewFile) void onPreviewFile(DEFAULT_PREVIEW_PANEL_WIDTH);
					return;
				}
				if (isSidebar) node.deselect();
				else node.select();
				workspaceStore.clearStreamingPreview();
				if (onPreviewFile) void onPreviewFile(DEFAULT_PREVIEW_PANEL_WIDTH);
				else {
					if (appStore.workspaceWidth < CONTENT_REVEAL_WIDTH) appStore.setWorkspaceWidth(DEFAULT_PREVIEW_PANEL_WIDTH);
					if (appStore.workspaceMode === "quarter") appStore.setWorkspaceMode("half");
				}
				void workspaceStore.selectFile(node.data.path);
			}}
			onContextMenu={(event) => {
				event.preventDefault();
				event.stopPropagation();
				if (!isDir && !selected) {
					if (multiSelect.enabled) multiSelect.addFile(node.data.path);
					else node.select();
				}
				event.currentTarget.dispatchEvent(new CustomEvent("workspace-ctx", { detail: { x: event.clientX, y: event.clientY, node: node.data }, bubbles: true }));
			}}
			{...getLongPressHandlers((x, y) => {
				if (!isDir && !selected) {
					if (multiSelect.enabled) multiSelect.addFile(node.data.path);
					else node.select();
				}
				rowRef.current?.dispatchEvent(new CustomEvent("workspace-ctx", { detail: { x, y, node: node.data }, bubbles: true }));
			})}
		>
			{isSidebar ? (
				<span className="inno-sidebar-file-leading" aria-hidden={isDir || !multiSelect.enabled ? "true" : undefined}>
					{isDir ? <ChevronRight size={12} className={`inno-sidebar-file-chevron${node.isOpen ? " is-open" : ""}`} aria-hidden="true" /> : multiSelect.enabled ? <span className="inno-ui-checkbox pointer-events-none" role="checkbox" aria-checked={selected} aria-label={node.data.name} /> : null}
				</span>
			) : multiSelect.enabled && !isDir ? <span className="inno-ui-checkbox pointer-events-none" role="checkbox" aria-checked={selected} aria-label={node.data.name} /> : null}
			<span className="inno-workspace-file-icon flex h-4 w-4 shrink-0 items-center justify-center text-[var(--inno-text-subtle)]">{nodeIcon(node.data.name, isDir, node.isOpen)}</span>
			{node.isEditing ? (
				<Input
					size="sm"
					autoFocus
					className="min-w-0 flex-1 rounded border border-[var(--inno-border)] bg-[var(--inno-surface)] px-1 py-0.5 text-xs outline-none"
					defaultValue={node.data.name}
					onFocus={(event) => {
						const value = event.currentTarget.value;
						const dotIndex = node.isLeaf ? value.lastIndexOf(".") : -1;
						event.currentTarget.setSelectionRange(0, dotIndex > 0 ? dotIndex : value.length);
					}}
					onBlur={() => node.reset()}
					onKeyDown={(event) => {
						if (event.key === "Escape") node.reset();
						if (event.key === "Enter") node.submit(event.currentTarget.value);
					}}
				/>
			) : <>
				<FileName name={node.data.name} className="min-w-0 flex-1" />
				{node.isLeaf ? <span className={isSidebar ? "inno-sidebar-file-size text-xs" : "text-[length:var(--inno-font-size-2xs)] opacity-50"}>{formatSize(node.data.size)}</span> : null}
			</>}
		</div>
	);
}

interface CtxMenuState {
	x: number;
	y: number;
	nodePath: string;
	workspaceId: string | null;
	trigger?: HTMLElement;
	isDir: boolean;
	isRoot?: boolean;
}

function WorkspaceContextMenu({ state, onClose, treeRef, onOpenFile }: {
	state: CtxMenuState;
	onClose(): void;
	treeRef: RefObject<TreeApi<ArboristNode> | null>;
	onOpenFile(path: string, workspaceId: string | null): void;
}) {
	const { t } = useTranslation();
	const workspaceId = state.workspaceId ?? undefined;
	const fileActions: ContextMenuItem[] = state.isDir ? [] : [
		{ icon: <AppWindow size={14} />, label: t("preview.openInPreview", "在文件预览中打开"), onSelect: () => onOpenFile(state.nodePath, state.workspaceId) },
		{ icon: <Download size={14} />, label: t("preview.downloadCopy", "下载副本"), onSelect: () => triggerDownload(workspaceFileUrl(state.nodePath, workspaceId, true)) },
	];
	const items: ContextMenuItem[] = state.isRoot ? [
		{ icon: <FilePlus size={14} />, label: t("files.newFile", "New File"), onSelect: () => { void treeRef.current?.create({ parentId: null, type: "leaf" }); } },
		{ icon: <FolderPlus size={14} />, label: t("files.newFolder", "New Folder"), onSelect: () => { void treeRef.current?.create({ parentId: null, type: "internal" }); } },
		{ icon: <Download size={14} />, separatorBefore: true, label: t("files.downloadFolder", "Download as ZIP"), onSelect: () => triggerDownload(workspaceFolderZipUrl("", workspaceId)) },
	] : !treeRef.current ? fileActions : [
		...fileActions,
		...(state.isDir ? [
			{ icon: <FilePlus size={14} />, label: t("files.newFileHere", "New File Here"), onSelect: () => { const node = treeRef.current?.get(state.nodePath); node?.open(); void treeRef.current?.create({ parentId: state.nodePath, type: "leaf" }); } },
			{ icon: <FolderPlus size={14} />, label: t("files.newFolderHere", "New Folder Here"), onSelect: () => { const node = treeRef.current?.get(state.nodePath); node?.open(); void treeRef.current?.create({ parentId: state.nodePath, type: "internal" }); } },
		] : []),
		{ icon: <Pencil size={14} />, label: t("files.rename", "Rename"), onSelect: () => { const node = treeRef.current?.get(state.nodePath); void node?.edit(); } },
		...(state.isDir ? [{ icon: <Download size={14} />, label: t("files.downloadFolder", "Download as ZIP"), onSelect: () => triggerDownload(workspaceFolderZipUrl(state.nodePath, workspaceId)) }] : []),
		{ icon: <Trash2 size={14} />, separatorBefore: true, label: t("files.delete", "Delete"), danger: true, onSelect: () => { const node = treeRef.current?.get(state.nodePath); if (node) void treeRef.current?.delete(node.id); } },
	];
	return <ContextMenu x={state.x} y={state.y} items={items} onClose={onClose} />;
}

function DeleteConfirm({ paths, onConfirm, onCancel }: { paths: string[]; onConfirm(): void; onCancel(): void }) {
	const { t } = useTranslation();
	const names = paths.map((path) => path.split("/").pop() || path);
	return (
		<Dialog label={t("files.confirmDelete", "Delete?")} className="inno-prompt-dialog" onClose={onCancel}>
			<ConfirmCard
				className="w-[min(400px,88vw)]"
				icon={<AlertTriangle size={20} className="shrink-0 text-[var(--inno-danger)]" />}
				title={t("files.confirmDelete", "Delete?")}
				description={names.length === 1 ? names[0] : t("files.selectedItemsCount", "{{count}} 个项目", { count: names.length })}
				actions={<><PromptButton variant="secondary" onClick={onCancel}>{t("common.cancel", "Cancel")}</PromptButton><PromptButton variant="danger" onClick={onConfirm}>{t("common.delete", "Delete")}</PromptButton></>}
			/>
		</Dialog>
	);
}

export function WorkspaceBrowser({ onPreviewFile, dndManager, variant = "workspace" }: {
	onPreviewFile?: PreviewFileHandler;
	dndManager: DragDropManager;
	variant?: "workspace" | "sidebar" | "preview";
}) {
	const { t } = useTranslation();
	const isSidebar = variant === "sidebar";
	const isPreview = variant === "preview";
	const treeRef = useRef<TreeApi<ArboristNode>>(null);
	const skillUploadRef = useRef<HTMLInputElement>(null);
	const rootRef = useRef<HTMLDivElement>(null);
	const treeContainerRef = useRef<HTMLDivElement>(null);
	const [treeHeight, setTreeHeight] = useState(400);
	const [compactTree, setCompactTree] = useState(false);
	const [sidebarOpen, setSidebarOpen] = useState(() => typeof window === "undefined" || !window.matchMedia("(max-width: 767px)").matches);
	const [ctxMenu, setCtxMenu] = useState<CtxMenuState | null>(null);
	const [deleteConfirm, setDeleteConfirm] = useState<{ ids: string[] } | null>(null);
	const [isDragOver, setIsDragOver] = useState(false);
	const [uploadError, setUploadError] = useState("");
	const uploadErrorTimerRef = useRef<number | null>(null);
	const [multiSelectMode, setMultiSelectMode] = useState(false);
	const [selectedFileIds, setSelectedFileIds] = useState<string[]>([]);
	const [typeFilter, setTypeFilter] = useState<ArtifactFilter>("all");
	const [searchQuery, setSearchQuery] = useState("");
	const deferredSearchQuery = useDeferredValue(searchQuery);
	const showFlatList = typeFilter !== "all" || (isSidebar && deferredSearchQuery.trim().length > 0);

	const state = useStoreSnapshot(workspaceStore, () => isPreview ? {
		tree: null,
		currentFilePath: null,
		currentFile: null,
		isLoadingTree: false,
		isMutating: false,
		activeWorkspaceId: null,
		fileWorkspaceId: null,
		activePreviewPath: workspaceStore.activePreviewPath,
	} : {
		tree: workspaceStore.tree,
		currentFilePath: workspaceStore.currentFile?.path ?? null,
		currentFile: workspaceStore.currentFile,
		isLoadingTree: workspaceStore.isLoadingTree,
		isMutating: workspaceStore.isMutating,
		activeWorkspaceId: workspaceStore.activeWorkspaceId,
		fileWorkspaceId: workspaceStore.currentFileWorkspaceId,
		activePreviewPath: workspaceStore.activePreviewPath,
	});
	const wsState = useStoreSnapshot(workspacesStore, () => ({ list: workspacesStore.workspaces }), !isPreview);
	const sessState = useStoreSnapshot(sessionsStore, () => ({ currentSessionId: sessionsStore.currentSessionId }), !isPreview);
	const toggleSidebar = useCallback(() => setSidebarOpen((value) => !value), []);

	const openTreePreview = useCallback<PreviewFileHandler>((minimumWidth) => {
		if (!isSidebar && (compactTree || window.matchMedia("(max-width: 767px)").matches)) {
			setSidebarOpen(false);
			return;
		}
		return onPreviewFile?.(minimumWidth);
	}, [compactTree, isSidebar, onPreviewFile]);

	useLayoutEffect(() => {
		if (isSidebar || isPreview) return;
		const element = rootRef.current;
		if (!element) return;
		let frame = 0;
		const applyWidth = (width: number) => setCompactTree(width < CONTENT_REVEAL_WIDTH);
		const observer = new ResizeObserver(([entry]) => {
			if (!entry) return;
			const width = entry.borderBoxSize?.[0]?.inlineSize ?? entry.contentRect.width;
			if (frame) window.cancelAnimationFrame(frame);
			frame = window.requestAnimationFrame(() => { frame = 0; applyWidth(width); });
		});
		observer.observe(element);
		applyWidth(element.getBoundingClientRect().width);
		return () => { if (frame) window.cancelAnimationFrame(frame); observer.disconnect(); };
	}, [isSidebar, isPreview]);
	useLayoutEffect(() => {
		if (!isSidebar && !isPreview && (compactTree || window.matchMedia("(max-width: 767px)").matches)) setSidebarOpen(false);
	}, [compactTree, isPreview, isSidebar, state.activePreviewPath]);
	useEffect(() => {
		if (isSidebar || isPreview) return;
		const narrowScreen = window.matchMedia("(max-width: 767px)");
		const closeSidebar = (event: MediaQueryListEvent) => { if (event.matches) setSidebarOpen(false); };
		narrowScreen.addEventListener("change", closeSidebar);
		return () => narrowScreen.removeEventListener("change", closeSidebar);
	}, [isSidebar, isPreview]);
	useLayoutEffect(() => {
		const element = treeContainerRef.current;
		if (!element) return;
		let frame = 0;
		let deferTimer = 0;
		let latestHeight = 0;
		let committedHeight = 0;
		const commitHeight = () => {
			frame = 0;
			deferTimer = 0;
			const nextHeight = Math.max(1, Math.floor(latestHeight));
			if (nextHeight === committedHeight) return;
			committedHeight = nextHeight;
			setTreeHeight(nextHeight);
		};
		const observer = new ResizeObserver(([entry]) => {
			if (!entry) return;
			const nextHeight = entry.contentRect.height;
			if (nextHeight <= 0) return;
			latestHeight = nextHeight;
			if (Math.max(1, Math.floor(latestHeight)) === committedHeight) return;
			const dragging = document.body.classList.contains("workspace-resizing") || document.body.classList.contains("inno-ui-resizing-columns");
			if (dragging) {
				if (frame) { window.cancelAnimationFrame(frame); frame = 0; }
				if (deferTimer) window.clearTimeout(deferTimer);
				deferTimer = window.setTimeout(commitHeight, 150);
				return;
			}
			if (deferTimer) { window.clearTimeout(deferTimer); deferTimer = 0; }
			if (!frame) frame = window.requestAnimationFrame(commitHeight);
		});
		observer.observe(element);
		return () => { if (frame) window.cancelAnimationFrame(frame); if (deferTimer) window.clearTimeout(deferTimer); observer.disconnect(); };
	}, [showFlatList, state.isLoadingTree]);

	useEffect(() => {
		const onHighlight = (event: Event) => {
			const paths = (event as CustomEvent<string[] | null>).detail;
			const root = treeContainerRef.current ?? rootRef.current;
			if (!root) return;
			const rows = Array.from(root.querySelectorAll<HTMLElement>("[data-ws-path]"));
			let first: HTMLElement | null = null;
			const active = Array.isArray(paths) ? paths : [];
			for (const row of rows) {
				const on = active.includes(row.dataset.wsPath ?? "");
				row.classList.toggle("inno-smart-ws-hl", on);
				if (on && !first) first = row;
			}
			first?.scrollIntoView({ block: "nearest", behavior: "smooth" });
		};
		window.addEventListener("inno-smart-highlight", onHighlight);
		return () => window.removeEventListener("inno-smart-highlight", onHighlight);
	}, []);
	useEffect(() => {
		if (isPreview) return;
		if (!workspaceStore.tree && !workspaceStore.isLoadingTree) void workspaceStore.loadTree();
		if (wsState.list.length === 0) void workspacesStore.load();
	}, [isPreview]);

	const [boundWorkspaceId, setBoundWorkspaceId] = useState<string | null>(null);
	useEffect(() => {
		if (isPreview || !sessState.currentSessionId) { setBoundWorkspaceId(null); return; }
		let cancelled = false;
		void getSessionWorkspace(sessState.currentSessionId)
			.then((info) => { if (!cancelled) setBoundWorkspaceId(info.workspaceId); })
			.catch(() => { if (!cancelled) setBoundWorkspaceId(null); });
		return () => { cancelled = true; };
	}, [isPreview, sessState.currentSessionId]);
	useEffect(() => {
		if (boundWorkspaceId && state.activeWorkspaceId == null) void workspaceStore.setActiveWorkspace(boundWorkspaceId);
	}, [boundWorkspaceId, state.activeWorkspaceId]);
	const activeWorkspaceName = useMemo(() => {
		const id = state.activeWorkspaceId ?? boundWorkspaceId;
		if (!id) return wsState.list.find((workspace) => workspace.isTemp)?.name ?? "";
		return wsState.list.find((workspace) => workspace.id === id)?.name ?? id;
	}, [state.activeWorkspaceId, boundWorkspaceId, wsState.list]);

	useEffect(() => {
		const root = rootRef.current;
		if (!root) return;
		const handler = (event: Event) => {
			const detail = (event as CustomEvent).detail as { x: number; y: number; node: ArboristNode };
			setCtxMenu({ x: detail.x, y: detail.y, nodePath: detail.node.id, workspaceId: state.activeWorkspaceId, isDir: !detail.node.isLeaf });
		};
		root.addEventListener("workspace-ctx", handler);
		return () => root.removeEventListener("workspace-ctx", handler);
	}, [state.activeWorkspaceId]);
	useEffect(() => {
		setCtxMenu(null);
		setDeleteConfirm(null);
		setSelectedFileIds([]);
		setMultiSelectMode(false);
	}, [state.activeWorkspaceId]);

	const arboristData = useMemo(() => state.tree?.children ? toPortableArboristNodes(state.tree.children) : [], [state.tree]);
	const allFiles = useMemo(() => collectFilesByExtension(arboristData), [arboristData]);
	const filteredFiles = useMemo(() => {
		const query = isSidebar ? deferredSearchQuery.trim().toLocaleLowerCase() : "";
		return allFiles.filter((file) => (typeFilter === "all" || FILTER_EXTS[typeFilter].some((extension) => file.name.toLowerCase().endsWith(extension)))
			&& (!query || `${file.name} ${file.path}`.toLocaleLowerCase().includes(query)));
	}, [typeFilter, allFiles, isSidebar, deferredSearchQuery]);

	const openArtifactFile = useCallback((path: string, workspaceId = workspaceStore.activeWorkspaceId) => {
		treeRef.current?.deselectAll();
		if (!isSidebar) revealAndSelectTreeFile(treeRef.current, path);
		workspaceStore.clearStreamingPreview();
		if (onPreviewFile) void openTreePreview(DEFAULT_PREVIEW_PANEL_WIDTH);
		else {
			if (appStore.workspaceWidth < CONTENT_REVEAL_WIDTH) appStore.setWorkspaceWidth(DEFAULT_PREVIEW_PANEL_WIDTH);
			if (appStore.workspaceMode === "quarter") appStore.setWorkspaceMode("half");
		}
		void workspaceStore.selectFile(path, undefined, workspaceId);
	}, [isSidebar, onPreviewFile, openTreePreview]);
	const openFileMenuWithKeyboard = (event: KeyboardEvent<HTMLElement>, path?: string) => {
		if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
		const node = treeRef.current?.focusedNode;
		const filePath = path ?? (node?.isLeaf ? node.data.path : undefined);
		if (!filePath) return;
		event.preventDefault();
		event.stopPropagation();
		const trigger = event.target instanceof HTMLElement ? event.target : event.currentTarget;
		const bounds = trigger.getBoundingClientRect();
		setCtxMenu({ x: bounds.left, y: bounds.bottom, nodePath: filePath, workspaceId: state.activeWorkspaceId, isDir: false, trigger });
	};
	useEffect(() => {
		if (isSidebar || multiSelectMode || !state.currentFilePath || state.fileWorkspaceId !== state.activeWorkspaceId) return;
		revealAndSelectTreeFile(treeRef.current, state.currentFilePath);
	}, [isSidebar, multiSelectMode, state.currentFilePath, state.fileWorkspaceId, state.activeWorkspaceId, arboristData]);

	const selectedFileIdSet = useMemo(() => new Set(selectedFileIds), [selectedFileIds]);
	const selectedFiles = useMemo(() => selectedFileIdSet.size === 0 ? [] : collectSelectedWorkspaceFiles(arboristData, selectedFileIdSet), [arboristData, selectedFileIdSet]);
	const onCreate: CreateHandler<ArboristNode> = useCallback(async ({ parentId, type }) => {
		const parentPath = normalizeArboristParentId(parentId);
		const isFile = type === "leaf";
		const defaultName = isFile ? "untitled.txt" : "new-folder";
		const itemPath = parentPath ? `${parentPath}/${defaultName}` : defaultName;
		try {
			await workspaceStore.createItem(parentPath, defaultName, isFile ? "file" : "directory");
			return { id: itemPath };
		} catch { return null; }
	}, []);
	const onRename: RenameHandler<ArboristNode> = useCallback(async ({ id, name }) => { await workspaceStore.renameItem(id, name); }, []);
	const onDelete: DeleteHandler<ArboristNode> = useCallback(async ({ ids }) => { setDeleteConfirm({ ids }); }, []);
	const onMove: MoveHandler<ArboristNode> = useCallback(async ({ dragIds, parentId }) => {
		const targetDir = normalizeArboristParentId(parentId);
		for (const sourceId of dragIds) await workspaceStore.moveItem(sourceId, targetDir);
	}, []);
	const handleConfirmDelete = useCallback(async () => {
		if (!deleteConfirm) return;
		for (const id of deleteConfirm.ids) await workspaceStore.deleteItem(id);
		treeRef.current?.deselectAll();
		setSelectedFileIds([]);
		setMultiSelectMode(false);
		setDeleteConfirm(null);
	}, [deleteConfirm]);
	const toggleMultiSelectMode = useCallback(() => {
		const currentPath = workspaceStore.currentFile?.path;
		treeRef.current?.deselectAll();
		if (multiSelectMode) {
			setSelectedFileIds([]);
			if (!isSidebar && currentPath) treeRef.current?.get(currentPath)?.select();
		} else setSelectedFileIds([]);
		setMultiSelectMode((enabled) => !enabled);
	}, [isSidebar, multiSelectMode]);
	const exitMultiSelect = useCallback(() => { setSelectedFileIds([]); setMultiSelectMode(false); }, []);
	const toggleSelectedFile = useCallback((path: string) => {
		setSelectedFileIds((current) => current.includes(path) ? current.filter((id) => id !== path) : [...current, path]);
	}, []);
	const addSelectedFile = useCallback((path: string) => {
		setSelectedFileIds((current) => current.includes(path) ? current : [...current, path]);
	}, []);
	const selectableFiles = showFlatList ? filteredFiles : allFiles;
	const selectablePaths = useMemo(() => selectableFiles.map((file) => file.path), [selectableFiles]);
	const selectedSelectableCount = useMemo(() => selectablePaths.reduce((count, path) => count + (selectedFileIdSet.has(path) ? 1 : 0), 0), [selectablePaths, selectedFileIdSet]);
	const allSelectableSelected = selectablePaths.length > 0 && selectedSelectableCount === selectablePaths.length;
	const toggleSelectAllFiles = useCallback(() => {
		if (!selectablePaths.length) return;
		const selectableSet = new Set(selectablePaths);
		setSelectedFileIds((current) => {
			const everySelected = selectablePaths.every((path) => current.includes(path));
			if (everySelected) return current.filter((id) => !selectableSet.has(id));
			const merged = new Set(current);
			for (const path of selectablePaths) merged.add(path);
			return Array.from(merged);
		});
	}, [selectablePaths]);
	const treeNodeContext = useMemo(() => ({ isSidebar, onPreviewFile: onPreviewFile ? openTreePreview : undefined }), [isSidebar, onPreviewFile, openTreePreview]);
	const multiSelectState = useMemo<WorkspaceMultiSelectState>(() => ({
		enabled: multiSelectMode,
		selectedIds: selectedFileIdSet,
		selectedFiles,
		toggleFile: toggleSelectedFile,
		addFile: addSelectedFile,
		exit: exitMultiSelect,
	}), [multiSelectMode, selectedFileIdSet, selectedFiles, toggleSelectedFile, addSelectedFile, exitMultiSelect]);

	useEffect(() => () => { if (uploadErrorTimerRef.current !== null) window.clearTimeout(uploadErrorTimerRef.current); }, []);
	const showUploadError = useCallback((message: string) => {
		if (uploadErrorTimerRef.current !== null) window.clearTimeout(uploadErrorTimerRef.current);
		setUploadError(message);
		uploadErrorTimerRef.current = window.setTimeout(() => { uploadErrorTimerRef.current = null; setUploadError(""); }, 2200);
	}, []);
	const clearUploadError = useCallback(() => {
		if (uploadErrorTimerRef.current !== null) { window.clearTimeout(uploadErrorTimerRef.current); uploadErrorTimerRef.current = null; }
		setUploadError("");
	}, []);
	const filterUploadFiles = useCallback((files: File[]): File[] => {
		const oversized = getOversizedFiles(files);
		if (oversized.length) showUploadError(t("files.uploadTooLarge", "有 {{count}} 个文件超过 {{limit}} 上限，未上传。", { count: oversized.length, limit: DEFAULT_UPLOAD_MAX_LABEL }));
		else clearUploadError();
		return files.filter((file) => !oversized.includes(file));
	}, [clearUploadError, showUploadError, t]);
	const selectedParentPath = useCallback(() => {
		const selected = treeRef.current?.selectedNodes?.[0];
		if (!selected) return "";
		return normalizeArboristParentId(selected.isLeaf ? selected.parent?.id : selected.id);
	}, []);
	const handleSkillUploadChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
		const files = event.target.files;
		if (files?.length) {
			for (const file of filterUploadFiles(Array.from(files))) void workspaceStore.uploadSkillPackage(file);
			event.target.value = "";
		}
	}, [filterUploadFiles]);
	const isExternalFileDrag = useCallback((event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes("Files")
		|| Array.from(event.dataTransfer?.items ?? []).some((item) => item.kind === "file"), []);
	const handleDragOver = useCallback((event: DragEvent) => {
		if (!isExternalFileDrag(event)) return;
		event.preventDefault();
		event.dataTransfer.dropEffect = "copy";
		const oversized = getOversizedFiles(filesFromDataTransfer(event.dataTransfer));
		if (oversized.length) {
			if (uploadErrorTimerRef.current !== null) { window.clearTimeout(uploadErrorTimerRef.current); uploadErrorTimerRef.current = null; }
			setUploadError(t("files.uploadTooLarge", "有 {{count}} 个文件超过 {{limit}} 上限，未上传。", { count: oversized.length, limit: DEFAULT_UPLOAD_MAX_LABEL }));
		} else if (uploadError) clearUploadError();
		setIsDragOver(true);
	}, [clearUploadError, isExternalFileDrag, t, uploadError]);
	const handleDragLeave = useCallback((event: DragEvent) => {
		if (!isExternalFileDrag(event)) return;
		event.preventDefault();
		setIsDragOver(false);
		clearUploadError();
	}, [clearUploadError, isExternalFileDrag]);
	const handleDrop = useCallback((event: DragEvent) => {
		if (!isExternalFileDrag(event)) return;
		event.preventDefault();
		event.stopPropagation();
		setIsDragOver(false);
		const droppedFiles = filesFromDataTransfer(event.dataTransfer);
		if (droppedFiles.length) {
			const files = filterUploadFiles(droppedFiles);
			if (files.length) void workspaceStore.uploadFiles(selectedParentPath(), files);
		} else clearUploadError();
	}, [clearUploadError, selectedParentPath, isExternalFileDrag, filterUploadFiles]);

	const busy = state.isMutating || state.isLoadingTree;
	const treeToolbarActions = <>
		<IconButton variant="ghost" size="xs" disabled={busy} title={multiSelectMode ? t("files.exitMultiSelect", "Exit multi-select") : t("files.multiSelect", "Select multiple files")} aria-label={multiSelectMode ? t("files.exitMultiSelect", "Exit multi-select") : t("files.multiSelect", "Select multiple files")} aria-pressed={multiSelectMode} onClick={toggleMultiSelectMode}><ListChecks size={14} /></IconButton>
		<IconButton size="xs" disabled={busy} aria-label={t("files.uploadSkill", "Upload skill package (.zip/.md) to .skills")} title={t("files.uploadSkill", "Upload skill package (.zip/.md) to .skills")} onClick={() => skillUploadRef.current?.click()}><Sparkles size={14} /></IconButton>
		<IconButton size="xs" disabled={busy} aria-label={t("preview.refresh", "Refresh")} title={t("preview.refresh", "Refresh")} onClick={() => void workspaceStore.loadTree()}><RefreshCw size={14} className={state.isLoadingTree ? "animate-spin" : undefined} /></IconButton>
	</>;

	return (
		<div ref={rootRef} className={isSidebar ? "inno-workspace-browser inno-workspace-browser--sidebar" : isPreview ? "inno-workspace-browser inno-workspace-browser--single-pane relative grid h-full min-h-0 grid-cols-[minmax(0,1fr)] bg-transparent" : `inno-workspace-browser relative grid h-full min-h-0 gap-3 bg-transparent p-3 transition-[grid-template-columns] duration-200 motion-reduce:transition-none max-md:grid-cols-[minmax(0,1fr)] ${compactTree ? "grid-cols-[minmax(0,1fr)]" : sidebarOpen ? "grid-cols-[260px_minmax(150px,1fr)]" : "grid-cols-[0px_minmax(0,1fr)]"}`}>
			{!isPreview ? <aside
				className={isSidebar ? "inno-workspace-tree-pane relative flex min-h-0 flex-col overflow-hidden" : `inno-workspace-card inno-workspace-pane inno-workspace-tree-pane relative flex min-h-0 flex-col overflow-hidden rounded-xl transition-opacity duration-200 ${compactTree ? "absolute inset-3 z-20 bg-[var(--inno-surface)]" : "max-md:absolute max-md:inset-3 max-md:z-20 max-md:bg-[var(--inno-surface)]"} ${isDragOver ? "border-[var(--inno-accent)] bg-[var(--inno-accent-soft)]" : ""} ${sidebarOpen ? "opacity-100" : "pointer-events-none opacity-0 max-md:hidden"}`}
				inert={isSidebar ? undefined : !sidebarOpen}
				onKeyDown={(event) => {
					if (event.key === "Escape" && multiSelectMode && !event.defaultPrevented && !ctxMenu && !deleteConfirm && !(event.target instanceof HTMLInputElement)) {
						event.preventDefault();
						event.stopPropagation();
						toggleMultiSelectMode();
					}
				}}
				onDragOver={handleDragOver}
				onDragLeave={handleDragLeave}
				onDropCapture={handleDrop}
			>
				{isSidebar ? <div className="inno-sidebar-header px-3 pb-1 pt-2.5"><div className="flex min-h-7 items-center justify-between gap-2"><h1 className="min-w-0 truncate text-base font-semibold tracking-tight text-[var(--inno-text)]">{t("nav.files")}</h1><div className="flex shrink-0 items-center gap-1">{treeToolbarActions}</div></div></div> : null}
				<div className="inno-workspace-subheader inno-workspace-tree-toolbar flex h-10 items-center gap-1 border-b border-[var(--inno-border)] bg-[var(--inno-surface)] px-2.5">
					{!isSidebar ? <IconButton size="xs" className={compactTree ? undefined : "hidden max-md:inline-flex"} title={t("common.collapseSidebar", "收起侧栏")} aria-label={t("common.collapseSidebar", "收起侧栏")} onClick={() => setSidebarOpen(false)}><PanelLeftClose size={16} /></IconButton> : null}
					<div className="min-w-0 flex-1"><Tooltip label={activeWorkspaceName || t("workspace.title")} tier="passive" onlyWhenTruncated><span className={`flex min-w-0 items-center gap-1.5 text-xs font-medium ${isSidebar ? "text-[var(--inno-text-muted)]" : "max-w-[220px] px-1 text-[var(--inno-text)]"}`}><FolderOpen size={14} className="shrink-0 text-[var(--inno-text-subtle)]" aria-hidden="true" /><span className="inno-file-name-stem min-w-0 truncate">{activeWorkspaceName || t("workspace.title")}</span></span></Tooltip></div>
					{!isSidebar ? treeToolbarActions : null}
					<input ref={skillUploadRef} type="file" multiple accept=".zip,application/zip,.md,text/markdown" className="hidden" onChange={handleSkillUploadChange} />
				</div>
				{isSidebar ? <div className="inno-sidebar-file-search relative">
					<Search size={14} className="inno-ui-input-leading-adornment" aria-hidden="true" />
					<Input size="sm" hasLeadingAdornment hasTrailingAdornment={Boolean(searchQuery)} className="rounded-full bg-[var(--inno-surface)] text-xs" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} aria-label={t("files.searchFiles")} placeholder={t("files.searchFiles")} />
					{searchQuery ? <IconButton size="compact" shape="pill" className="absolute right-1.5 top-1/2 -translate-y-1/2" title={t("common.clear", "清空")} aria-label={t("common.clear", "清空")} onClick={() => setSearchQuery("")}><X size={12} /></IconButton> : null}
				</div> : null}
				<div className="inno-workspace-filter-bar flex shrink-0 flex-wrap gap-1 border-b border-[var(--inno-border)] px-2.5 py-2">
					{FILTER_ORDER.map((filter) => {
						const active = typeFilter === filter;
						return <Button key={filter} variant={active ? "secondary" : "ghost"} size="compact" shape="pill" className={`inno-filter-button h-6 shrink-0 !px-2.5 text-xs ${active ? "!font-semibold text-[var(--inno-text)]" : "!font-normal text-[var(--inno-text-subtle)] hover:text-[var(--inno-text)]"}`} aria-pressed={active} onClick={() => setTypeFilter(filter)}>{t(`workspace.filters.${filter}`)}</Button>;
					})}
				</div>
				{uploadError ? <div className="border-b border-[var(--inno-border)] bg-[var(--inno-danger-bg)] px-3 py-2 text-xs text-[var(--inno-danger)]" role="alert">{uploadError}</div> : null}
				{showFlatList ? <div className={`workspace-scroll min-h-0 flex-1 overflow-y-auto px-1.5 py-1.5${isSidebar ? " inno-scroll-bottom-fade" : ""}`}>
					{!filteredFiles.length ? <div className="inno-sidebar-files-empty p-3 text-xs text-[var(--inno-text-muted)]">{t(searchQuery.trim() ? "files.noResults" : "preview.empty")}</div> : filteredFiles.map((node) => {
						const tone = artifactToneForName(node.name);
						const checked = multiSelectMode && selectedFileIdSet.has(node.path);
						const selected = multiSelectMode ? checked : !isSidebar && state.fileWorkspaceId === state.activeWorkspaceId && state.currentFilePath === node.path;
						return <Button
							variant="ghost"
							size="sm"
							key={node.path}
							type="button"
							data-ws-path={node.path}
							aria-pressed={selected}
							onClick={() => { if (multiSelectMode) toggleSelectedFile(node.path); else openArtifactFile(node.path); }}
							onKeyDown={(event) => openFileMenuWithKeyboard(event, node.path)}
							onContextMenu={(event) => {
								event.preventDefault();
								if (multiSelectMode && !checked) addSelectedFile(node.path);
								setCtxMenu({ x: event.clientX, y: event.clientY, nodePath: node.path, workspaceId: state.activeWorkspaceId, isDir: false });
							}}
							{...getLongPressHandlers((x, y) => {
								if (multiSelectMode && !checked) addSelectedFile(node.path);
								setCtxMenu({ x, y, nodePath: node.path, workspaceId: state.activeWorkspaceId, isDir: false });
							})}
							className={isSidebar ? "inno-sidebar-file-result" : `flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors ${selected ? "bg-[var(--inno-accent-soft)]" : "hover:bg-[var(--inno-surface-muted)]"}`}
						>
							{multiSelectMode ? <span className="inno-ui-checkbox pointer-events-none" aria-checked={checked} aria-hidden="true" /> : null}
							<span className="inno-workspace-file-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={isSidebar ? undefined : { background: tone.bg, color: tone.fg }}>{artifactIcon(node.name)}</span>
							<span className="min-w-0 flex-1"><FileName name={node.name} className={`block truncate font-medium text-[var(--inno-text)] ${isSidebar ? "text-sm" : "text-[length:var(--inno-font-size-caption)]"}`} /><span className={`mt-0.5 block text-[var(--inno-text-subtle)] ${isSidebar ? "text-xs" : "text-[length:var(--inno-font-size-micro)]"}`}>{formatSize(node.size)}</span></span>
						</Button>;
					})}
				</div> : <div
					ref={treeContainerRef}
					onKeyDownCapture={openFileMenuWithKeyboard}
					className={`workspace-scroll relative min-h-0 flex-1 overflow-hidden${isSidebar ? " inno-scroll-bottom-fade" : ""}`}
					onContextMenu={(event) => {
						event.preventDefault();
						setCtxMenu({ x: event.clientX, y: event.clientY, nodePath: "", workspaceId: state.activeWorkspaceId, isDir: true, isRoot: true });
					}}
					{...getLongPressHandlers((x, y) => setCtxMenu({ x, y, nodePath: "", workspaceId: state.activeWorkspaceId, isDir: true, isRoot: true }))}
				>
					{state.isLoadingTree && !arboristData.length ? <div className="p-3 text-xs text-[var(--inno-text-muted)]">{t("preview.loading", "Loading...")}</div> : <>
						<WorkspaceTreeNodeContext.Provider value={treeNodeContext}><WorkspaceMultiSelectContext.Provider value={multiSelectState}>
							<Tree<ArboristNode>
								ref={treeRef}
								dndManager={dndManager}
								data={arboristData}
								width="100%"
								height={treeHeight}
								indent={16}
								rowHeight={isSidebar ? 36 : 28}
								paddingBottom={isSidebar ? 24 : undefined}
								openByDefault={false}
								disableSelect={(node) => !node.isLeaf}
								disableDrag={busy}
								disableDrop={busy}
								onCreate={onCreate}
								onRename={onRename}
								onDelete={onDelete}
								onMove={onMove}
							>{WorkspaceTreeNode}</Tree>
						</WorkspaceMultiSelectContext.Provider></WorkspaceTreeNodeContext.Provider>
						{!arboristData.length ? <div className="pointer-events-none absolute left-0 top-0 p-3 text-xs text-[var(--inno-text-muted)]">{t("preview.empty", "Empty workspace")}</div> : null}
					</>}
				</div>}
				{isSidebar || multiSelectMode ? <div className="inno-sidebar-files-footer text-xs">
					{multiSelectMode ? <>
						<button type="button" disabled={!selectablePaths.length || busy} aria-label={allSelectableSelected ? t("files.deselectAll", "Deselect all") : t("files.selectAll", "Select all")} onClick={toggleSelectAllFiles} className="inno-sidebar-files-select-all flex min-w-0 flex-1 items-center gap-1.5 rounded-md py-1 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50">
							<span className="inno-ui-checkbox pointer-events-none" aria-checked={allSelectableSelected ? "true" : selectedSelectableCount > 0 ? "mixed" : "false"} aria-hidden="true" />
							<span className={`truncate ${selectedFileIds.length ? "font-medium text-[var(--inno-text)]" : "text-[var(--inno-text-muted)]"}`}>{selectedFileIds.length ? t("files.selectedShort", "{{count}} selected", { count: selectedFileIds.length }) : t("files.selectAll", "Select all")}</span>
						</button>
						<div className="flex shrink-0 items-center gap-1">
							{selectedFileIds.length ? <Button variant="danger" size="compact" shape="pill" className="h-6 shrink-0 !px-2.5 text-xs" disabled={busy} title={t("files.deleteSelected", "Delete selected files")} onClick={() => setDeleteConfirm({ ids: selectedFileIds })}><Trash2 size={12} /><span>{t("common.delete", "Delete")}</span></Button> : null}
							<Button variant="ghost" size="compact" shape="pill" className="h-6 shrink-0 !px-2 text-xs" onClick={toggleMultiSelectMode}>{t("common.cancel", "Cancel")}</Button>
						</div>
					</> : <><Folder size={14} aria-hidden="true" /><span>{t("files.fileCount", { count: showFlatList ? filteredFiles.length : allFiles.length })}</span></>}
				</div> : null}
				{isDragOver ? <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-xl bg-[var(--inno-accent-soft)]"><div className={`rounded-lg bg-[var(--inno-surface)] px-4 py-2 text-xs font-medium shadow-sm ${uploadError ? "text-[var(--inno-danger)]" : "text-[var(--inno-accent)]"}`}>{uploadError || t("files.dropToUpload", "Drop files to upload")}</div></div> : null}
			</aside> : null}

			{!isSidebar ? <section className="inno-workspace-card inno-workspace-pane inno-workspace-preview-pane flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl"><div className="relative flex min-h-0 flex-1 flex-col"><FileContentPane onToggleSidebar={isPreview ? undefined : toggleSidebar} sidebarOpen={sidebarOpen} emptyWhenUnselected={isPreview} /></div></section> : null}
			{ctxMenu && ctxMenu.workspaceId === state.activeWorkspaceId ? <WorkspaceContextMenu state={ctxMenu} treeRef={treeRef} onOpenFile={openArtifactFile} onClose={() => { setCtxMenu(null); if (ctxMenu.trigger) focusWithoutTooltip(ctxMenu.trigger); }} /> : null}
			{deleteConfirm ? <DeleteConfirm paths={deleteConfirm.ids} onConfirm={() => void handleConfirmDelete()} onCancel={() => setDeleteConfirm(null)} /> : null}
		</div>
	);
}
