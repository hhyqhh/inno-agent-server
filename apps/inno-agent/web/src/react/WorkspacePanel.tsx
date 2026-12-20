import { Component, lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { useDragDropManager } from "react-dnd";
import type { DragDropManager } from "dnd-core";
import { Maximize2, Minimize2 } from "lucide-react";
import type { WorkspaceMode } from "../stores/app-store.js";
import { getMaximumWorkspaceWidth, WORKSPACE_MAX_WIDTH, WORKSPACE_MIN_WIDTH, WORKSPACE_QUARTER_MIN_WIDTH } from "../stores/app-layout.js";
import { appStore } from "../stores/app-store.js";
import { sessionsStore } from "../stores/sessions-store.js";
import { workspaceStore } from "../stores/workspace-store.js";
import { createWebLogger } from "../utils/logger.js";
import { useStoreSnapshot } from "./hooks.js";
import { isDynamicImportError, recoverFromDynamicImportError } from "../utils/dynamic-import-recovery.js";
import { Button, IconButton, TabPanel, Tooltip, WorkspacePanelSkeleton, getTabTriggerId } from "./ui/index.js";
import { STREAMING_PREVIEW_TAB, WORKSPACE_PREVIEW_TABS_ID, WorkspacePreviewTabs } from "./WorkspacePreviewTabs.js";

const workspacePanelLogger = createWebLogger("workspace-panel");

interface WorkspacePanelProps {
	mode: WorkspaceMode;
	width?: number;
	showFileTree?: boolean;
	merged?: boolean;
	conversationVisible?: boolean;
	onModeChange(mode: WorkspaceMode): void;
	onWidthChange(width: number): void;
	onResizingChange?(resizing: boolean): void;
	onPreviewFile(width: number): void | Promise<void>;
}

interface WorkspaceResizeStart {
	pointerId: number;
	clientX: number;
	width: number;
}

function clampResizeWidth(width: number, mode: WorkspaceMode, maxWidth: number): number {
	const minWidth = mode === "quarter" ? WORKSPACE_QUARTER_MIN_WIDTH : WORKSPACE_MIN_WIDTH;
	return Math.max(minWidth, Math.min(Math.max(minWidth, maxWidth), Math.round(width)));
}

function waitForWindowLayoutToSettle(): Promise<void> {
	if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") return Promise.resolve();
	return new Promise((resolve) => {
		window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
	});
}

class WorkspaceContentErrorBoundary extends Component<
	{ resetKey: string; onRetry(): void; t: TFunction; inline?: boolean; children: ReactNode },
	{ error: Error | null }
> {
	state: { error: Error | null } = { error: null };

	static getDerivedStateFromError(error: Error) { return { error }; }

	componentDidCatch(error: Error, info: ErrorInfo) {
		if (recoverFromDynamicImportError(error)) return;
		workspacePanelLogger.error("failed to render lazy content", error, info);
	}

	componentDidUpdate(prevProps: { resetKey: string }) {
		if (prevProps.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
	}

	render() {
		if (!this.state.error) return this.props.children;
		const { t, inline } = this.props;
		const retry = () => {
			if (isDynamicImportError(this.state.error)) {
				window.location.reload();
				return;
			}
			this.setState({ error: null });
			this.props.onRetry();
		};
		if (inline) return (
			<div className="flex min-w-0 flex-1 items-center gap-2 text-xs text-[var(--inno-danger)]">
				<span className="truncate">{t("workspacePanel.loadFailed", "面板加载失败")}</span>
				<Button variant="ghost" size="xs" shape="pill" onClick={retry}>{t("workspacePanel.retryPanel", "重试面板")}</Button>
			</div>
		);
		return (
			<div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
				<div className="text-sm font-medium text-[var(--inno-text)]">{t("workspacePanel.loadFailed", "面板加载失败")}</div>
				<div className="max-w-sm text-xs text-[var(--inno-text-muted)]">{t("workspacePanel.loadFailedHint", "请切换标签页，或关闭后重新打开面板重试。")}</div>
				{this.state.error.message ? <div className="max-w-sm break-words text-xs text-[var(--inno-danger)]">{this.state.error.message}</div> : null}
				<Button variant="primary" size="xs" shape="pill" onClick={retry}>{t("workspacePanel.retryPanel", "重试面板")}</Button>
				<Button variant="ghost" size="xs" className="underline underline-offset-2" onClick={() => window.location.reload()}>{t("workspacePanel.refreshPage", "刷新页面")}</Button>
			</div>
		);
	}
}

const WorkspaceBrowserContent = memo(function WorkspaceBrowserContent({ retryKey, onPreviewFile, dndManager, showFileTree }: {
	retryKey: number;
	onPreviewFile: WorkspacePanelProps["onPreviewFile"];
	dndManager: DragDropManager;
	showFileTree: boolean;
}) {
	const Browser = useMemo(
		() => lazy(() => import("./WorkspaceBrowser.js").then((mod) => ({ default: mod.WorkspaceBrowser }))),
		[retryKey],
	);
	return (
		<Suspense fallback={<WorkspaceContentFallback />}>
			<Browser variant={showFileTree ? "workspace" : "preview"} onPreviewFile={onPreviewFile} dndManager={dndManager} />
		</Suspense>
	);
});

function WorkspaceContentFallback() { return <WorkspacePanelSkeleton />; }

function WorkspacePanelContent({
	mode,
	width,
	showFileTree = true,
	merged = false,
	conversationVisible = false,
	onModeChange,
	onWidthChange,
	onResizingChange,
	onPreviewFile,
}: WorkspacePanelProps) {
	const { t } = useTranslation();
	const dndManager = useDragDropManager();
	const resolvedWidth = width ?? appStore.workspaceWidth;
	const [isResizing, setIsResizing] = useState(false);
	const [resizeLimitReached, setResizeLimitReached] = useState(false);
	const [resizePreviewWidth, setResizePreviewWidth] = useState<number | null>(null);
	const panelRef = useRef<HTMLElement | null>(null);
	const resizeStartRef = useRef<WorkspaceResizeStart | null>(null);
	const resizePreviewWidthRef = useRef<number | null>(null);
	const resizeMaxWidthRef = useRef(WORKSPACE_MAX_WIDTH);
	const resizeCommitGenerationRef = useRef(0);
	const [contentRetryKey, setContentRetryKey] = useState(0);
	const [hasOpenedWorkspace, setHasOpenedWorkspace] = useState(mode !== "collapsed");
	const retryContent = useCallback(() => setContentRetryKey((key) => key + 1), []);

	useEffect(() => {
		onResizingChange?.(isResizing);
		return () => onResizingChange?.(false);
	}, [isResizing, onResizingChange]);

	const activePreview = useStoreSnapshot(workspaceStore, () => workspaceStore.streamingPreview ? STREAMING_PREVIEW_TAB : workspaceStore.activePreviewPath);
	const activeSurface = useStoreSnapshot(workspaceStore, () => workspaceStore.activeSurface);
	const activeWorkspaceId = useStoreSnapshot(workspaceStore, () => workspaceStore.activeWorkspaceId);
	const hasOpenConversation = useStoreSnapshot(sessionsStore, () => Boolean(sessionsStore.currentSessionId) && !sessionsStore.isWelcomeView);
	const conversationActive = merged && mode === "full" && activeSurface === "conversation" && hasOpenConversation;
	const errorBoundaryResetKey = `${activeSurface}:${activeWorkspaceId ?? ""}:${activePreview ?? ""}:${contentRetryKey}`;

	const commitResize = useCallback(async (nextWidth: number) => {
		const generation = ++resizeCommitGenerationRef.current;
		await waitForWindowLayoutToSettle();
		if (generation !== resizeCommitGenerationRef.current) return;
		onWidthChange(nextWidth);
	}, [onWidthChange]);

	useEffect(() => {
		if (!isResizing) return;
		const handlePointerMove = (event: PointerEvent) => {
			const start = resizeStartRef.current;
			if (!start || event.pointerId !== start.pointerId) return;
			event.preventDefault();
			const maxWidth = resizeMaxWidthRef.current;
			const nextWidth = clampResizeWidth(start.width + start.clientX - event.clientX, mode, maxWidth);
			const directMaxWidth = Math.max(start.width, getMaximumWorkspaceWidth(window.innerWidth, appStore.sidebarCollapsed, mode));
			if (nextWidth <= directMaxWidth) {
				resizePreviewWidthRef.current = null;
				setResizeLimitReached(false);
				setResizePreviewWidth(null);
				onWidthChange(nextWidth);
				return;
			}
			resizePreviewWidthRef.current = nextWidth;
			setResizeLimitReached(nextWidth >= maxWidth);
			setResizePreviewWidth(nextWidth);
		};
		const finishResize = (commit: boolean) => {
			const start = resizeStartRef.current;
			if (!start) return;
			const nextWidth = commit ? resizePreviewWidthRef.current : null;
			resizeStartRef.current = null;
			resizePreviewWidthRef.current = null;
			resizeMaxWidthRef.current = WORKSPACE_MAX_WIDTH;
			setResizeLimitReached(false);
			setResizePreviewWidth(null);
			setIsResizing(false);
			if (nextWidth !== null) void commitResize(nextWidth);
			else if (!commit) onWidthChange(start.width);
		};
		const handlePointerUp = (event: PointerEvent) => {
			if (resizeStartRef.current?.pointerId !== event.pointerId) return;
			finishResize(true);
		};
		const handlePointerCancel = (event: PointerEvent) => {
			if (resizeStartRef.current?.pointerId !== event.pointerId) return;
			finishResize(false);
		};
		const handleWindowBlur = () => finishResize(false);
		const handleKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") finishResize(false); };
		document.body.classList.add("workspace-resizing");
		window.addEventListener("pointermove", handlePointerMove);
		window.addEventListener("pointerup", handlePointerUp);
		window.addEventListener("pointercancel", handlePointerCancel);
		window.addEventListener("blur", handleWindowBlur);
		window.addEventListener("keydown", handleKeyDown);
		return () => {
			document.body.classList.remove("workspace-resizing");
			window.removeEventListener("pointermove", handlePointerMove);
			window.removeEventListener("pointerup", handlePointerUp);
			window.removeEventListener("pointercancel", handlePointerCancel);
			window.removeEventListener("blur", handleWindowBlur);
			window.removeEventListener("keydown", handleKeyDown);
		};
	}, [commitResize, isResizing, mode, onWidthChange]);

	useEffect(() => { if (mode !== "collapsed") setHasOpenedWorkspace(true); }, [mode]);

	const startResize = useCallback((event: React.PointerEvent<HTMLButtonElement>) => {
		if (event.button !== 0 || resizeStartRef.current) return;
		event.preventDefault();
		resizeCommitGenerationRef.current += 1;
		const layoutMaxWidth = getMaximumWorkspaceWidth(window.innerWidth, appStore.sidebarCollapsed, mode);
		const startWidth = clampResizeWidth(resolvedWidth, mode, Math.max(resolvedWidth, layoutMaxWidth));
		resizeMaxWidthRef.current = Math.max(startWidth, layoutMaxWidth);
		resizeStartRef.current = { pointerId: event.pointerId, clientX: event.clientX, width: startWidth };
		resizePreviewWidthRef.current = null;
		setResizeLimitReached(false);
		setResizePreviewWidth(null);
		setIsResizing(true);
		event.currentTarget.setPointerCapture?.(event.pointerId);
	}, [mode, resolvedWidth]);

	const collapsed = mode === "collapsed";
	const shouldMountContent = hasOpenedWorkspace || !collapsed;
	const resizePreviewPortal = isResizing && resizePreviewWidth !== null && typeof document !== "undefined"
		? createPortal(
			<div
				className={`workspace-resize-preview ${resizeLimitReached ? "workspace-resize-preview--limit" : ""}`}
				aria-hidden="true"
				style={{ "--inno-workspace-preview-width": `${resizePreviewWidth}px` } as React.CSSProperties}
			/>,
			document.body,
		)
		: null;
	useEffect(() => () => {
		if (dndManager.getMonitor().isDragging()) dndManager.getActions().endDrag();
	}, [dndManager]);

	return (
		<aside
			ref={panelRef}
			id="workspace-preview"
			data-state={collapsed ? "closed" : "open"}
			aria-hidden={collapsed || conversationActive || undefined}
			inert={collapsed || conversationActive || undefined}
			className={`workspace-panel inno-workspace-scope ${merged ? "workspace-panel--merged" : collapsed ? "" : "inno-desktop-panel-surface"} relative flex h-full min-h-0 min-w-0 flex-col ${resizePreviewWidth !== null ? "workspace-resize-preview-active" : ""} ${collapsed ? "overflow-visible border-l-0 bg-transparent" : "overflow-hidden border-l border-[var(--inno-border)] bg-[var(--inno-workspace-bg)]"}`}
		>
			{resizePreviewPortal}
			{mode === "half" || mode === "quarter" ? (
				<Tooltip label={`${t("workspace.resize")} (${resolvedWidth}px)`} side="right" align="start" sideOffset={3} contentClassName="workspace-resize-tooltip">
					<button
						className="workspace-resize-handle"
						role="separator"
						aria-orientation="vertical"
						aria-valuenow={resolvedWidth}
						aria-valuemin={mode === "quarter" ? WORKSPACE_QUARTER_MIN_WIDTH : WORKSPACE_MIN_WIDTH}
						aria-valuemax={getMaximumWorkspaceWidth(window.innerWidth, appStore.sidebarCollapsed, mode)}
						aria-label={t("workspace.resize") ?? ""}
						onPointerDown={startResize}
						onKeyDown={(event) => {
							const step = event.shiftKey ? 32 : 8;
							if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
							event.preventDefault();
							const next = resolvedWidth + (event.key === "ArrowLeft" ? step : -step);
							onWidthChange(clampResizeWidth(next, mode, getMaximumWorkspaceWidth(window.innerWidth, appStore.sidebarCollapsed, mode)));
						}}
					/>
				</Tooltip>
			) : null}

			{!merged ? (
				<div hidden={collapsed} className="inno-workspace-header inno-workspace-panel-header flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--inno-border)] bg-[var(--inno-workspace-bg)] px-3.5">
					<WorkspaceContentErrorBoundary resetKey={`tabs:${errorBoundaryResetKey}`} onRetry={retryContent} t={t} inline>
						<WorkspacePreviewTabs resizing={isResizing} />
					</WorkspaceContentErrorBoundary>
					<div className="inno-workspace-header-actions">
						<IconButton
							size="sm"
							className={`inno-workspace-header-button inno-workspace-header-expand-button ${mode === "full" ? "is-active" : ""}`}
							title={mode === "full" ? (t("workspace.half") ?? "") : (t("workspace.full") ?? "")}
							aria-label={mode === "full" ? (t("workspace.half") ?? "") : (t("workspace.full") ?? "")}
							aria-pressed={mode === "full"}
							onClick={() => onModeChange(mode === "full" ? "half" : "full")}
						>
							{mode === "full" ? <Minimize2 size={15} strokeWidth={1.8} /> : <Maximize2 size={15} strokeWidth={1.8} />}
						</IconButton>
					</div>
				</div>
			) : null}

			<TabPanel
				id={`${WORKSPACE_PREVIEW_TABS_ID}-panel`}
				labelledBy={activePreview ? getTabTriggerId(WORKSPACE_PREVIEW_TABS_ID, activePreview) : undefined}
				aria-label={activePreview ? undefined : t("files.previewTabs")}
				aria-hidden={conversationVisible || undefined}
				inert={conversationVisible || undefined}
				className="min-h-0 flex-1 overflow-hidden bg-[var(--inno-workspace-bg)]"
			>
				{shouldMountContent ? (
					<WorkspaceContentErrorBoundary resetKey={errorBoundaryResetKey} onRetry={retryContent} t={t}>
						<Suspense fallback={<WorkspaceContentFallback />}>
							<WorkspaceBrowserContent retryKey={contentRetryKey} onPreviewFile={onPreviewFile} dndManager={dndManager} showFileTree={showFileTree} />
						</Suspense>
					</WorkspaceContentErrorBoundary>
				) : null}
			</TabPanel>
		</aside>
	);
}

export const WorkspacePanel = memo(function WorkspacePanel(props: WorkspacePanelProps) {
	return <WorkspacePanelContent {...props} />;
});
