import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { memo, useEffect, useRef, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { FileCode2, FileText, FolderOpen, Image, List, LoaderCircle, MessageSquare, Plus, Search, Sparkles, X } from "lucide-react";
import { workspaceStore, WORKSPACE_CONVERSATION_TAB, isStartTab, isStartTabKey, previewTabKey } from "../stores/workspace-store.js";
import { workspacesStore } from "../stores/workspaces-store.js";
import { appStore } from "../stores/app-store.js";
import { sessionsStore } from "../stores/sessions-store.js";
import { chatStore } from "../stores/chat-store.js";
import { getConversationTitle } from "./chat/conversation-title.js";
import { isLiveLayoutResizing, useStoreSnapshot } from "./hooks.js";
import { ContextMenu, IconButton, Tabs, focusWithoutTooltip, getTabTriggerId, type ContextMenuItem, useUITransition } from "./ui/index.js";

export const WORKSPACE_PREVIEW_TABS_ID = "workspace-previews";
export const STREAMING_PREVIEW_TAB = "__generated-preview__";

function pickNeighborTabKey(orderedKeys: readonly string[], closingKey: string): string | null {
	const index = orderedKeys.indexOf(closingKey);
	if (index < 0) return null;
	return orderedKeys[index + 1] ?? orderedKeys[index - 1] ?? null;
}

function activateTabKey(key: string): boolean {
	const tab = workspaceStore.previewTabs.find((item) => previewTabKey(item) === key);
	if (!tab) return false;
	workspaceStore.activatePreview(key);
	return true;
}

/** Reconcile the two portable surfaces after a file/start/stream tab closes. */
export function reconcileWorkspaceTabs(preferredNextKey?: string | null): void {
	workspaceStore.syncTabOrder(workspaceStore.previewTabs.map(previewTabKey));
	if (preferredNextKey && activateTabKey(preferredNextKey)) return;
	if (workspaceStore.previewTabs.length > 0 || workspaceStore.streamingPreview) {
		if (workspaceStore.activeSurface !== "conversation") {
			workspaceStore.setActiveSurface("preview");
		}
		return;
	}
	workspaceStore.setActiveSurface("preview");
	appStore.setWorkspaceMode("collapsed");
}

export const WorkspacePreviewTabs = memo(function WorkspacePreviewTabs({ resizing = false }: { resizing?: boolean }) {
	const { t } = useTranslation();
	const transition = useUITransition("layout");
	const reducedMotion = useReducedMotion();
	const root = useRef<HTMLDivElement>(null);
	const verticalTriggerRef = useRef<HTMLButtonElement>(null);
	const verticalPopoverRef = useRef<HTMLDivElement>(null);
	const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; path: string } | null>(null);
	const [verticalOpen, setVerticalOpen] = useState(false);
	const [verticalQuery, setVerticalQuery] = useState("");
	const [popoverPos, setPopoverPos] = useState<{ top: number; left: number }>({ top: 44, left: 12 });
	const [scrollFade, setScrollFade] = useState<{ left: boolean; right: boolean }>({ left: false, right: false });
	const state = useStoreSnapshot(workspaceStore, () => ({
		tabs: workspaceStore.previewTabs,
		active: workspaceStore.activePreviewPath,
		stream: workspaceStore.streamingPreview,
		surface: workspaceStore.activeSurface,
	}));
	const mode = useStoreSnapshot(appStore, () => appStore.workspaceMode);
	const workspaces = useStoreSnapshot(workspacesStore, () => workspacesStore.workspaces);
	const session = useStoreSnapshot(sessionsStore, () => ({
		id: sessionsStore.currentSessionId,
		welcome: sessionsStore.isWelcomeView,
		meta: sessionsStore.sessions.find((item) => item.id === sessionsStore.currentSessionId),
		opening: sessionsStore.openingSessionId,
	}));
	const messages = useStoreSnapshot(chatStore, () => chatStore.messages);
	const hasConversation = Boolean(session.id) && !session.welcome;
	const conversationTab = mode === "full" && hasConversation;
	const orderedTabKeys = workspaceStore.syncTabOrder(state.tabs.map(previewTabKey));
	const title = getConversationTitle(messages, session.meta?.name, session.meta?.hasTopic === true || session.opening === session.id, t("nav.newChat"));
	const value = conversationTab && state.surface === "conversation"
		? WORKSPACE_CONVERSATION_TAB
		: state.stream
			? STREAMING_PREVIEW_TAB
			: state.active ?? "";

	useEffect(() => {
		if (state.surface === "conversation" && (mode !== "full" || !hasConversation)) {
			workspaceStore.setActiveSurface("preview");
		}
	}, [mode, hasConversation, state.surface]);
	useEffect(() => {
		if (resizing || isLiveLayoutResizing()) return;
		if (typeof document !== "undefined" && document.querySelector(".app-layout[data-window-expanding]")) return;
		const strip = root.current?.querySelector<HTMLElement>(".inno-workspace-tabs-strip");
		const activeEl = strip?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
		activeEl?.scrollIntoView?.({ block: "nearest", inline: "center", behavior: reducedMotion ? "auto" : "smooth" });
	}, [value, orderedTabKeys.length, reducedMotion, resizing]);
	useEffect(() => {
		const strip = root.current?.querySelector<HTMLElement>(".inno-workspace-tabs-strip");
		if (!strip) return;
		let settleTimer = 0;
		let frame = 0;
		const updateFade = () => {
			const left = strip.scrollLeft > 2;
			const right = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 2;
			setScrollFade((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
		};
		const scheduleFade = () => {
			if (settleTimer) {
				window.clearTimeout(settleTimer);
				settleTimer = 0;
			}
			if (isLiveLayoutResizing() || strip.closest(".app-layout[data-window-expanding]")) {
				if (frame) {
					cancelAnimationFrame(frame);
					frame = 0;
				}
				settleTimer = window.setTimeout(() => { settleTimer = 0; updateFade(); }, 150);
				return;
			}
			if (frame) return;
			frame = requestAnimationFrame(() => { frame = 0; updateFade(); });
		};
		const onWheel = (event: WheelEvent) => {
			if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
			if (strip.scrollWidth <= strip.clientWidth) return;
			event.preventDefault();
			strip.scrollLeft += event.deltaY;
			updateFade();
		};
		updateFade();
		strip.addEventListener("scroll", scheduleFade, { passive: true });
		strip.addEventListener("wheel", onWheel, { passive: false });
		let resizeObserver: ResizeObserver | null = null;
		if (typeof ResizeObserver === "function") {
			resizeObserver = new ResizeObserver(scheduleFade);
			resizeObserver.observe(strip);
		} else {
			window.addEventListener("resize", scheduleFade);
		}
		return () => {
			if (frame) cancelAnimationFrame(frame);
			if (settleTimer) window.clearTimeout(settleTimer);
			strip.removeEventListener("scroll", scheduleFade);
			strip.removeEventListener("wheel", onWheel);
			resizeObserver?.disconnect();
			window.removeEventListener("resize", scheduleFade);
		};
	}, [orderedTabKeys.length, state.stream, value]);
	useEffect(() => {
		if (!verticalOpen) return;
		const updatePosition = () => {
			const rect = verticalTriggerRef.current?.getBoundingClientRect();
			if (!rect) return;
			const maxLeft = Math.max(8, window.innerWidth - 280);
			setPopoverPos({ top: Math.round(rect.bottom + 6), left: Math.min(Math.round(rect.left), maxLeft) });
		};
		updatePosition();
		const onPointerDown = (event: globalThis.MouseEvent) => {
			const target = event.target as Node | null;
			if (!target) return;
			if (verticalPopoverRef.current?.contains(target) || verticalTriggerRef.current?.contains(target)) return;
			setVerticalOpen(false);
		};
		const onKeyDown = (event: globalThis.KeyboardEvent) => {
			if (event.key === "Escape") {
				setVerticalOpen(false);
				verticalTriggerRef.current?.focus();
			}
		};
		window.addEventListener("resize", updatePosition);
		document.addEventListener("mousedown", onPointerDown);
		document.addEventListener("keydown", onKeyDown);
		return () => {
			window.removeEventListener("resize", updatePosition);
			document.removeEventListener("mousedown", onPointerDown);
			document.removeEventListener("keydown", onKeyDown);
		};
	}, [verticalOpen]);

	const restoreFocusAfterClose = () => {
		requestAnimationFrame(() => {
			const next = appStore.workspaceMode === "full" && hasConversation && workspaceStore.activeSurface === "conversation"
				? WORKSPACE_CONVERSATION_TAB
				: workspaceStore.streamingPreview
					? STREAMING_PREVIEW_TAB
					: workspaceStore.activePreviewPath;
			focusWithoutTooltip(next
				? document.getElementById(getTabTriggerId(WORKSPACE_PREVIEW_TABS_ID, next))
				: document.querySelector<HTMLElement>(".inno-window-chrome-workspace-button"));
		});
	};
	const closeStream = () => {
		workspaceStore.clearStreamingPreview();
		reconcileWorkspaceTabs();
		restoreFocusAfterClose();
	};
	const selectTabValue = (path: string) => {
		if (path === WORKSPACE_CONVERSATION_TAB) { workspaceStore.setActiveSurface("conversation"); return; }
		if (path === STREAMING_PREVIEW_TAB) { workspaceStore.setActiveSurface("preview"); return; }
		if (isStartTabKey(path)) { workspaceStore.activatePreview(path); return; }
		const tab = workspaceStore.previewTabs.find((item) => previewTabKey(item) === path);
		if (tab?.file) workspaceStore.activatePreview(path);
		else if (tab) void workspaceStore.selectFile(tab.path, undefined, tab.workspaceId ?? null);
	};
	const confirmCloseDirtyTabs = (keys: readonly string[]): boolean => {
		const hasDirty = workspaceStore.previewTabs.some((tab) =>
			keys.includes(previewTabKey(tab)) && tab.isEditing && tab.editBuffer !== (tab.file?.content ?? ""),
		);
		if (!hasDirty || typeof window === "undefined" || typeof window.confirm !== "function") return true;
		return window.confirm(t("workspace.discardUnsavedChanges", "当前文件有未保存的修改，确定放弃并关闭吗？"));
	};
	const close = (path: string) => {
		if (!confirmCloseDirtyTabs([path])) return;
		const neighborKey = value === path ? pickNeighborTabKey(orderedTabKeys, path) : null;
		workspaceStore.closePreview(path);
		if (workspaceStore.previewTabs.some((tab) => previewTabKey(tab) === path)) return;
		reconcileWorkspaceTabs(neighborKey);
		restoreFocusAfterClose();
	};
	const closeTabKeys = (keys: readonly string[], anchorKey?: string) => {
		if (keys.length === 0) return;
		if (!confirmCloseDirtyTabs(keys)) return;
		const activeWasClosed = keys.includes(value);
		for (const key of keys) workspaceStore.closePreview(key);
		if (anchorKey && activeWasClosed) activateTabKey(anchorKey);
		reconcileWorkspaceTabs(anchorKey && activeWasClosed ? anchorKey : null);
		restoreFocusAfterClose();
	};
	const openMenu = (event: MouseEvent, path: string) => {
		event.preventDefault();
		event.stopPropagation();
		setCtxMenu({ x: event.clientX, y: event.clientY, path });
	};
	const menuItems = (): ContextMenuItem[] => {
		if (!ctxMenu) return [];
		const items: ContextMenuItem[] = [];
		if (ctxMenu.path === STREAMING_PREVIEW_TAB) {
			items.push({ label: t("files.closePreview", { name: state.stream?.title ?? "" }), onSelect: closeStream });
		} else {
			const index = orderedTabKeys.indexOf(ctxMenu.path);
			if (index < 0) return [];
			const tab = state.tabs.find((item) => previewTabKey(item) === ctxMenu.path);
			if (!tab) return [];
			items.push({ label: t("files.closePreview", { name: isStartTab(tab) ? t("workspaceStart.tab", "起始页") : tab.name }), onSelect: () => close(ctxMenu.path) });
			if (orderedTabKeys.length > 1) items.push({
				label: t("files.closeOtherTabs"),
				onSelect: () => closeTabKeys(orderedTabKeys.filter((key) => key !== ctxMenu.path), ctxMenu.path),
			});
			if (index < orderedTabKeys.length - 1) items.push({
				label: t("files.closeTabsToRight"),
				onSelect: () => closeTabKeys(orderedTabKeys.slice(index + 1), ctxMenu.path),
			});
		}
		if (orderedTabKeys.length > 0) items.push({ label: t("files.closeAllTabs"), onSelect: () => closeTabKeys(orderedTabKeys) });
		return items;
	};

	const previewTabsByKey = new Map(state.tabs.map((tab) => [previewTabKey(tab), tab] as const));
	const orderedTabItems = orderedTabKeys.flatMap((key) => {
		const previewTab = previewTabsByKey.get(key);
		if (!previewTab) return [];
		const isStart = isStartTab(previewTab);
		const name = isStart ? t("workspaceStart.tab", "起始页") : previewTab.name;
		const Icon = previewTab.isLoading ? LoaderCircle : /\.(png|jpe?g|gif|webp|svg)$/i.test(previewTab.name) ? Image : /\.(tsx?|jsx?|py|json|css|sh|yaml|sql)$/i.test(previewTab.name) ? FileCode2 : FileText;
		const dirty = previewTab.isEditing && previewTab.editBuffer !== (previewTab.file?.content ?? "");
		const workspaceName = workspaces.find((workspace) => workspace.id === previewTab.workspaceId)?.name ?? t("workspace.tempWorkspaceLabel");
		const duplicateName = state.tabs.some((other) => other !== previewTab && other.name === previewTab.name);
		return [{
			value: key,
			ariaLabel: duplicateName ? `${name} · ${workspaceName}` : name,
			title: isStart ? name : `${workspaceName} / ${previewTab.path}`,
			label: <>{isStart ? <FolderOpen size={14} strokeWidth={1.75} /> : <Icon size={14} strokeWidth={1.75} className={previewTab.isLoading ? "animate-spin" : ""} />}<span className="truncate">{name}</span>{dirty ? <span className="inno-workspace-tab-dirty" aria-label={t("files.unsavedChanges")}>•</span> : null}</>,
			close: { label: t("files.closePreview", { name }), onClose: () => close(key) },
			onContextMenu: (event: MouseEvent) => openMenu(event, key),
		}];
	});
	const normalizedQuery = verticalQuery.trim().toLowerCase();
	const filteredFileTabs = state.tabs.filter((tab) => {
		if (!normalizedQuery) return true;
		const name = isStartTab(tab) ? t("workspaceStart.tab", "起始页") : tab.name;
		return name.toLowerCase().includes(normalizedQuery) || tab.path.toLowerCase().includes(normalizedQuery);
	});
	const filteredStreamVisible = Boolean(state.stream) && (!normalizedQuery || state.stream!.title.toLowerCase().includes(normalizedQuery));
	const totalOpenTabs = orderedTabKeys.length + (state.stream ? 1 : 0);

	return (
		<div className="inno-workspace-tabs" ref={root}>
			<IconButton
				ref={verticalTriggerRef}
				size="xs"
				className={`inno-workspace-vertical-trigger shrink-0 ${verticalOpen ? "is-open" : ""}`}
				title={t("workspaceTabs.expandAll", "展开所有标签页")}
				aria-label={t("workspaceTabs.expandAll", "展开所有标签页")}
				aria-expanded={verticalOpen}
				aria-haspopup="dialog"
				onClick={() => setVerticalOpen((prev) => !prev)}
			>
				<List size={15} strokeWidth={1.8} />
			</IconButton>
			<Tabs
				className={`inno-workspace-tabs-strip${scrollFade.left ? " has-fade-left" : ""}${scrollFade.right ? " has-fade-right" : ""}`}
				id={WORKSPACE_PREVIEW_TABS_ID}
				ariaLabel={t("files.previewTabs")}
				variant="browser"
				value={value}
				onValueChange={selectTabValue}
				items={[
					...(conversationTab ? [{
						value: WORKSPACE_CONVERSATION_TAB,
						ariaLabel: title,
						title: `${t("nav.chat")} · ${title}`,
						label: <><MessageSquare size={14} strokeWidth={1.75} /><motion.span layout={resizing ? false : "position"} layoutId={resizing ? undefined : "inno-conversation-title"} layoutDependency={mode} transition={transition} className="truncate">{title}</motion.span></>,
						panelId: "workspace-conversation-panel",
						className: "inno-workspace-conversation-tab",
					}] : []),
					...orderedTabItems,
					...(state.stream ? [{ value: STREAMING_PREVIEW_TAB, ariaLabel: state.stream.title, label: <><Sparkles size={14} strokeWidth={1.75} /><span className="truncate">{state.stream.title}</span></>, close: { label: t("files.closePreview", { name: state.stream.title }), onClose: closeStream }, onContextMenu: (event: MouseEvent) => openMenu(event, STREAMING_PREVIEW_TAB) }] : []),
				]}
			/>
			<IconButton size="xs" className="shrink-0" title={t("workspaceStart.open")} aria-label={t("workspaceStart.open")} onClick={() => workspaceStore.newStartPage()}><Plus size={15} strokeWidth={1.8} /></IconButton>
			{typeof document !== "undefined" ? createPortal(
				<AnimatePresence>
					{verticalOpen ? (
						<motion.div
							ref={verticalPopoverRef}
							role="dialog"
							aria-label={t("workspaceTabs.openTabs", "打开的标签页")}
							className="inno-workspace-vertical-popover"
							style={{ top: popoverPos.top, left: popoverPos.left }}
							initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: -6, scale: 0.98 }}
							animate={{ opacity: 1, y: 0, scale: 1 }}
							exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
							transition={{ duration: reducedMotion ? 0 : 0.16, ease: [0.2, 0, 0, 1] }}
						>
							<div className="inno-workspace-vertical-search">
								<Search size={13} strokeWidth={1.8} className="shrink-0 text-[var(--inno-text-subtle)]" aria-hidden="true" />
								<input
									type="text"
									className="inno-workspace-vertical-search-input"
									value={verticalQuery}
									onChange={(event) => setVerticalQuery(event.target.value)}
									placeholder={t("workspaceTabs.searchPlaceholder", "搜索打开的标签页…")}
									aria-label={t("workspaceTabs.filterLabel", "筛选标签")}
								/>
								<span className="inno-workspace-vertical-count">{totalOpenTabs}</span>
							</div>
							<div className="inno-workspace-vertical-list">
								{filteredFileTabs.length > 0 || filteredStreamVisible ? (
									<div className="inno-workspace-vertical-group">
										<div className="inno-workspace-vertical-group-label">{t("workspaceTabs.filesAndPages", "文件与页面")}</div>
										{filteredFileTabs.map((tab) => {
											const isStart = isStartTab(tab);
											const name = isStart ? t("workspaceStart.tab", "起始页") : tab.name;
											const Icon = tab.isLoading ? LoaderCircle : /\.(png|jpe?g|gif|webp|svg)$/i.test(tab.name) ? Image : /\.(tsx?|jsx?|py|json|css|sh|yaml|sql)$/i.test(tab.name) ? FileCode2 : FileText;
											const key = previewTabKey(tab);
											return (
												<div
													key={key}
													role="button"
													tabIndex={0}
													className={`inno-workspace-vertical-item ${value === key ? "is-active" : ""}`}
													onClick={() => { selectTabValue(key); setVerticalOpen(false); }}
													onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); selectTabValue(key); setVerticalOpen(false); } }}
												>
													{isStart ? <FolderOpen size={14} strokeWidth={1.75} className="shrink-0 text-[var(--inno-text-subtle)]" /> : <Icon size={14} strokeWidth={1.75} className={`shrink-0 text-[var(--inno-text-subtle)] ${tab.isLoading ? "animate-spin" : ""}`} />}
													<span className="min-w-0 flex-1 truncate">{name}</span>
													<button type="button" className="inno-workspace-vertical-close" aria-label={t("files.closePreview", { name })} onClick={(event) => { event.stopPropagation(); close(key); }}><X size={12} /></button>
												</div>
											);
										})}
										{filteredStreamVisible && state.stream ? (
											<div
												role="button"
												tabIndex={0}
												className={`inno-workspace-vertical-item ${value === STREAMING_PREVIEW_TAB ? "is-active" : ""}`}
												onClick={() => { selectTabValue(STREAMING_PREVIEW_TAB); setVerticalOpen(false); }}
												onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); selectTabValue(STREAMING_PREVIEW_TAB); setVerticalOpen(false); } }}
											>
												<Sparkles size={14} strokeWidth={1.75} className="shrink-0 text-[var(--inno-text-subtle)]" />
												<span className="min-w-0 flex-1 truncate">{state.stream.title}</span>
												<button type="button" className="inno-workspace-vertical-close" aria-label={t("files.closePreview", { name: state.stream.title })} onClick={(event) => { event.stopPropagation(); closeStream(); }}><X size={12} /></button>
											</div>
										) : null}
									</div>
								) : null}
								{filteredFileTabs.length === 0 && !filteredStreamVisible ? <div className="py-6 text-center text-xs text-[var(--inno-text-subtle)]">{t("workspaceTabs.noMatchingTabs", "没有匹配的标签页")}</div> : null}
							</div>
							<div className="inno-workspace-vertical-footer">
								<button type="button" className="inno-workspace-vertical-action" onClick={() => { workspaceStore.newStartPage(); setVerticalOpen(false); }}>
									<Plus size={13} strokeWidth={1.8} />
									<span>{t("workspaceTabs.newStartPage", "新建起始页")}</span>
								</button>
							</div>
						</motion.div>
					) : null}
				</AnimatePresence>,
				document.body,
			) : null}
			{ctxMenu && <ContextMenu x={ctxMenu.x} y={ctxMenu.y} items={menuItems()} onClose={() => setCtxMenu(null)} />}
		</div>
	);
});
