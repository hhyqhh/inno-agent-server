import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DragDropManager } from "dnd-core";
import { Tree, type NodeRendererProps } from "react-arborist";
import { RefreshCw, Upload, Trash2, ChevronLeft, File, FileText, FileType, Folder, FolderOpen, Globe, Pencil, Save, X, PanelLeftClose, PanelLeftOpen, Download, Check, FileCode2, Search, Puzzle } from "lucide-react";
import { skillsStore } from "../stores/skills-store.js";
import { skillRawUrl } from '../api/skills.js';
import type { SkillInfo } from "../types/skills.js";
import type { WorkspaceFileDetail, WorkspaceFileKind, WorkspaceTreeNode } from "../types/workspace.js";
import { type ArboristNode, toArboristNodes } from "../types/workspace.js";
import { normalizeMarkdownMath } from "../utils/markdown-math.js";
import { groupByCategory, matchesQuery } from "../utils/category-grouping.js";
import { getFriendlySkillDescription, getFriendlySkillName } from "../i18n/skill-descriptions.js";
import { useStoreSnapshot } from "./hooks.js";
import { Spinner } from "./ui/Spinner.js";
import { WorkingLogo } from "./chat/WorkingLogo.js";
import { LazyCodeEditor } from "./LazyCodeEditor.js";
import { LazyMarkdownEditor } from "./LazyMarkdownEditor.js";
import { FileName } from "./FileName.js";
import {
	Button,
	Dialog,
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
	IconButton,
	pushNotice,
	Skeleton,
	Switch,
	TabPanel,
	WORKBENCH_PAGE_ACTIONS_CLASS,
	WORKBENCH_PAGE_CONTAINER_CLASS,
	WORKBENCH_PAGE_SCROLL_CLASS,
	WORKBENCH_PAGE_SEARCH_CLASS,
	WORKBENCH_PAGE_TOPBAR_CLASS,
	workbenchPageTabClass,
	WorkbenchPageTabCount,
} from "./ui/index.js";
import { InstalledSkillRow, LibrarySkillRow, SkillCategoryIcon, tileToneFor } from "./skills/SkillRow.js";
import { stripSkillFrontmatter } from "../utils/skill-markdown.js";
import { SkillDetailModal } from "./skills/SkillDetailModal.js";
import { SkillDetailView } from "./skills/SkillDetailView.js";
import { SkillScenarioModal } from "./skills/SkillScenarioModal.js";
import "@earendil-works/pi-web-ui";

/* ---------- helpers (same as WorkspaceBrowser) ---------- */

function formatSize(size = 0): string {
	if (size < 1024) return `${size} B`;
	if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
	return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function nodeIcon(name: string, isDir: boolean, isOpen: boolean) {
	if (isDir) return isOpen ? <FolderOpen size={14} /> : <Folder size={14} />;
	const lower = name.toLowerCase();
	if (lower.endsWith(".md")) return <FileText size={14} />;
	if (lower.endsWith(".pdf")) return <FileType size={14} />;
	if (lower.endsWith(".html") || lower.endsWith(".htm")) return <Globe size={14} />;
	return <File size={14} />;
}

function isEditable(kind: WorkspaceFileKind): boolean {
	return kind === "markdown" || kind === "text";
}

function findSkillReadme(nodes: WorkspaceTreeNode[]): WorkspaceTreeNode | null {
	for (const node of nodes) {
		if (node.type === "file" && node.name.toLowerCase() === "skill.md") return node;
		const nested = node.children ? findSkillReadme(node.children) : null;
		if (nested) return nested;
	}
	return null;
}

function langFromName(name: string): string {
	const ext = name.slice(name.lastIndexOf(".")).toLowerCase();
	const map: Record<string, string> = {
		".ts": "typescript", ".tsx": "tsx", ".js": "javascript", ".jsx": "jsx",
		".mjs": "javascript", ".cjs": "javascript",
		".py": "python", ".rb": "ruby", ".go": "go", ".rs": "rust",
		".java": "java", ".kt": "kotlin", ".swift": "swift", ".c": "c", ".cpp": "cpp", ".h": "c",
		".css": "css", ".scss": "scss", ".less": "less",
		".html": "html", ".htm": "html", ".xml": "xml", ".svg": "xml",
		".json": "json", ".jsonl": "json",
		".yaml": "yaml", ".yml": "yaml", ".toml": "toml",
		".sh": "bash", ".bash": "bash", ".zsh": "bash",
		".sql": "sql", ".graphql": "graphql",
		".md": "markdown", ".markdown": "markdown",
		".txt": "plaintext", ".log": "plaintext", ".csv": "plaintext",
	};
	return map[ext] ?? "plaintext";
}

function SkillHtmlPreview({ file }: { file: WorkspaceFileDetail }) {
  return <iframe className="h-full w-full border-0 bg-[var(--inno-surface)]" sandbox="allow-scripts allow-same-origin" srcDoc={file.content ?? ""} title={file.name} />;
}

/* ---------- File Preview ---------- */

function FilePreview({ file, skillName, isLoading }: { file: WorkspaceFileDetail; skillName: string; isLoading: boolean }) {
	const { t } = useTranslation();
	if (isLoading) {
		return (
			<div className="flex h-full flex-col items-center justify-center gap-2.5 text-xs text-[var(--inno-text-muted)]">
				<WorkingLogo />
				<span>{t("preview.loadingFile", "Loading...")}</span>
			</div>
		);
	}
	if (file.kind === "markdown") {
		const raw = file.content ?? "";
		const displayContent = file.name.toLowerCase() === "skill.md" ? stripSkillFrontmatter(raw) : raw;
		return <div className="inno-stable-scroll h-full overflow-y-auto px-6 py-5"><markdown-artifact content={normalizeMarkdownMath(displayContent)} /></div>;
	}
	if (file.kind === "html") return <SkillHtmlPreview file={file} />;
	if (file.kind === "pdf") return <iframe className="h-full w-full border-0 bg-[var(--inno-surface)]" src={file.url ?? skillRawUrl(skillName, file.path)} title={file.name} />;
	if (file.kind === "image") {
		return (
			<div className="inno-centered-scroll flex h-full items-center justify-center overflow-auto bg-[var(--inno-surface-muted)] p-4">
				<img className="max-h-full max-w-full object-contain" src={file.url ?? skillRawUrl(skillName, file.path)} alt={file.name} />
			</div>
		);
	}
	if (file.kind === "binary") {
		return (
			<div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-[var(--inno-text-muted)]">
				<div className="text-lg font-medium text-[var(--inno-text)]">{file.name}</div>
				<div>{t("preview.binaryFile", "Binary file")} · {formatSize(file.size)}</div>
				<Button
					variant="secondary"
					size="xs"
					className="mt-2"
					onClick={() => skillsStore.openAsText()}
				>
					<FileCode2 size={14} />
					{t("preview.openAsText", "Open as Text")}
				</Button>
			</div>
		);
	}
	const lang = langFromName(file.name);
	return (
		<LazyCodeEditor
			value={file.content ?? ""}
			lang={lang}
			readOnly
		/>
	);
}

/* ---------- Tree Node ---------- */

function SkillFileNode({ node, style, dragHandle }: NodeRendererProps<ArboristNode>) {
	const selected = node.isSelected;
	const isDir = !node.isLeaf;
	return (
		<div
			ref={dragHandle}
			style={style}
			className={`group flex items-center gap-1.5 rounded-md px-2 py-1 text-xs cursor-pointer select-none ${
				selected
					? "bg-[var(--inno-accent-soft)] text-[var(--inno-accent)]"
					: "text-[var(--inno-text-muted)] hover:bg-[var(--inno-surface-muted)] hover:text-[var(--inno-text)]"
			}`}
			onClick={(e) => {
				e.stopPropagation();
				if (isDir) node.toggle();
				else {
					node.select();
					void skillsStore.selectFile(node.data.path);
				}
			}}
		>
			<span className="flex h-4 w-4 shrink-0 items-center justify-center text-[var(--inno-text-subtle)]">
				{nodeIcon(node.data.name, isDir, node.isOpen)}
			</span>
			<FileName name={node.data.name} className="min-w-0 flex-1" />
			{node.isLeaf && <span className="text-[10px] opacity-50">{formatSize(node.data.size)}</span>}
		</div>
	);
}

/* ---------- Skill File Content Pane ---------- */

function SkillFilePane({ skillName, onToggleSidebar, sidebarOpen }: { skillName: string; onToggleSidebar: () => void; sidebarOpen: boolean }) {
	const { t } = useTranslation();
	const state = useStoreSnapshot(skillsStore, () => ({
		file: skillsStore.currentFile,
		isLoadingFile: skillsStore.isLoadingFile,
		isEditing: skillsStore.isEditing,
		editBuffer: skillsStore.editBuffer,
		isSaving: skillsStore.isSaving,
	}));

	const canEdit = state.file != null && isEditable(state.file.kind);

	if (state.isEditing && state.file) {
		const isMd = state.file.kind === "markdown";
		const lang = langFromName(state.file.name);
		return (
			<div className="flex h-full flex-col">
				<div className="flex h-10 items-center justify-between border-b border-[var(--inno-border)] bg-[var(--inno-surface)] px-3">
					<div className="flex min-w-0 flex-1 items-center gap-2">
						<IconButton
							size="xs"
							aria-label={sidebarOpen ? t("common.collapseSidebar", "折叠侧边栏") : t("common.expandSidebar", "展开侧边栏")}
							onClick={onToggleSidebar}
						>
							{sidebarOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
						</IconButton>
						<div className="min-w-0">
							<FileName name={state.file.name} className="text-sm font-medium" />
							<div className="truncate text-[10px] text-[var(--inno-text-muted)]">{t("files.editing", "Editing")} · {state.file.path}</div>
						</div>
					</div>
					<div className="flex items-center gap-1.5">
						<Button variant="primary" size="xs" disabled={state.isSaving} onClick={() => void skillsStore.saveFile()}>
							<Save size={12} /> {t("common.save", "Save")}
						</Button>
						<Button variant="ghost" size="xs" disabled={state.isSaving} onClick={() => skillsStore.cancelEditing()}>
							<X size={12} /> {t("common.cancel", "Cancel")}
						</Button>
					</div>
				</div>
				<div className="min-h-0 flex-1">
					{isMd ? (
						<LazyMarkdownEditor value={state.editBuffer} onChange={(v) => skillsStore.updateEditBuffer(v)} />
					) : (
						<LazyCodeEditor value={state.editBuffer} lang={lang} onChange={(v) => skillsStore.updateEditBuffer(v)} />
					)}
				</div>
			</div>
		);
	}

	return (
		<div className="flex h-full flex-col">
			<div className="flex h-10 items-center justify-between border-b border-[var(--inno-border)] bg-[var(--inno-surface)] px-3">
				<div className="flex min-w-0 flex-1 items-center gap-2">
					<IconButton size="xs" className="shrink-0" aria-label={sidebarOpen ? t("common.collapseSidebar", "折叠侧边栏") : t("common.expandSidebar", "展开侧边栏")} onClick={onToggleSidebar}>
						{sidebarOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
					</IconButton>
					<div className="min-w-0">
						{state.file ? <FileName name={state.file.name} className="text-sm font-medium" /> : <div className="text-sm font-medium">{t("preview.noFile", "No file selected")}</div>}
						<div className="truncate text-[10px] text-[var(--inno-text-muted)]">
							{state.file ? `${state.file.path} · ${formatSize(state.file.size)}` : t("preview.selectFile", "Select a file to preview")}
						</div>
					</div>
				</div>
				{canEdit && (
					<Button variant="secondary" size="xs" onClick={() => skillsStore.startEditing()}>
						<Pencil size={12} />
						{t("common.edit", "Edit")}
					</Button>
				)}
			</div>
			<div className="inno-stable-scroll min-h-0 flex-1 overflow-auto">
				{state.file ? <FilePreview file={state.file} skillName={skillName} isLoading={state.isLoadingFile} /> : (
					<div className="flex h-full items-center justify-center text-sm text-[var(--inno-text-muted)]">{t("preview.noPreview", "Nothing to preview")}</div>
				)}
			</div>
		</div>
	);
}

/* ---------- Skill Detail View ---------- */

function SkillDetail({
	skill,
	displayCopy,
	onBack,
	onUse,
	onRequestDelete,
	dndManager,
}: {
	skill: SkillInfo;
	displayCopy?: SkillDisplayCopy;
	onBack: () => void;
	onUse: () => void;
	onRequestDelete: () => void;
	dndManager: DragDropManager;
}) {
	const { t, i18n } = useTranslation();
	const friendlyName = getFriendlySkillName(skill.name, i18n.language, displayCopy);
	const friendlyDescription = getFriendlySkillDescription(skill.name, i18n.language, displayCopy) || t("skills.noDescription");
	const category = skill.category ?? "";
	const tone = tileToneFor(category);
	const treeContainerRef = useRef<HTMLDivElement>(null);
	const [treeHeight, setTreeHeight] = useState(400);
	const [treeWidth, setTreeWidth] = useState(220);
	const [sidebarOpen, setSidebarOpen] = useState(
		() => typeof window === "undefined" || !window.matchMedia("(max-width: 767px)").matches,
	);

	useEffect(() => {
		const mq = window.matchMedia("(max-width: 767px)");
		const onChange = (e: MediaQueryListEvent) => {
			if (e.matches) setSidebarOpen(false);
		};
		mq.addEventListener("change", onChange);
		return () => mq.removeEventListener("change", onChange);
	}, []);

	const state = useStoreSnapshot(skillsStore, () => ({
		skillTree: skillsStore.skillTree,
		isLoadingTree: skillsStore.isLoadingTree,
	}));

	useLayoutEffect(() => {
		const el = treeContainerRef.current;
		if (!el) return;
		const ro = new ResizeObserver(([entry]) => {
			if (entry) {
				setTreeHeight(Math.max(1, Math.floor(entry.contentRect.height)));
				setTreeWidth(Math.max(1, Math.floor(entry.contentRect.width)));
			}
		});
		ro.observe(el);
		return () => ro.disconnect();
	}, []);

	useEffect(() => {
		let cancelled = false;
		void skillsStore.selectSkill(skill.name).then(async () => {
			if (cancelled || skillsStore.selectedSkill !== skill.name) return;
			const readme = findSkillReadme(skillsStore.skillTree ?? []);
			if (readme) await skillsStore.selectFile(readme.path);
		});
		return () => {
			cancelled = true;
		};
	}, [skill.name]);

	const arboristData = useMemo(() => {
		if (!state.skillTree) return [];
		return toArboristNodes(state.skillTree);
	}, [state.skillTree]);

	return (
		<div className="flex h-full min-h-0 flex-col gap-4">
			{/* Unified Top Header */}
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex min-w-0 flex-1 items-center gap-3">
					<IconButton
						size="sm"
						shape="pill"
						className="shrink-0"
						aria-label={t("common.back", "返回")}
						title={t("common.back", "返回")}
						onClick={onBack}
					>
						<ChevronLeft size={16} />
					</IconButton>
					<span
						className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
						style={{ background: tone.bg, color: tone.fg }}
					>
						<SkillCategoryIcon category={category} size={18} />
					</span>
					<div className="min-w-0 flex-1">
						<div className="truncate text-base font-semibold text-[var(--inno-text)]" title={skill.name}>
							{friendlyName}
						</div>
						<p className="mt-0.5 truncate text-xs text-[var(--inno-text-subtle)]">{friendlyDescription}</p>
					</div>
				</div>

				<div className="flex shrink-0 items-center gap-2">
					<label className="mr-1 flex items-center gap-2 text-xs text-[var(--inno-text-muted)]">
						<span>{skill.enabled ? t("common.enabled", "已启用") : t("common.disabled", "已禁用")}</span>
						<Switch
							checked={skill.enabled}
							onChange={(checked) => void skillsStore.setEnabled(skill.name, checked)}
							aria-label={t("skills.toggleEnable", "启用或禁用技能")}
						/>
					</label>
					<IconButton
						size="sm"
						shape="pill"
						aria-label={t("preview.refresh", "刷新")}
						title={t("preview.refresh", "刷新")}
						onClick={() => void skillsStore.refreshTree()}
					>
						<RefreshCw size={14} />
					</IconButton>
					<IconButton
						variant="danger"
						size="sm"
						shape="pill"
						aria-label={t("common.delete", "删除")}
						title={t("common.delete", "删除")}
						onClick={onRequestDelete}
					>
						<Trash2 size={14} />
					</IconButton>
					<Button variant="primary" size="sm" shape="pill" onClick={onUse}>
						<MessageSquarePlus size={14} />
						{t("skills.useSkill", "使用")}
					</Button>
				</div>
			</div>

			{/* Unified Split Workspace */}
			<div className={`relative grid min-h-0 flex-1 overflow-hidden rounded-2xl border border-[var(--inno-border)] bg-[var(--inno-surface)] transition-[grid-template-columns] duration-200 max-md:grid-cols-[minmax(0,1fr)] ${sidebarOpen ? "grid-cols-[220px_minmax(0,1fr)]" : "grid-cols-[0px_minmax(0,1fr)]"}`}>
				{/* File tree sidebar */}
				<aside className={`flex min-h-0 flex-col overflow-hidden border-r border-[var(--inno-border)] bg-[var(--inno-surface-muted)]/60 transition-opacity duration-200 max-md:absolute max-md:inset-0 max-md:z-20 max-md:bg-[var(--inno-surface)] ${sidebarOpen ? "opacity-100" : "pointer-events-none opacity-0 max-md:hidden"}`}>
					<div className="px-3.5 py-2.5 text-xs font-medium text-[var(--inno-text-subtle)]">
						{t("skills.filesTitle", "技能文件")}
					</div>
					<div ref={treeContainerRef} className="min-h-0 flex-1 overflow-hidden px-1">
						{state.isLoadingTree && !arboristData.length ? (
							<div className="flex flex-col items-center justify-center gap-2 py-10 text-xs text-[var(--inno-text-muted)]">
								<WorkingLogo />
							</div>
						) : !arboristData.length ? (
							<div className="px-3 py-4 text-xs text-[var(--inno-text-subtle)]">{t("preview.empty", "Empty")}</div>
						) : (
							<Tree<ArboristNode>
								data={arboristData}
								width={treeWidth}
								height={treeHeight}
								dndManager={dndManager}
								indent={16}
								rowHeight={30}
								openByDefault
								disableDrag
								disableDrop
							>
								{SkillFileNode}
							</Tree>
						)}
					</div>
				</aside>

				{/* File content & editor pane */}
				<section className="flex min-w-0 min-h-0 flex-col overflow-hidden bg-[var(--inno-surface)]">
					<SkillFilePane skillName={skill.name} onToggleSidebar={() => setSidebarOpen((v) => !v)} sidebarOpen={sidebarOpen} />
				</section>
			</div>
		</div>
	);
}

/* ---------- Skill cards ---------- */

/* ---------- Main SkillsPanel ---------- */

export function SkillsPanel({ dndManager }: { dndManager: DragDropManager }) {
	const { t, i18n } = useTranslation();
	const uploadRef = useRef<HTMLInputElement | null>(null);
	const searchInputRef = useRef<HTMLInputElement | null>(null);
	const state = useStoreSnapshot(skillsStore, () => ({
		skills: skillsStore.skills,
		displayCopies: skillsStore.displayCopies,
		selectedSkill: skillsStore.selectedSkill,
		previewSkill: skillsStore.previewSkill,
		isLoading: skillsStore.isLoading,
		isUploading: skillsStore.isUploading,
		error: skillsStore.error,
	}));
	const [query, setQuery] = useState("");
	const [searchOpen, setSearchOpen] = useState(false);
	const [categoryFilter, setCategoryFilter] = useState<string | null>(null);

	useEffect(() => {
		void skillsStore.load();
	}, []);

	function handleUpload(event: React.ChangeEvent<HTMLInputElement>) {
		const file = event.target.files?.[0];
		if (!file) return;
		void skillsStore.upload(file);
		event.target.value = "";
	}

	const activeSkill = state.selectedSkill ? state.skills.find((s) => s.name === state.selectedSkill) : null;
	const previewInstalledSkill = state.previewSkill
		? state.skills.find((s) => s.name === state.previewSkill) ?? null
		: null;
	const previewLibraryItem = previewLibraryName
		? state.library.find((s) => s.name === previewLibraryName) ?? null
		: !previewInstalledSkill && state.previewSkill
			? state.library.find((s) => s.name === state.previewSkill) ?? null
			: null;
	const scenarioSkill = scenarioSkillName ? state.skills.find((s) => s.name === scenarioSkillName) ?? null : null;
	const pendingDeleteSkill = pendingDeleteName ? state.skills.find((s) => s.name === pendingDeleteName) ?? null : null;

	const uncategorizedLabel = t("skills.uncategorized");
	const sourceItems = useMemo<SkillInfo[]>(() => state.skills, [state.skills]);

	const groups = useMemo(
		() => groupByCategory(
			sourceItems.filter((s) => matchesQuery(
				{
					...s,
					name: `${s.name} ${getFriendlySkillName(s.name, i18n.language, state.displayCopies[s.name])}`,
					description: getFriendlySkillDescription(s.name, i18n.language, state.displayCopies[s.name]),
				},
				query,
				s.category ? t(`categories.${s.category}`, s.category) : undefined,
			)),
			uncategorizedLabel,
		),
		[sourceItems, query, uncategorizedLabel, t, i18n.language, state.displayCopies],
	);
	const visibleGroups = useMemo(
		() => (categoryFilter ? groups.filter(([cat]) => cat === categoryFilter) : groups),
		[groups, categoryFilter],
	);
	const totalMatched = useMemo(() => groups.reduce((sum, [, items]) => sum + items.length, 0), [groups]);

	// Detail view — file browser
	if (activeSkill) {
		return (
			<div className="inno-skill-detail-canvas flex h-full w-full min-h-0 flex-col overflow-hidden">
				<div className="flex min-h-0 flex-1 flex-col overflow-hidden">
					<SkillDetailView
						skill={activeSkill}
						displayCopy={state.displayCopies[activeSkill.name]}
						onBack={() => skillsStore.deselectSkill()}
						onUse={() => setScenarioSkillName(activeSkill.name)}
						onRequestDelete={() => setPendingDeleteName(activeSkill.name)}
						dndManager={dndManager}
					/>
				</div>
				<SkillScenarioModal
					skill={scenarioSkill}
					displayCopy={scenarioSkill ? state.displayCopies[scenarioSkill.name] : undefined}
					onClose={() => setScenarioSkillName(null)}
					onConfirm={(prompt) => {
						if (!scenarioSkill) return;
						const name = scenarioSkill.name;
						setScenarioSkillName(null);
						void launchSkillInChat(name, prompt);
					}}
				/>
				{pendingDeleteSkill ? (
					<Dialog
						label={t("skills.deleteConfirmTitle", "删除技能")}
						onClose={() => setPendingDeleteName(null)}
						className="m-auto w-[min(420px,calc(100vw-32px))] overflow-hidden rounded-2xl border border-[var(--inno-border)] bg-[var(--inno-surface)] p-6 text-[var(--inno-text)] shadow-[var(--inno-shadow-soft)] backdrop:bg-black/30"
					>
						<h3 className="text-base font-semibold text-[var(--inno-text)]">
							{t("skills.deleteConfirmTitle", "删除技能")}
						</h3>
						<p className="mt-2 text-sm leading-relaxed text-[var(--inno-text-muted)]">
							{t("skills.deleteConfirmDesc", {
								name: getFriendlySkillName(pendingDeleteSkill.name, i18n.language, state.displayCopies[pendingDeleteSkill.name]),
								defaultValue: `确定要删除「${getFriendlySkillName(pendingDeleteSkill.name, i18n.language, state.displayCopies[pendingDeleteSkill.name])}」吗？删除后将移除本地技能文件且无法撤销。`,
							})}
						</p>
						<div className="mt-5 flex items-center justify-end gap-2">
							<Button variant="secondary" size="sm" shape="pill" onClick={() => setPendingDeleteName(null)}>
								{t("common.cancel", "取消")}
							</Button>
							<Button
								variant="danger"
								size="sm"
								shape="pill"
								onClick={() => {
									const name = pendingDeleteSkill.name;
									setPendingDeleteName(null);
									void skillsStore.remove(name);
									skillsStore.deselectSkill();
								}}
							>
								{t("common.delete", "删除")}
							</Button>
						</div>
					</Dialog>
				) : null}
			</div>
		);
	}

	const isEmptySource = state.skills.length === 0;

	return (
		<div className="skills-panel-scroll h-full overflow-y-scroll">
			<div className="mx-auto flex w-full max-w-[1160px] flex-col px-5 pb-10 pt-2">
				{/* Tabs + search + actions */}
				<div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
					<div className="border-b-[2.5px] border-[var(--inno-text)] py-2.5 text-[15px] font-medium text-[var(--inno-text)]">
						{t("skills.tabs.mine")}
					</div>
					<div className="flex min-w-0 items-center gap-2 max-md:w-full">
						<div className="flex min-w-0 w-[220px] items-center gap-2 rounded-[18px] border border-[var(--inno-border)] bg-[var(--inno-card-bg)] px-3.5 py-[7px] max-md:flex-1">
							<Search size={15} className="shrink-0 text-[var(--inno-text-subtle)]" />
							<input
								type="text"
								value={query}
								onChange={(e) => setQuery(e.target.value)}
								placeholder={t("skills.searchPlaceholder")}
								className="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--inno-text)] placeholder:text-[var(--inno-text-subtle)] focus:outline-none"
							/>
							{query ? (
								<IconButton
									size="compact"
									className="shrink-0"
									aria-label={t("common.clear", "Clear")}
									onClick={() => setQuery("")}
									title={t("common.clear", "Clear")}
								>
									<X size={12} />
								</IconButton>
							) : null}
						</div>
						<button
							className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--inno-text-muted)] hover:bg-[var(--inno-surface-muted)] hover:text-[var(--inno-text)]"
							title={t("preview.refresh", "Refresh")}
							onClick={() => void skillsStore.reload()}
						>
							<RefreshCw size={15} />
						</IconButton>

						<div className="flex items-center">
							{searchOpen ? (
								<div className={WORKBENCH_PAGE_SEARCH_CLASS}>
									<input
										ref={searchInputRef}
										type="text"
										value={query}
										onChange={(e) => setQuery(e.target.value)}
										placeholder={t("skills.searchPlaceholder")}
										className="min-w-0 flex-1 bg-transparent text-xs text-[var(--inno-text)] placeholder:text-[var(--inno-text-subtle)] focus:outline-none"
									/>
									{query ? (
										<IconButton
											size="compact"
											aria-label={t("common.clear", "Clear")}
											title={t("common.clear", "Clear")}
											onClick={() => setQuery("")}
										>
											<X size={12} />
										</IconButton>
									) : null}
								</div>
							) : null}
							<IconButton
								size="sm"
								shape="pill"
								aria-label={t("skills.searchPlaceholder", "搜索技能")}
								title={t("skills.searchPlaceholder", "搜索技能")}
								onClick={() => {
									if (searchOpen && !query) setSearchOpen(false);
									else setSearchOpen(true);
								}}
							>
								<Search size={15} />
							</IconButton>
						</div>

						<input ref={uploadRef} type="file" className="hidden" accept=".zip,application/zip,.md,text/markdown,text/plain" onChange={handleUpload} />
						<Button
							variant="primary"
							size="sm"
							className="shrink-0"
							disabled={state.isUploading}
							title={state.isUploading ? t("skills.uploading") : t("skills.upload")}
							onClick={() => uploadRef.current?.click()}
						>
							<Upload size={14} />
							{state.isUploading ? t("skills.uploading") : t("skills.upload")}
						</Button>
					</div>
				</div>

				<TabPanel
					id="skills-source-panel"
					labelledBy={`skills-source-tab-${tab}`}
				>
				{/* Category filter row (real categories only — no invented metadata) */}
				{groups.length > 1 || categoryFilter ? (
					<div className="mb-4 flex flex-wrap items-center gap-1.5 py-1.5">
						<span className="mr-2 min-w-[46px] shrink-0 text-[13px] text-[var(--inno-text-subtle)]">{t("skills.filterCategory")}</span>
						<Button
							variant={categoryFilter === null ? "primary" : "secondary"}
							size="xs"
							shape="pill"
							className="inno-filter-button shrink-0"
							aria-pressed={categoryFilter === null}
							onClick={() => setCategoryFilter(null)}
						>
							{t("skills.filterAll")}
						</Button>
						{groups.map(([cat]) => (
							<Button
								key={cat}
								variant={categoryFilter === cat ? "primary" : "secondary"}
								size="xs"
								shape="pill"
								className="inno-filter-button shrink-0"
								aria-pressed={categoryFilter === cat}
								onClick={() => setCategoryFilter(cat)}
							>
								{cat === uncategorizedLabel ? cat : t(`categories.${cat}`, cat)}
							</Button>
						))}
					</div>
				) : null}

				{state.error ? (
					<div className="mb-3 rounded-lg bg-[var(--inno-danger-bg)] px-3 py-2 text-xs text-[var(--inno-danger)]">
						{state.error}
					</div>
				) : null}

				{/* Body */}
				{state.isLoading ? (
					<div className="flex items-center justify-center py-16 text-[var(--inno-text-muted)]">
						<Spinner size={16} className="mr-2" />
						{t("common.loading")}
					</div>
				) : isEmptySource ? (
					<div className="flex flex-col items-center py-24 text-center">
						<Puzzle size={44} strokeWidth={1.5} className="mb-3.5 text-[var(--inno-text-subtle)] opacity-60" />
						<div className="mb-1.5 text-[15px] font-semibold text-[var(--inno-text)]">{t("skills.mineEmpty")}</div>
						<div className="text-[12.5px] text-[var(--inno-text-subtle)]">{t("skills.mineEmptyDesc")}</div>
					</div>
				) : totalMatched === 0 ? (
					<div className="py-16 text-center text-sm text-[var(--inno-text-muted)]">{t("skills.noResults")}</div>
				) : (
					visibleGroups.map(([category, items]) => (
						<div key={category} className="mb-7">
							<div className="mb-3.5 mt-2 flex items-baseline gap-3">
								<span className="text-[15px] font-semibold text-[var(--inno-text)]">
									{category === uncategorizedLabel ? category : t(`categories.${category}`, category)}
								</span>
								<span className="text-[12.5px] text-[var(--inno-text-subtle)]">· {items.length}</span>
							</div>
							<div className="grid min-w-0 grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
								{(items as SkillInfo[]).map((skill) => (
									<SkillCard key={skill.name} skill={skill} category={category} onClick={() => void skillsStore.selectSkill(skill.name)} />
								))}
							</div>
						</div>
					) : isEmptySource ? (
						tab === "mine" ? (
							<div className="flex flex-col items-center py-24 text-center">
								<Puzzle size={44} strokeWidth={1.5} className="mb-3.5 text-[var(--inno-text-subtle)] opacity-60" />
								<div className="mb-1.5 text-base font-semibold text-[var(--inno-text)]">{t("skills.mineEmpty")}</div>
								<div className="text-xs text-[var(--inno-text-subtle)]">{t("skills.mineEmptyDesc")}</div>
							</div>
						) : (
							<div className="flex flex-col items-center py-24 text-center">
								<Puzzle size={44} strokeWidth={1.5} className="mb-3.5 text-[var(--inno-text-subtle)] opacity-60" />
								<div className="mb-1.5 text-base font-semibold text-[var(--inno-text)]">{t("skills.libraryEmpty")}</div>
							</div>
						)
					) : totalMatched === 0 ? (
						<div className="py-16 text-center text-sm text-[var(--inno-text-muted)]">{t("skills.noResults")}</div>
					) : (
						visibleGroups.map(([category, items]) => (
							<div key={category} className="mb-7">
								<div className="mb-2 mt-1 flex items-baseline gap-2 px-1">
									<span className="text-xs font-medium text-[var(--inno-text-subtle)]">
										{category === uncategorizedLabel ? category : t(`categories.${category}`, category)}
									</span>
									<span className="text-xs text-[var(--inno-text-subtle)]">· {items.length}</span>
								</div>
								<div className="grid min-w-0 grid-cols-1 gap-x-6 gap-y-1 md:grid-cols-2">
									{isLibraryTab
										? (items as SkillLibraryItem[]).map((item) => (
												<LibrarySkillRow
													key={item.name}
													item={item}
													displayCopy={state.displayCopies[item.name]}
													category={category}
													isImporting={state.importing.has(item.name)}
													onOpen={() => setPreviewLibraryName(item.name)}
													onImport={() => void skillsStore.importFromLibrary(item.name)}
												/>
											))
										: (items as SkillInfo[]).map((skill) => (
												<InstalledSkillRow
													key={skill.name}
													skill={skill}
													displayCopy={state.displayCopies[skill.name]}
													category={category}
													onOpen={() => setPreviewInstalledName(skill.name)}
													onUse={() => setScenarioSkillName(skill.name)}
													onRemove={() => setPendingDeleteName(skill.name)}
												/>
											))}
								</div>
							</div>
						))
					)}
				</TabPanel>
			</div>
		</div>
	);
}
