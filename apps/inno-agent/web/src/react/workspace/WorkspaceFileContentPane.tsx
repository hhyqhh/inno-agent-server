import { memo, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Check, Download, Pencil } from "lucide-react";
import { triggerDownload } from "../../api/workspace.js";
import { workspaceStore, isStartTabKey } from "../../stores/workspace-store.js";
import { WorkspaceStartPage } from "../WorkspaceStartPage.js";
import { useStoreSnapshot } from "../hooks.js";
import { Button, IconButton, pushNotice, Spinner } from "../ui/index.js";
import { WorkspaceFileBar, WorkspaceFileBarLeadingContext, type WorkspaceFileBarLeadingEntry } from "../WorkspaceFileBar.js";
import { isEditable, langFromName } from "./workspace-file-utils.js";
import { CodeEditorPane, MarkdownEditorPane, Preview, StreamingPreviewPane } from "./WorkspacePreviewPanes.js";

const updateEditBuffer = (value: string) => workspaceStore.updateEditBuffer(value);

/** Shared active-file surface used by workspace, sidebar, and compact preview variants. */
export const FileContentPane = memo(function FileContentPane({
	onToggleSidebar,
	sidebarOpen,
	emptyWhenUnselected = false,
}: {
	onToggleSidebar?: () => void;
	sidebarOpen: boolean;
	emptyWhenUnselected?: boolean;
}) {
	const { t } = useTranslation();
	const state = useStoreSnapshot(workspaceStore, () => ({
		file: workspaceStore.currentFile,
		isLoadingFile: workspaceStore.isLoadingFile,
		isEditing: workspaceStore.isEditing,
		editBuffer: workspaceStore.editBuffer,
		isSaving: workspaceStore.isSaving,
		error: workspaceStore.previewError || workspaceStore.error,
		streamingPreview: workspaceStore.streamingPreview,
		activePreviewPath: workspaceStore.activePreviewPath,
		hasUnsavedEdits: workspaceStore.hasUnsavedEdits,
	}));
	const editorRootRef = useRef<HTMLDivElement>(null);
	const [previewLeading, setPreviewLeading] = useState<WorkspaceFileBarLeadingEntry>(null);
	const canEdit = state.file != null && isEditable(state.file.kind);

	const handleSaveTextFile = useCallback(async () => {
		const fileName = state.file?.name;
		const saved = await workspaceStore.saveFile();
		if (fileName && saved) {
			pushNotice({
				id: "workspace-file-saved",
				scope: "workspace",
				tone: "success",
				title: t("wordEditor.savedToast", "已保存 {{name}}", { name: fileName }),
			});
		}
	}, [state.file?.name, t]);

	const isTextDirty = state.isEditing && state.file != null && state.editBuffer !== (state.file.content ?? "");
	const isEditorActive = state.isEditing
		&& state.file != null
		&& !state.streamingPreview
		&& !isStartTabKey(state.activePreviewPath);

	useEffect(() => {
		if (!isEditorActive) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
				if (editorRootRef.current?.closest("[inert], [aria-hidden='true']")) return;
				event.preventDefault();
				void handleSaveTextFile();
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [handleSaveTextFile, isEditorActive]);

	useEffect(() => {
		if (!state.hasUnsavedEdits) return;
		const onBeforeUnload = (event: BeforeUnloadEvent) => {
			event.preventDefault();
			event.returnValue = "";
		};
		window.addEventListener("beforeunload", onBeforeUnload);
		return () => window.removeEventListener("beforeunload", onBeforeUnload);
	}, [state.hasUnsavedEdits]);

	const handleCancelEditing = useCallback(() => {
		if (isTextDirty && typeof window !== "undefined" && typeof window.confirm === "function") {
			const confirmed = window.confirm(t("workspace.discardUnsavedChanges", "当前文件有未保存的修改，确定放弃并返回预览吗？"));
			if (!confirmed) return;
		}
		workspaceStore.cancelEditing();
	}, [isTextDirty, t]);

	if (state.streamingPreview) {
		return <StreamingPreviewPane key={state.streamingPreview.id} preview={state.streamingPreview} onToggleSidebar={onToggleSidebar} sidebarOpen={sidebarOpen} />;
	}
	if (isStartTabKey(state.activePreviewPath)) return <WorkspaceStartPage onToggleTree={onToggleSidebar} treeOpen={sidebarOpen} />;
	if (emptyWhenUnselected && !state.activePreviewPath && !state.file) return null;

	if (state.isEditing && state.file) {
		const isMd = state.file.kind === "markdown";
		return (
			<div ref={editorRootRef} className="flex h-full flex-col">
				<WorkspaceFileBar
					name={state.file.name}
					path={state.file.path}
					onToggleSidebar={onToggleSidebar}
					sidebarOpen={sidebarOpen}
					leading={
						<Button size="xs" variant="ghost" shape="pill" aria-label={t("wordEditor.back", "返回预览")} disabled={state.isSaving} onClick={handleCancelEditing}>
							<ArrowLeft size={14} />
							<span className="inno-filebar-action-label">{t("wordEditor.back", "返回预览")}</span>
						</Button>
					}
				>
					<Button size="xs" variant="primary" shape="pill" aria-label={t("common.save", "保存")} disabled={state.isSaving} onClick={() => void handleSaveTextFile()}>
						<Check size={13} />
						<span className="inno-filebar-action-label">{t("common.save", "保存")}</span>
					</Button>
				</WorkspaceFileBar>
				{state.error ? <div className="px-4 py-2 text-xs text-[var(--inno-danger)]">{state.error}</div> : null}
				<div key={state.activePreviewPath} className="min-h-0 flex-1">
					{isMd ? (
						<MarkdownEditorPane value={state.editBuffer} onChange={updateEditBuffer} />
					) : (
						<CodeEditorPane value={state.editBuffer} onChange={updateEditBuffer} lang={langFromName(state.file.name)} />
					)}
				</div>
			</div>
		);
	}

	const defaultLeading = state.file?.kind === "pdf" ? <span className="text-xs text-[var(--inno-text-subtle)]">{t("preview.pdfDocMeta", "PDF 文档")}</span> : null;
	return (
		<div className="flex h-full flex-col">
			<WorkspaceFileBar
				name={state.file?.name ?? t("preview.noFile", "未选择文件")}
				path={state.file?.path}
				leading={previewLeading?.node ?? defaultLeading}
				onToggleSidebar={onToggleSidebar}
				sidebarOpen={sidebarOpen}
			>
				{state.file?.url ? (
					<IconButton
						size="xs"
						title={t("files.download", "下载")}
						aria-label={t("files.download", "下载")}
						disabled={state.isLoadingFile}
						onClick={() => triggerDownload(`${state.file!.url!}${state.file!.url!.includes("?") ? "&" : "?"}download=1`)}
					>
						<Download size={14} />
					</IconButton>
				) : null}
				{canEdit ? (
					<Button variant="primary" size="xs" shape="pill" className="inno-filebar-edit-pill" onClick={() => workspaceStore.startEditing()}>
						<Pencil size={12} />
						<span className="inno-filebar-action-label">{t("common.edit", "编辑")}</span>
					</Button>
				) : null}
			</WorkspaceFileBar>
			<div className="min-h-0 flex-1 overflow-hidden">
				<WorkspaceFileBarLeadingContext.Provider value={setPreviewLeading}>
					{state.error ? <div className="p-4 text-sm text-[var(--inno-danger)]">{state.error}</div> : null}
					{!state.error && state.file ? <Preview file={state.file} isLoading={state.isLoadingFile} /> : null}
					{!state.error && !state.file ? (
						<div className="flex h-full items-center justify-center text-sm text-[var(--inno-text-muted)]">
							{state.isLoadingFile ? <Spinner size={18} /> : t("preview.noPreview", "没有可预览的内容")}
						</div>
					) : null}
				</WorkspaceFileBarLeadingContext.Provider>
			</div>
		</div>
	);
});
