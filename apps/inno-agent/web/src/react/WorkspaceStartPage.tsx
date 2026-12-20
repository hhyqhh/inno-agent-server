import { useEffect, useId, useMemo, useRef, useState, type DragEvent } from "react";
import { useTranslation } from "react-i18next";
import {
	Check,
	ChevronDown,
	ChevronUp,
	Code2,
	FilePlus2,
	FolderClosed,
	PanelLeftClose,
	PanelLeftOpen,
	RefreshCw,
	Search,
	SlidersHorizontal,
	Sparkles,
	Upload,
	X,
} from "lucide-react";
import { workspaceStore, previewTabKey } from "../stores/workspace-store.js";
import { workspacesStore } from "../stores/workspaces-store.js";
import type { WorkspaceTreeNode } from "../types/workspace.js";
import { FileTypeIcon } from "./FileTypeIcon.js";
import { extensionOf, kindFromName } from "./chat/smart-input/kinds.js";
import { useStoreSnapshot } from "./hooks.js";
import {
	Button,
	Dialog,
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
	IconButton,
	Input,
	MenuOption,
	Tooltip,
	pushNotice,
} from "./ui/index.js";

const COLLAPSED_COUNT = 6;
const FILE_FILTERS = ["all", "doc", "ppt", "xls", "image", "code"] as const;
type FileFilter = typeof FILE_FILTERS[number];
type FileEvent = "opened" | "modified" | "aiUpdated";

interface StartFile { name: string; path: string; workspaceId: string | null }
interface RecentFile extends StartFile { occurredAt: number; event: FileEvent; size?: number }

const CODE_EXTENSIONS = new Set([
	".py", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".yaml", ".yml",
	".toml", ".sh", ".bash", ".zsh", ".go", ".rs", ".java", ".c", ".cpp", ".h",
	".hpp", ".cs", ".rb", ".php", ".swift", ".kt", ".sql", ".html", ".css", ".scss", ".xml",
]);

function isCodeFile(name: string): boolean { return CODE_EXTENSIONS.has(extensionOf(name)); }
function collectFiles(nodes: WorkspaceTreeNode[]): WorkspaceTreeNode[] {
	return nodes.flatMap((node) => node.type === "file" ? [node] : collectFiles(node.children ?? []));
}
function formatFileSize(bytes?: number): string {
	if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) return "";
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Compact workspace launchpad, recent-file browser, and upload/drop target. */
export function WorkspaceStartPage({ onToggleTree, treeOpen }: { onToggleTree?: () => void; treeOpen?: boolean } = {}) {
	const { t, i18n } = useTranslation();
	const listId = useId();
	const uploadInputRef = useRef<HTMLInputElement | null>(null);
	const [query, setQuery] = useState("");
	const [scope, setScope] = useState<"current" | "all">("current");
	const [kind, setKind] = useState<FileFilter>("all");
	const [folderFilter, setFolderFilter] = useState<string | null>(null);
	const [expanded, setExpanded] = useState(false);
	const [dragOver, setDragOver] = useState(false);
	const [createDirOpen, setCreateDirOpen] = useState(false);
	const [newDirName, setNewDirName] = useState("");
	const [creatingDir, setCreatingDir] = useState(false);
	const [createDirError, setCreateDirError] = useState("");

	const state = useStoreSnapshot(workspaceStore, () => ({
		tree: workspaceStore.tree,
		tabs: workspaceStore.previewTabs,
		recent: workspaceStore.recentFiles,
		workspaceId: workspaceStore.activeWorkspaceId,
		loading: workspaceStore.isLoadingTree,
		error: workspaceStore.error,
		activity: workspaceStore.activity,
		activityError: workspaceStore.activityError,
	}));
	const workspaces = useStoreSnapshot(workspacesStore, () => workspacesStore.workspaces);

	useEffect(() => {
		if (!workspaceStore.tree && !workspaceStore.isLoadingTree) void workspaceStore.loadTree();
	}, [state.workspaceId]);
	useEffect(() => { void workspaceStore.loadActivity(); }, [state.workspaceId, state.tree]);
	useEffect(() => { setFolderFilter(null); }, [state.workspaceId]);
	useEffect(() => { setExpanded(false); }, [state.workspaceId, query, scope, kind, folderFilter]);

	const workspaceName = (id: string | null) => id === null
		? t("workspace.tempWorkspaceLabel")
		: workspaces.find((item) => item.id === id)?.name
			|| (id === state.workspaceId ? state.tree?.name : null)
			|| t("workspaceStart.currentWorkspace");
	const topFolders = useMemo(() => (state.tree?.children ?? []).filter(
		(node) => node.type === "directory" && !node.name.startsWith(".") && !node.name.startsWith("__"),
	), [state.tree]);
	const treeFiles = useMemo(() => collectFiles(state.tree?.children ?? []), [state.tree]);
	const treeByPath = useMemo(() => new Map(treeFiles.map((file) => [file.path, file])), [treeFiles]);
	const aiByPath = useMemo(() => new Map(
		state.activity.files.filter((file) => treeByPath.has(file.path)).map((file) => [file.path, file.lastSeenAt]),
	), [state.activity.files, treeByPath]);

	const matches = (file: StartFile) => {
		const fileKind = kindFromName(file.name);
		const normalizedQuery = query.trim().toLocaleLowerCase();
		return !file.path.split("/").includes(".office-backups")
			&& !/\.backup-\d{13}-[a-f0-9-]{36}\.(xlsx|pptx)$/i.test(file.name)
			&& (scope === "all" || file.workspaceId === state.workspaceId)
			&& (!folderFilter || file.path.startsWith(`${folderFilter}/`))
			&& (kind === "all" || (kind === "code" ? isCodeFile(file.name) : fileKind === kind || (kind === "doc" && fileKind === "pdf")))
			&& `${file.name} ${file.path} ${workspaceName(file.workspaceId)}`.toLocaleLowerCase().includes(normalizedQuery);
	};

	const allDrafts = state.tabs.filter((tab) => tab.file && tab.isEditing && tab.editBuffer !== (tab.file.content ?? ""))
		.map((tab) => ({ ...tab, workspaceId: tab.workspaceId ?? null }));
	const drafts = allDrafts.filter(matches);
	const draftKeys = new Set(allDrafts.map(previewTabKey));
	const files = new Map<string, RecentFile>();
	const add = (file: StartFile, value: string | number, event: FileEvent, size?: number) => {
		const occurredAt = typeof value === "number" ? value : Date.parse(value);
		if (!Number.isFinite(new Date(occurredAt).getTime())) return;
		const key = previewTabKey(file);
		const previous = files.get(key);
		if (!previous || occurredAt > previous.occurredAt) files.set(key, { ...file, occurredAt, event, size: size ?? previous?.size });
	};
	for (const file of state.recent) {
		if (!file.workspaceId?.startsWith("channel-")
			&& (file.workspaceId === state.workspaceId || file.workspaceId === null || workspaces.some((workspace) => workspace.id === file.workspaceId))) {
			const node = file.workspaceId === state.workspaceId ? treeByPath.get(file.path) : undefined;
			add(file, file.openedAt, "opened", node?.size);
		}
	}
	for (const file of treeFiles) {
		const owned = { name: file.name, path: file.path, workspaceId: state.workspaceId };
		if (file.updatedAt) add(owned, file.updatedAt, "modified", file.size);
		const aiAt = aiByPath.get(file.path);
		if (aiAt) add(owned, aiAt, "aiUpdated", file.size);
	}
	const recent = [...files.values()].filter((file) => !draftKeys.has(previewTabKey(file)) && matches(file))
		.sort((a, b) => b.occurredAt - a.occurredAt || previewTabKey(a).localeCompare(previewTabKey(b)));
	const visible = expanded ? recent : recent.slice(0, COLLAPSED_COUNT);
	const now = new Date();
	const yesterday = new Date(now);
	yesterday.setDate(yesterday.getDate() - 1);
	const group = (value: number) => {
		const day = new Date(value).toDateString();
		return day === now.toDateString() ? "today" : day === yesterday.toDateString() ? "yesterday" : "earlier";
	};
	const formatDate = (value: number) => {
		const parsed = new Date(value);
		const text = new Intl.DateTimeFormat(i18n?.language || "zh-CN", group(value) === "today"
			? { hour: "2-digit", minute: "2-digit" }
			: { year: parsed.getFullYear() === now.getFullYear() ? undefined : "numeric", month: "short", day: "numeric" }).format(parsed);
		return <time dateTime={parsed.toISOString()}>{text}</time>;
	};

	const handleCreateQuickItem = async (mode: "md" | "code" | "dir") => {
		if (mode === "dir") {
			setNewDirName("");
			setCreateDirError("");
			setCreateDirOpen(true);
			return;
		}
		const suffix = Date.now().toString().slice(-4);
		const name = mode === "md" ? `笔记-${suffix}.md` : `script_${suffix}.py`;
		const parentPath = scope === "current" && folderFilter ? folderFilter : "";
		const targetPath = parentPath ? `${parentPath}/${name}` : name;
		try {
			await workspaceStore.createItem(parentPath, name, "file");
			if (!workspaceStore.error) await workspaceStore.selectFile(targetPath, undefined, state.workspaceId, { replaceStartTab: true });
		} catch (err) {
			pushNotice({ id: "start-create-err", scope: "workspace", tone: "danger", title: t("workspaceStart.createFailed", "创建失败"), description: err instanceof Error ? err.message : undefined, duration: 3200 });
		}
	};
	const handleConfirmCreateDir = async () => {
		const trimmed = newDirName.trim();
		if (!trimmed) { setCreateDirError(t("workspaceStart.folderNameRequired", "请输入文件夹名称")); return; }
		if (trimmed.includes("/") || trimmed.includes("\\") || trimmed === "." || trimmed === "..") {
			setCreateDirError(t("workspaceStart.folderNameInvalid", "文件夹名称不能包含斜杠或特殊路径符号"));
			return;
		}
		setCreatingDir(true);
		setCreateDirError("");
		try {
			await workspaceStore.createItem("", trimmed, "directory");
			if (workspaceStore.error) throw new Error(workspaceStore.error);
			setCreateDirOpen(false);
			setNewDirName("");
			setScope("current");
			setKind("all");
			setQuery("");
			setFolderFilter(trimmed);
			pushNotice({ id: "start-mkdir", scope: "workspace", tone: "success", title: t("workspaceStart.folderCreated", "已创建文件夹 {{name}}", { name: trimmed }), duration: 2400 });
		} catch (err) {
			setCreateDirError(err instanceof Error ? err.message : t("workspaceStart.createRetry", "创建失败，请重试"));
		} finally { setCreatingDir(false); }
	};
	const handleUploadFiles = async (fileList: FileList | File[], targetDir?: string) => {
		const list = Array.from(fileList);
		if (list.length === 0) return;
		const destination = targetDir !== undefined ? targetDir : scope === "current" && folderFilter ? folderFilter : "";
		try {
			await workspaceStore.uploadFiles(destination, list);
			if (workspaceStore.error) throw new Error(workspaceStore.error);
			pushNotice({
				id: "start-upload",
				scope: "workspace",
				tone: "success",
				title: destination
					? t("workspaceStart.uploadedToDir", "已上传 {{count}} 个文件到 {{dir}}/", { count: list.length, dir: destination })
					: t("workspaceStart.uploadedCount", "已上传 {{count}} 个文件", { count: list.length }),
				duration: 2400,
			});
		} catch (err) {
			pushNotice({ id: "start-upload-err", scope: "workspace", tone: "danger", title: t("workspaceStart.uploadFailed", "上传失败"), description: err instanceof Error ? err.message : undefined, duration: 3200 });
		}
	};
	const handleDrop = (event: DragEvent<HTMLDivElement>) => {
		event.preventDefault();
		setDragOver(false);
		const targetDir = scope === "current" && folderFilter ? folderFilter : "";
		if (event.dataTransfer.files?.length) { void handleUploadFiles(event.dataTransfer.files, targetDir); return; }
		const internalPath = event.dataTransfer.getData("application/x-inno-start-file");
		if (internalPath && targetDir && !internalPath.startsWith(`${targetDir}/`)) {
			void workspaceStore.moveItem(internalPath, targetDir).then(() => {
				if (!workspaceStore.error) pushNotice({ id: "start-move", scope: "workspace", tone: "success", title: t("workspaceStart.movedToDir", "已移动到 {{dir}}/", { dir: targetDir }), duration: 2200 });
			});
		}
	};

	const renderFileRow = (file: RecentFile) => {
		const rowKey = previewTabKey(file);
		const directory = file.path.includes("/") ? file.path.slice(0, file.path.lastIndexOf("/")) : "";
		const location = [scope === "all" ? workspaceName(file.workspaceId) : "", directory].filter(Boolean).join(" / ");
		const sizeText = formatFileSize(file.size);
		const isCode = isCodeFile(file.name);
		return (
			<div
				key={rowKey}
				draggable={file.workspaceId === state.workspaceId}
				onDragStart={(event) => {
					if (file.workspaceId !== state.workspaceId) return;
					event.dataTransfer.setData("application/x-inno-start-file", file.path);
					event.dataTransfer.effectAllowed = "move";
				}}
				className="group relative -mx-2 flex items-center rounded-lg transition-colors"
			>
				<MenuOption
					onClick={() => void workspaceStore.selectFile(file.path, undefined, file.workspaceId, { replaceStartTab: true })}
					title={`${workspaceName(file.workspaceId)} / ${file.path}`}
					className="min-h-12 flex-1 gap-3 px-2 py-2"
				>
					<span className="flex h-5 w-5 shrink-0 items-center justify-center">
						{isCode ? <Code2 size={16} className="text-[var(--inno-text-muted)]" aria-hidden="true" /> : <FileTypeIcon kind={kindFromName(file.name)} size={16} />}
					</span>
					<span className="min-w-0 flex-1">
						<span className="flex min-w-0 items-baseline gap-2">
							<span className="truncate text-sm font-medium text-[var(--inno-text)]">{file.name}</span>
							{location ? <span className="truncate text-xs text-[var(--inno-text-subtle)]">{location}</span> : null}
						</span>
						{sizeText || file.event === "aiUpdated" ? (
							<span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-[var(--inno-text-subtle)]">
								{sizeText ? <span className="shrink-0 tabular-nums">{sizeText}</span> : null}
								{file.event === "aiUpdated" ? <span className="inline-flex items-center gap-1"><Sparkles size={11} />{t("workspaceStart.aiBadge")}</span> : null}
							</span>
						) : null}
					</span>
					<span className="shrink-0 text-right text-xs tabular-nums text-[var(--inno-text-subtle)]">{formatDate(file.occurredAt)}</span>
				</MenuOption>
			</div>
		);
	};

	const activeFilterCount = (scope === "all" ? 1 : 0) + (kind !== "all" ? 1 : 0) + (folderFilter ? 1 : 0);
	return (
		<div
			className="inno-workspace-start inno-centered-scroll relative h-full overflow-y-auto bg-[var(--inno-background)] text-[var(--inno-text)]"
			onDragOver={(event) => {
				if (event.dataTransfer.types.includes("Files") || event.dataTransfer.types.includes("application/x-inno-start-file")) {
					event.preventDefault();
					setDragOver(true);
				}
			}}
			onDragLeave={(event) => { if (event.currentTarget === event.target) setDragOver(false); }}
			onDrop={handleDrop}
		>
			<input
				ref={uploadInputRef}
				type="file"
				multiple
				className="hidden"
				onChange={(event) => {
					if (event.target.files?.length) void handleUploadFiles(event.target.files);
					event.target.value = "";
				}}
			/>
			{dragOver ? (
				<div className="pointer-events-none absolute inset-3 z-20 flex items-center justify-center rounded-xl border-2 border-dashed border-[var(--inno-accent)] bg-[var(--inno-accent-soft)]/70 backdrop-blur-[1px]">
					<span className="rounded-lg bg-[var(--inno-surface)] px-4 py-2 text-sm font-medium text-[var(--inno-text)] shadow-sm">
						{scope === "current" && folderFilter
							? t("workspaceStart.dropIntoFolder", "松手放入当前文件夹「{{folder}}/」", { folder: folderFilter })
							: t("workspaceStart.dropIntoWorkspace", "松手上传到「{{workspace}}」", { workspace: workspaceName(state.workspaceId) })}
					</span>
				</div>
			) : null}
			{createDirOpen ? (
				<Dialog scoped label={t("workspaceStart.newFolder", "新建文件夹")} onClose={() => { if (!creatingDir) setCreateDirOpen(false); }}>
					<form
						className="flex w-full max-w-[360px] flex-col gap-3 rounded-xl border border-[var(--inno-border)] bg-[var(--inno-background)] p-4 text-[var(--inno-text)] shadow-[var(--inno-shadow-panel)]"
						onSubmit={(event) => { event.preventDefault(); void handleConfirmCreateDir(); }}
					>
						<div className="flex items-center gap-2 text-sm font-medium"><FolderClosed size={16} className="text-[var(--inno-text-muted)]" aria-hidden="true" /><span>{t("workspaceStart.newFolder", "新建文件夹")}</span></div>
						<Input
							data-autofocus
							value={newDirName}
							onChange={(event) => { setNewDirName(event.target.value); if (createDirError) setCreateDirError(""); }}
							placeholder={t("workspaceStart.folderNamePlaceholder", "输入文件夹名称…")}
							aria-label={t("workspaceStart.folderNameLabel", "文件夹名称")}
							disabled={creatingDir}
						/>
						{createDirError ? <p role="alert" className="text-xs text-[var(--inno-danger)]">{createDirError}</p> : null}
						<div className="flex items-center justify-end gap-2 pt-1">
							<Button type="button" size="sm" shape="pill" variant="secondary" disabled={creatingDir} onClick={() => setCreateDirOpen(false)}>{t("common.cancel", "取消")}</Button>
							<Button type="submit" size="sm" shape="pill" variant="primary" disabled={creatingDir || !newDirName.trim()}>{creatingDir ? t("workspaceStart.creating", "创建中…") : t("workspaceStart.createAndOpen", "创建并打开")}</Button>
						</div>
					</form>
				</Dialog>
			) : null}

			<div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-5 py-5 sm:px-6 sm:py-6">
				<header className="flex items-center justify-between gap-2">
					<div className="min-w-0 flex-1">
						<DropdownMenu>
							<DropdownMenuTrigger asChild>
								<button type="button" className="inno-workspace-start-title -ml-2 inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-lg px-2 py-1 font-semibold tracking-tight text-[var(--inno-text)] transition-colors hover:bg-[var(--inno-surface-muted)]">
									<span className="truncate">{workspaceName(state.workspaceId)}</span>
									<ChevronDown size={18} className="shrink-0 text-[var(--inno-text-subtle)]" aria-hidden="true" />
								</button>
							</DropdownMenuTrigger>
							<DropdownMenuContent align="start" sideOffset={4} className="min-w-[200px]">
								<DropdownMenuItem onSelect={() => void workspaceStore.setActiveWorkspace(null)}>
									<span className="flex-1 truncate">{t("workspace.tempWorkspaceLabel")}</span>
									{state.workspaceId === null ? <Check size={14} className="shrink-0" /> : null}
								</DropdownMenuItem>
								{workspaces.length > 0 ? <DropdownMenuSeparator /> : null}
								{workspaces.map((workspace) => (
									<DropdownMenuItem key={workspace.id} onSelect={() => void workspaceStore.setActiveWorkspace(workspace.id)}>
										<span className="flex-1 truncate">{workspace.name}</span>
										{state.workspaceId === workspace.id ? <Check size={14} className="shrink-0" /> : null}
									</DropdownMenuItem>
								))}
							</DropdownMenuContent>
						</DropdownMenu>
					</div>
					<div className="flex shrink-0 items-center gap-1">
						{onToggleTree ? <IconButton size="xs" aria-label={t("nav.files")} title={t("nav.files")} aria-expanded={treeOpen} onClick={onToggleTree}>{treeOpen ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={15} />}</IconButton> : null}
						<IconButton size="xs" aria-label={t("workspaceStart.refresh")} title={t("workspaceStart.refresh")} disabled={state.loading} onClick={() => { void workspaceStore.loadTree(); void workspaceStore.loadActivity(); }}><RefreshCw size={14} className={state.loading ? "animate-spin" : ""} /></IconButton>
					</div>
				</header>

				<section aria-label={t("workspaceStart.actions", "打开")} className="flex flex-col gap-2">
					<h3 className="text-sm font-semibold text-[var(--inno-text)]">{t("workspaceStart.actions", "打开")}</h3>
					<div className="flex flex-col gap-0.5">
						<div className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-[var(--inno-surface-muted)]/60">
							<span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--inno-surface-muted)] text-[var(--inno-text-muted)]"><Upload size={18} strokeWidth={1.75} aria-hidden="true" /></span>
							<div className="min-w-0 flex-1"><div className="truncate text-sm font-medium text-[var(--inno-text)]">{t("workspaceStart.uploadFiles", "上传文件")}</div><p className="mt-0.5 truncate text-xs text-[var(--inno-text-subtle)]">{t("workspaceStart.uploadHint", "从本机选择文件添加到当前工作区。")}</p></div>
							<Button size="xs" variant="ghost" shape="pill" aria-label={t("workspaceStart.uploadFiles", "上传文件")} className="min-w-[64px] shrink-0 bg-[var(--inno-surface-muted)] px-3 text-[var(--inno-text)] hover:bg-[var(--inno-sidebar-active)]" onClick={() => uploadInputRef.current?.click()}>{t("workspaceStart.upload", "上传")}</Button>
						</div>
						<div className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-[var(--inno-surface-muted)]/60">
							<span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--inno-surface-muted)] text-[var(--inno-text-muted)]"><FilePlus2 size={18} strokeWidth={1.75} aria-hidden="true" /></span>
							<div className="min-w-0 flex-1"><div className="truncate text-sm font-medium text-[var(--inno-text)]">{t("workspaceStart.new", "新建")}</div><p className="mt-0.5 truncate text-xs text-[var(--inno-text-subtle)]">{t("workspaceStart.newHint", "创建文档、代码文件或文件夹。")}</p></div>
							<DropdownMenu>
								<DropdownMenuTrigger asChild>
									<Button size="xs" variant="ghost" shape="pill" className="min-w-[64px] shrink-0 gap-0.5 bg-[var(--inno-surface-muted)] px-3 text-[var(--inno-text)] hover:bg-[var(--inno-sidebar-active)]"><span>{t("workspaceStart.new", "新建")}</span><ChevronDown size={12} className="text-[var(--inno-text-subtle)]" aria-hidden="true" /></Button>
								</DropdownMenuTrigger>
								<DropdownMenuContent align="end" sideOffset={4} className="min-w-[152px]">
									<DropdownMenuItem onSelect={() => void handleCreateQuickItem("md")}>{t("workspaceStart.newMarkdown", "Markdown 文档")}</DropdownMenuItem>
									<DropdownMenuItem onSelect={() => void handleCreateQuickItem("code")}>{t("workspaceStart.newCode", "代码文件 (.py)")}</DropdownMenuItem>
									<DropdownMenuItem onSelect={() => void handleCreateQuickItem("dir")}>{t("workspaceStart.newFolder", "新建文件夹")}</DropdownMenuItem>
								</DropdownMenuContent>
							</DropdownMenu>
						</div>
					</div>
				</section>

				<div className="flex flex-col gap-3 border-t border-[var(--inno-border)] pt-5">
					<div className="flex items-baseline gap-2"><h3 className="text-sm font-semibold text-[var(--inno-text)]">{t("workspaceStart.recent")}</h3><span className="text-xs tabular-nums text-[var(--inno-text-subtle)]">{t("workspaceStart.fileCount", { count: recent.length })}</span></div>
					{drafts.length > 0 ? (
						<div role="region" aria-label={t("workspaceStart.unsaved")} className="flex flex-wrap items-center gap-1.5">
							{drafts.map((file) => (
								<Tooltip key={previewTabKey(file)} label={`${workspaceName(file.workspaceId)} / ${file.path}`} tier="info">
									<button type="button" className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-md bg-[var(--inno-surface-muted)] px-2.5 text-xs text-[var(--inno-text)] transition-colors hover:bg-[var(--inno-sidebar-active)]" onClick={() => workspaceStore.activatePreview(previewTabKey(file))}>
										<span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--inno-warning)]" aria-hidden="true" /><span className="truncate">{file.name}</span><span className="shrink-0 text-[var(--inno-text-subtle)]">{t("workspaceStart.unsavedBadge")}</span>
									</button>
								</Tooltip>
							))}
						</div>
					) : null}
					<div className="flex flex-col gap-2">
						<div className="flex items-center gap-2">
							<div className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border border-[var(--inno-border)] bg-[var(--inno-surface)] px-3 transition-colors focus-within:border-[var(--inno-border-strong)]">
								<Search size={14} className="shrink-0 text-[var(--inno-text-subtle)]" aria-hidden="true" />
								<input type="text" value={query} onChange={(event) => setQuery(event.target.value)} aria-label={t("workspaceStart.search")} placeholder={t("workspaceStart.searchPlaceholder", "搜索文件…")} className="min-w-0 flex-1 bg-transparent text-sm text-[var(--inno-text)] outline-none placeholder:text-[var(--inno-text-subtle)]" />
								{query ? <IconButton size="compact" variant="ghost" aria-label={t("workspaceStart.clearSearch", "清空搜索")} onClick={() => setQuery("")}><X size={13} aria-hidden="true" /></IconButton> : null}
							</div>
							<DropdownMenu>
								<DropdownMenuTrigger asChild>
									<Button variant="secondary" size="sm" shape="pill" aria-label={t("workspaceStart.filter", "筛选")} className={activeFilterCount > 0 ? "border-[var(--inno-border-strong)] bg-[var(--inno-surface-muted)]" : ""}>
										<SlidersHorizontal size={13} className="shrink-0" aria-hidden="true" /><span>{t("workspaceStart.filter", "筛选")}</span>{activeFilterCount > 0 ? <span className="tabular-nums text-[var(--inno-text-subtle)]">{activeFilterCount}</span> : null}
									</Button>
								</DropdownMenuTrigger>
								<DropdownMenuContent align="end" sideOffset={4} className="max-h-[360px] min-w-[188px] overflow-y-auto">
									<DropdownMenuLabel>{t("workspaceStart.scope")}</DropdownMenuLabel>
									<DropdownMenuItem onSelect={() => setScope("current")}><span className="flex-1 truncate">{t("workspaceStart.scopeCurrent")}</span>{scope === "current" ? <Check size={14} className="shrink-0" /> : null}</DropdownMenuItem>
									<DropdownMenuItem onSelect={() => { setScope("all"); setFolderFilter(null); }}><span className="flex-1 truncate">{t("workspaceStart.scopeAll")}</span>{scope === "all" ? <Check size={14} className="shrink-0" /> : null}</DropdownMenuItem>
									<DropdownMenuSeparator />
									<DropdownMenuLabel>{t("workspaceStart.fileType")}</DropdownMenuLabel>
									{FILE_FILTERS.map((value) => <DropdownMenuItem key={value} onSelect={() => setKind(value)}><span className="flex-1 truncate">{t(`workspaceStart.types.${value}`, value === "code" ? "代码" : value)}</span>{kind === value ? <Check size={14} className="shrink-0" /> : null}</DropdownMenuItem>)}
									{scope === "current" && topFolders.length > 0 ? <>
										<DropdownMenuSeparator />
										<DropdownMenuLabel>{t("workspaceStart.directories", "目录")}</DropdownMenuLabel>
										<DropdownMenuItem onSelect={() => setFolderFilter(null)}><span className="flex-1 truncate">{t("workspaceStart.allDirectories", "全部目录")}</span>{folderFilter === null ? <Check size={14} className="shrink-0" /> : null}</DropdownMenuItem>
										{topFolders.map((dir) => <DropdownMenuItem key={dir.path} onSelect={() => setFolderFilter((prev) => prev === dir.path ? null : dir.path)}><FolderClosed size={13} className="shrink-0 text-[var(--inno-text-subtle)]" aria-hidden="true" /><span className="flex-1 truncate">{dir.name}</span>{folderFilter === dir.path ? <Check size={14} className="shrink-0" /> : null}</DropdownMenuItem>)}
									</> : null}
									{activeFilterCount > 0 ? <><DropdownMenuSeparator /><DropdownMenuItem onSelect={() => { setScope("current"); setKind("all"); setFolderFilter(null); }}><span className="flex-1 truncate text-[var(--inno-text-muted)]">{t("workspaceStart.resetFilters", "重置筛选")}</span></DropdownMenuItem></> : null}
								</DropdownMenuContent>
							</DropdownMenu>
						</div>
						{activeFilterCount > 0 ? <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--inno-text-muted)]">
							{scope === "all" ? <Button variant="ghost" size="compact" shape="pill" onClick={() => setScope("current")}><span>{t("workspaceStart.scopeAll")}</span><X size={11} aria-hidden="true" /></Button> : null}
							{kind !== "all" ? <Button variant="ghost" size="compact" shape="pill" onClick={() => setKind("all")}><span>{t(`workspaceStart.types.${kind}`, kind === "code" ? "代码" : kind)}</span><X size={11} aria-hidden="true" /></Button> : null}
							{folderFilter ? <Button variant="ghost" size="compact" shape="pill" onClick={() => setFolderFilter(null)}><span>{folderFilter}/</span><X size={11} aria-hidden="true" /></Button> : null}
						</div> : null}
					</div>
					{state.error ? <p role="alert" className="text-sm text-[var(--inno-danger)]">{t("workspaceStart.loadFailed")}</p> : null}
					<section aria-label={t("workspaceStart.recent")}>
						<div id={listId}>
							{(["today", "yesterday", "earlier"] as const).map((key) => {
								const entries = visible.filter((file) => group(file.occurredAt) === key);
								return entries.length ? <div key={key} role="group" aria-label={t(`workspaceStart.${key}`)} className="mt-2 first:mt-0"><h4 className="py-1 text-xs text-[var(--inno-text-subtle)]">{t(`workspaceStart.${key}`)}</h4>{entries.map((file) => renderFileRow(file))}</div> : null;
							})}
						</div>
						{recent.length > COLLAPSED_COUNT ? <div className="mt-2 flex justify-center"><Button variant="ghost" size="sm" shape="pill" aria-expanded={expanded} aria-controls={listId} onClick={() => setExpanded(!expanded)}>{expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}{t(expanded ? "workspaceStart.showLess" : "workspaceStart.showMore", { count: recent.length - COLLAPSED_COUNT })}</Button></div> : null}
						{!recent.length && !drafts.length ? <div className="flex flex-col items-center gap-3 py-10 text-center text-sm text-[var(--inno-text-muted)]"><FolderClosed size={26} strokeWidth={1.5} className="text-[var(--inno-text-subtle)]" /><p role="status">{state.loading ? t("workspaceStart.loading") : folderFilter && !query.trim() && kind === "all" ? t("workspaceStart.emptyFolder", "文件夹「{{folder}}/」暂无文件，可直接拖入文件到此页面或点击上方「上传文件」", { folder: folderFilter }) : t(query.trim() || kind !== "all" || folderFilter ? "workspaceStart.noMatches" : "workspaceStart.empty")}</p></div> : null}
					</section>
				</div>
				{state.activityError ? <p className="text-xs text-[var(--inno-text-subtle)]">{t("workspaceStart.activityFailed")}</p> : null}
			</div>
		</div>
	);
}
