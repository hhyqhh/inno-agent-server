import { Feedback } from "@dnd-kit/dom";
import { DragDropProvider, useDragDropMonitor, useDraggable } from "@dnd-kit/react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle, MessageCircleQuestion, Minimize2, Plus, RotateCcw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { appStore } from "../stores/app-store.js";
import { btwStore } from "../stores/btw-store.js";
import { chatStore } from "../stores/chat-store.js";
import { sessionsStore } from "../stores/sessions-store.js";
import { workspaceStore } from "../stores/workspace-store.js";
import { useStoreSnapshot } from "./hooks.js";
import { Button, ConfirmCard, Dialog, getTabTriggerId, IconButton, PromptButton, pushNotice, TabPanel, Tabs } from "./ui/index.js";
import { panelDragSensors } from "./ui/PanelDrag.js";
import { getSession } from "../api/sessions.js";
import {
	constrainBtwGeometry,
	defaultBtwGeometry,
	moveBtwGeometry,
	resizeBtwGeometry,
	type BtwResizeEdge,
	type BtwViewportSize,
} from "../utils/btw-window.js";
import type { BtwExchange, BtwTabState, BtwWindowGeometry } from "../types/btw.js";
import { BtwComposer } from "./btw/BtwComposer.js";
import { BtwExchangeItem } from "./btw/BtwExchangeItem.js";

const floatingPanelFeedback = Feedback.configure({ feedback: "none" });

interface GeometryInteractionState {
	pointerId: number;
	startX: number;
	startY: number;
	geometry: BtwWindowGeometry;
	latestGeometry: BtwWindowGeometry;
}

interface DragState {
	sessionId: string;
	geometry: BtwWindowGeometry;
	latestGeometry: BtwWindowGeometry;
}

interface ResizeState extends GeometryInteractionState {
	edge: BtwResizeEdge;
}

const RESIZE_HANDLES: Array<{ edge: BtwResizeEdge; className: string }> = [
	{ edge: "n", className: "inno-btw-resize-handle-n" },
	{ edge: "ne", className: "inno-btw-resize-handle-ne" },
	{ edge: "e", className: "inno-btw-resize-handle-e" },
	{ edge: "se", className: "inno-btw-resize-handle-se" },
	{ edge: "s", className: "inno-btw-resize-handle-s" },
	{ edge: "sw", className: "inno-btw-resize-handle-sw" },
	{ edge: "w", className: "inno-btw-resize-handle-w" },
	{ edge: "nw", className: "inno-btw-resize-handle-nw" },
];

/**
 * A floating side-question window. Its contents are deliberately rendered
 * outside the main composer flow so opening, focusing, dragging, and resizing
 * never move the primary conversation input.
 */
export function BtwPanel() {
	return (
		<DragDropProvider sensors={panelDragSensors}
			plugins={(defaults) => defaults.map((plugin) => plugin === Feedback ? floatingPanelFeedback : plugin)}>
			<BtwPanelContent />
		</DragDropProvider>
	);
}

function BtwPanelContent() {
	const { t } = useTranslation();
	const mainSession = useStoreSnapshot(sessionsStore, () => ({
		id: sessionsStore.currentSessionId,
		welcome: sessionsStore.isWelcomeView,
	}));
	const sessionId = mainSession.id;
	const hasRealSession = Boolean(sessionId) && !mainSession.welcome;
	const btw = useStoreSnapshot(btwStore, () => {
		const session = btwStore.sessionFor(sessionsStore.currentSessionId);
		const activeTab = btwStore.activeTabFor(sessionsStore.currentSessionId);
		const boundToCurrent = btwStore.activeSessionId === sessionsStore.currentSessionId;
		return {
			visible: btwStore.isVisible && boundToCurrent,
			// Initial state load failed: show a recovery card instead of tabs so a
			// fabricated empty state can never overwrite the persisted history.
			loadError: boundToCurrent && btwStore.panelOpen && !btwStore.minimized
				? btwStore.hydrationErrorFor(sessionsStore.currentSessionId)
				: null,
			tabs: session.tabs,
			activeTab,
			geometry: btwStore.windowGeometry,
			windowInitialized: btwStore.windowInitialized,
		};
	});
	const [bringingBackId, setBringingBackId] = useState<string | null>(null);
	const [savingNoteId, setSavingNoteId] = useState<string | null>(null);
	const [copiedKey, setCopiedKey] = useState<string | null>(null);
	const copyResetTimerRef = useRef<number | null>(null);
	const [confirmingTabId, setConfirmingTabId] = useState<string | null>(null);
	const windowRef = useRef<HTMLDivElement | null>(null);
	const inputRef = useRef<HTMLTextAreaElement | null>(null);
	const listRef = useRef<HTMLDivElement | null>(null);
	const tabStripRef = useRef<HTMLDivElement | null>(null);
	const focusTabsAfterCloseRef = useRef(false);
	const confirmCancelRef = useRef<HTMLButtonElement | null>(null);
	const confirmDeleteRef = useRef<HTMLButtonElement | null>(null);
	const focusBeforeConfirmRef = useRef<HTMLElement | null>(null);
	const dragRef = useRef<DragState | null>(null);
	const resizeRef = useRef<ResizeState | null>(null);
	const visualGeometryRef = useRef<BtwWindowGeometry | null>(null);
	const geometryFrameRef = useRef<number | null>(null);
	const nearBottomRef = useRef(true);
	const { handleRef, ref: draggableRef } = useDraggable({
		id: "btw-panel",
		disabled: !btw.visible || Boolean(confirmingTabId),
	});
	const setWindowElement = useCallback((element: HTMLDivElement | null) => {
		windowRef.current = element;
		draggableRef(element);
	}, [draggableRef]);

	useEffect(() => () => {
		if (copyResetTimerRef.current !== null && typeof window !== "undefined") {
			window.clearTimeout(copyResetTimerRef.current);
		}
	}, []);

	const copyText = async (key: string, text: string) => {
		if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) return;
		try {
			await navigator.clipboard.writeText(text);
			setCopiedKey(key);
			if (copyResetTimerRef.current !== null) window.clearTimeout(copyResetTimerRef.current);
			copyResetTimerRef.current = window.setTimeout(() => {
				copyResetTimerRef.current = null;
				setCopiedKey(null);
			}, 1600);
		} catch {
			// Clipboard access can be denied by the browser; leave the action quiet.
		}
	};

	useEffect(() => () => {
		dragRef.current = null;
		resizeRef.current = null;
		if (geometryFrameRef.current !== null && typeof window !== "undefined") {
			window.cancelAnimationFrame(geometryFrameRef.current);
		}
		geometryFrameRef.current = null;
	}, []);

	useEffect(() => {
		if (sessionId) void btwStore.setMainSession(sessionId);
	}, [sessionId]);

	const getViewport = (): BtwViewportSize | null => {
		const layer = windowRef.current?.parentElement;
		if (!layer) return null;
		return {
			width: layer.clientWidth,
			height: layer.clientHeight,
			composerClearance: 88,
		};
	};

	const getInteractionGeometry = (): BtwWindowGeometry | null => {
		const source = visualGeometryRef.current ?? btwStore.windowGeometry;
		const viewport = getViewport();
		return viewport ? constrainBtwGeometry(source, viewport) : null;
	};

	// Pointer events can arrive much faster than React can reconcile a panel
	// containing markdown. Keep drag/resize frames local to the DOM and commit
	// one geometry update when the pointer is released.
	const applyVisualGeometry = (geometry: BtwWindowGeometry) => {
		const element = windowRef.current;
		if (!element) return;
		element.style.left = `${geometry.x}px`;
		element.style.top = `${geometry.y}px`;
		element.style.width = `${geometry.width}px`;
		element.style.height = `${geometry.height}px`;
	};

	const cancelGeometryFrame = () => {
		if (geometryFrameRef.current === null) return;
		if (typeof window !== "undefined" && typeof window.cancelAnimationFrame === "function") {
			window.cancelAnimationFrame(geometryFrameRef.current);
		}
		geometryFrameRef.current = null;
	};

	const scheduleVisualGeometry = (geometry: BtwWindowGeometry) => {
		visualGeometryRef.current = { ...geometry };
		if (geometryFrameRef.current !== null) return;
		if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
			applyVisualGeometry(geometry);
			return;
		}
		geometryFrameRef.current = window.requestAnimationFrame(() => {
			geometryFrameRef.current = null;
			if (visualGeometryRef.current) applyVisualGeometry(visualGeometryRef.current);
		});
	};

	const commitVisualGeometry = (geometry: BtwWindowGeometry) => {
		cancelGeometryFrame();
		visualGeometryRef.current = { ...geometry };
		applyVisualGeometry(geometry);
		btwStore.setWindowGeometry(geometry);
		visualGeometryRef.current = null;
	};

	useLayoutEffect(() => {
		if (!btw.visible) return;
		const layer = windowRef.current?.parentElement;
		if (!layer) return;
		const updateGeometry = () => {
			const viewport = getViewport();
			if (!viewport) return;
			const next = btw.windowInitialized
				? constrainBtwGeometry(btw.geometry, viewport)
				: defaultBtwGeometry(viewport);
			const current = btwStore.windowGeometry;
			if (
				current.x !== next.x || current.y !== next.y ||
				current.width !== next.width || current.height !== next.height
			) {
				btwStore.setWindowGeometry(next);
			}
		};
		updateGeometry();
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(updateGeometry);
		observer.observe(layer);
		return () => observer.disconnect();
	}, [btw.visible, btw.geometry, btw.windowInitialized]);

	useLayoutEffect(() => {
		if (!btw.visible || !btw.activeTab) return;
		if (!tabStripRef.current?.contains(document.activeElement)) {
			inputRef.current?.focus({ preventScroll: true });
		}
		const list = listRef.current;
		if (list) {
			list.scrollTop = btw.activeTab.scrollTop;
			nearBottomRef.current = list.scrollHeight - list.scrollTop - list.clientHeight < 48;
		}
	}, [btw.visible, btw.activeTab?.id]);

	useEffect(() => {
		const list = listRef.current;
		if (!list || !btw.activeTab || !nearBottomRef.current) return;
		list.scrollTop = list.scrollHeight;
		btwStore.setScrollTop(sessionId ?? "", btw.activeTab.id, list.scrollTop);
	}, [
		btw.activeTab?.id,
		btw.activeTab?.exchanges.length,
		btw.activeTab?.exchanges.at(-1)?.answer,
	]);

	// Keep the active tab fully visible in the strip: creating or switching to
	// a tab beyond the scroll edge must not clip its label and close button.
	useLayoutEffect(() => {
		if (!btw.activeTab) {
			if (focusTabsAfterCloseRef.current) {
				document.querySelector<HTMLButtonElement>("[data-inno-btw-trigger]")?.focus({ preventScroll: true });
			}
			focusTabsAfterCloseRef.current = false;
			return;
		}
		const activeTrigger = tabStripRef.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]');
		activeTrigger?.scrollIntoView({ block: "nearest", inline: "nearest" });
		if (focusTabsAfterCloseRef.current) {
			activeTrigger?.focus({ preventScroll: true });
			focusTabsAfterCloseRef.current = false;
		}
	}, [btw.activeTab?.id, btw.tabs.length]);

	// Delete confirmation focus management: focus "Cancel" on open, keep Tab
	// cycling inside the dialog, Esc cancels, and focus returns to the trigger
	// on close.
	const confirmingTab = confirmingTabId ? btw.tabs.find((tab) => tab.id === confirmingTabId) : null;
	useEffect(() => {
		if (!confirmingTabId) return;
		focusBeforeConfirmRef.current = document.activeElement as HTMLElement | null;
		confirmCancelRef.current?.focus();
		return () => {
			focusBeforeConfirmRef.current?.focus?.();
			focusBeforeConfirmRef.current = null;
		};
	}, [confirmingTabId]);

	useDragDropMonitor({
		onBeforeDragStart(event) {
			if (resizeRef.current || !getInteractionGeometry()) event.preventDefault();
		},
		onDragStart() {
			const geometry = getInteractionGeometry();
			if (sessionId && geometry) dragRef.current = { sessionId, geometry, latestGeometry: geometry };
		},
		onDragMove({ operation: { position }, to, by }) {
			const drag = dragRef.current;
			const viewport = getViewport();
			if (!drag || !viewport) return;
			// The move event arrives before dnd-kit updates its position. The panel
			// uses its own viewport bounds, so it doesn't enable dnd-kit's transform.
			const x = to?.x ?? position.current.x + (by?.x ?? 0);
			const y = to?.y ?? position.current.y + (by?.y ?? 0);
			drag.latestGeometry = moveBtwGeometry(drag.geometry, x - position.initial.x, y - position.initial.y, viewport);
			scheduleVisualGeometry(drag.latestGeometry);
		},
		onDragEnd({ canceled }) {
			const drag = dragRef.current;
			dragRef.current = null;
			if (!drag) return;
			if (canceled || drag.sessionId !== sessionId || !btw.visible) {
				cancelGeometryFrame();
				visualGeometryRef.current = null;
				applyVisualGeometry(btwStore.windowGeometry);
				return;
			}
			commitVisualGeometry(drag.latestGeometry);
			btwStore.flushPersistence(drag.sessionId);
		},
	});

	if (!sessionId || (!btw.visible && !btw.loadError)) return null;

	const activeTab = btw.activeTab;
	const pending = activeTab ? activeTab.exchanges.some((exchange) => exchange.status === "pending") : false;

	const send = () => {
		if (!activeTab) return;
		const question = activeTab.draft.trim();
		if (!question || pending) return;
		void btwStore.ask(sessionId, activeTab.id, question);
	};

	const saveExchangeAsNote = async (exchange: BtwExchange) => {
		if (savingNoteId) return;
		setSavingNoteId(exchange.id);
		try {
			const slug = exchange.question.trim().replace(/[\\/:*?"<>|\s]+/g, "-").slice(0, 24) || "note";
			const fileName = `问问笔记-${slug}-${Date.now().toString().slice(-4)}.md`;
			await workspaceStore.createItem("", fileName, "file");
			await workspaceStore.selectFile(fileName, undefined, workspaceStore.activeWorkspaceId);
			const markdown = `# ${exchange.question.trim()}\n\n${exchange.answer.trim()}\n`;
			workspaceStore.startEditing();
			workspaceStore.updateEditBuffer(markdown);
			const saved = await workspaceStore.saveFile();
			if (!saved) return;
			pushNotice({
				id: "btw-save-note",
				scope: "workspace",
				tone: "success",
				title: t("btw.notices.savedNoteTitle", "已存为工作区笔记"),
				description: fileName,
				duration: 3200,
			});
		} catch (err) {
			pushNotice({
				id: "btw-save-note-error",
				scope: "btw",
				tone: "danger",
				title: t("btw.notices.saveNoteFailedTitle", "保存笔记失败"),
				description: err instanceof Error ? err.message : t("common.retryLater", "请稍后重试"),
				duration: 3600,
			});
		} finally {
			setSavingNoteId(null);
		}
	};

	const bringBack = (exchange: BtwExchange) => {
		if (bringingBackId || !activeTab) return;
		setBringingBackId(exchange.id);
		const excerpt = exchange.question.trim().length > 22
			? `${exchange.question.trim().slice(0, 22)}…`
			: exchange.question.trim();
		void btwStore
			.bringBack(sessionId, activeTab.id, exchange.id)
			.then(async () => {
				pushNotice({
					id: "btw-bring-back",
					scope: "btw",
					tone: "success",
					title: t("btw.notices.broughtBackTitle", "已带回主对话"),
					description: t("btw.notices.broughtBackDesc", "已将「{{excerpt}}」的旁注问答同步至主对话上下文，后续提问可直接引用。", { excerpt }),
					duration: 3800,
					...(appStore.workspaceMode === "full" ? {
						action: {
							label: t("btw.notices.viewMainChat", "查看主对话"),
							variant: "secondary",
							onClick: () => workspaceStore.setActiveSurface("conversation"),
						},
					} : {}),
				});
				if (chatStore.isSending) return;
				const session = await getSession(sessionId);
				chatStore.loadHistory(session.messages, sessionId);
				requestAnimationFrame(() => {
					const scrollEl = document.querySelector<HTMLElement>(".inno-chat-messages, .inno-chat-scroll");
					if (scrollEl) scrollEl.scrollTo({ top: scrollEl.scrollHeight, behavior: "smooth" });
				});
			})
			.catch(() => {
				pushNotice({
					id: "btw-bring-back-error",
					scope: "btw",
					tone: "danger",
					title: t("btw.notices.bringBackFailedTitle", "带回主对话失败"),
					description: t("btw.notices.bringBackFailedDesc", "同步到主对话时出现异常，请稍后重试。"),
					duration: 3600,
				});
			})
			.finally(() => setBringingBackId(null));
	};

	const handleKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
		if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
			event.preventDefault();
			send();
		}
	};

	const beginResize = (event: ReactPointerEvent<HTMLDivElement>, edge: BtwResizeEdge) => {
		const geometry = getInteractionGeometry();
		if (event.button !== 0 || !geometry || dragRef.current) return;
		resizeRef.current = {
			pointerId: event.pointerId,
			startX: event.clientX,
			startY: event.clientY,
			geometry,
			latestGeometry: { ...geometry },
			edge,
		};
		event.currentTarget.setPointerCapture(event.pointerId);
		event.stopPropagation();
		event.preventDefault();
	};

	const moveResize = (event: ReactPointerEvent<HTMLDivElement>) => {
		const resize = resizeRef.current;
		if (!resize || resize.pointerId !== event.pointerId) return;
		const viewport = getViewport();
		if (!viewport) return;
		const nextGeometry = resizeBtwGeometry(
			resize.geometry,
			resize.edge,
			event.clientX - resize.startX,
			event.clientY - resize.startY,
			viewport,
		);
		resize.latestGeometry = nextGeometry;
		scheduleVisualGeometry(nextGeometry);
	};

	const endResize = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (resizeRef.current?.pointerId !== event.pointerId) return;
		const geometry = resizeRef.current.latestGeometry;
		resizeRef.current = null;
		if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
		commitVisualGeometry(geometry);
		btwStore.flushPersistence(sessionId);
	};

	const closeTab = (tab: BtwTabState) => {
		if (!tab.draft.trim() && tab.exchanges.length === 0) {
			focusTabsAfterCloseRef.current = true;
			btwStore.closeTab(sessionId, tab.id);
			setConfirmingTabId(null);
			return;
		}
		setConfirmingTabId(tab.id);
	};
	const confirmClose = () => {
		if (!confirmingTabId) return;
		focusTabsAfterCloseRef.current = true;
		btwStore.closeTab(sessionId, confirmingTabId);
		setConfirmingTabId(null);
	};
	const renderGeometry = visualGeometryRef.current ?? btw.geometry;

	return (
		<AnimatePresence>
			<motion.div
				ref={setWindowElement}
				key="btw-window"
				role="dialog"
				aria-label={t("btw.title")}
				className="inno-btw-window inno-btw-floating-card absolute z-30 flex min-h-0 min-w-0 flex-col overflow-hidden"
				style={{
					left: renderGeometry.x,
					top: renderGeometry.y,
					width: renderGeometry.width,
					height: renderGeometry.height,
				}}
				initial={{ opacity: 0, scale: 0.98 }}
				animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
				exit={{ opacity: 0, y: -6, scale: 0.97 }}
					transition={{ duration: 0.14, ease: [0.2, 0, 0, 1] }}
					onKeyDown={(event) => {
						if (event.key === "Escape") {
						resizeRef.current = null;
					}
				}}
			>
				<div
					className="inno-btw-titlebar inno-btw-floating-header relative flex h-11 shrink-0 cursor-grab items-center justify-between gap-2 px-3 active:cursor-grabbing"
					ref={handleRef}
					tabIndex={0}
					aria-label={t("common.movePanel", { name: t("btw.title") })}
				>
					<span className="inno-btw-drag-pill" aria-hidden="true" />
					<div className="flex min-w-0 flex-1 items-center gap-1.5">
						<IconButton
							size="xs"
							className="inno-btw-window-button shrink-0"
							title={t("btw.minimize")}
							aria-label={t("btw.minimize")}
							data-no-panel-drag
							onClick={() => btwStore.minimizePanel()}
						>
							<Minimize2 size={14} />
						</IconButton>
						<span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[var(--inno-surface-muted)] text-[var(--inno-accent)]">
							<MessageCircleQuestion size={14} strokeWidth={1.85} aria-hidden="true" />
						</span>
						<span className="truncate text-[length:var(--inno-font-size-caption)] font-medium text-[var(--inno-text)]">
							{activeTab?.exchanges[0]?.question?.trim()
								? (activeTab.exchanges[0].question.trim().length > 16
									? `${activeTab.exchanges[0].question.trim().slice(0, 16)}…`
									: activeTab.exchanges[0].question.trim())
								: (activeTab ? t("btw.tabLabel", { number: activeTab.number }) : t("btw.title"))}
						</span>
					</div>
				</div>

				{btw.loadError ? (
					<div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 py-8 text-center">
						<p className="text-sm font-medium text-[var(--inno-text)]">{t("btw.loadErrorTitle")}</p>
						<p className="text-xs leading-5 text-[var(--inno-text-muted)]">{t("btw.loadErrorDetail")}</p>
						<div className="mt-1 flex items-center gap-2">
							<Button variant="secondary" size="xs" shape="pill" onClick={() => void btwStore.openOrRestore(sessionId)}>
								<RotateCcw size={12} aria-hidden="true" />
								{t("btw.retry")}
							</Button>
							<Button variant="ghost" size="xs" shape="pill" onClick={() => btwStore.togglePanel(false)}>
								{t("btw.cancel")}
							</Button>
						</div>
					</div>
				) : activeTab ? (
				<>
				<div className="inno-btw-tab-strip flex shrink-0 items-center gap-1 border-b border-[var(--inno-border)] px-2">
					{/* The "+" button stays pinned outside the scroll area so the create
						entry never scrolls away as tabs accumulate. */}
					<div ref={tabStripRef} className="inno-btw-tab-scroll min-w-0 flex-1 overflow-x-auto">
						<Tabs
							id="btw-tabs"
							variant="pill"
							size="compact"
							value={activeTab.id}
							onValueChange={(tabId) => btwStore.selectTab(sessionId, tabId)}
							ariaLabel={t("btw.tabs")}
							className="inno-btw-tabs py-1"
							items={btw.tabs.map((tab) => ({
								value: tab.id,
								label: t("btw.tabLabel", { number: tab.number }),
								close: {
									label: t("btw.closeTab", { number: tab.number }),
									onClose: () => closeTab(tab),
								},
							}))}
						/>
					</div>
					<IconButton
						size="xs"
						className="shrink-0"
						title={t("btw.newTab")}
						aria-label={t("btw.newTab")}
						onClick={() => btwStore.createTab(sessionId)}
					>
						<Plus size={14} />
					</IconButton>
				</div>

				<TabPanel
					id="btw-tabs-panel"
					labelledBy={getTabTriggerId("btw-tabs", activeTab.id)}
					ref={listRef}
					className="inno-btw-thread-list inno-stable-scroll flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-4"
					onScroll={(event) => {
						const list = event.currentTarget;
						nearBottomRef.current = list.scrollHeight - list.scrollTop - list.clientHeight < 48;
						btwStore.setScrollTop(sessionId, activeTab.id, list.scrollTop);
					}}
				>
					<div className="mx-auto flex w-full flex-1 flex-col gap-5">
					{activeTab.exchanges.length === 0 ? (
						<div className="m-auto flex max-w-72 flex-col items-center gap-2 py-10 text-center">
							<div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--inno-surface-muted)] text-[var(--inno-accent)]">
								<MessageCircleQuestion size={20} strokeWidth={1.75} />
							</div>
							<p className="text-sm font-medium text-[var(--inno-text)]">{t("btw.title")}</p>
							<p className="text-xs leading-relaxed text-[var(--inno-text-subtle)]">{t("btw.emptyHint")}</p>
						</div>
					) : null}
					{activeTab.exchanges.map((exchange) => (
						<BtwExchangeItem
							key={exchange.id}
							exchange={exchange}
							pending={pending}
							copiedQuestion={copiedKey === `${exchange.id}:question`}
							copiedAnswer={copiedKey === `${exchange.id}:answer`}
							canBringBack={hasRealSession}
							bringingBackBusy={bringingBackId !== null}
							isBringingBack={bringingBackId === exchange.id}
							savingNoteBusy={savingNoteId !== null}
							isSavingNote={savingNoteId === exchange.id}
							onCopy={(key, text) => void copyText(key, text)}
							onRetry={(exchangeId) => void btwStore.retry(sessionId, activeTab.id, exchangeId)}
							onBringBack={bringBack}
							onSaveAsNote={(item) => void saveExchangeAsNote(item)}
						/>
					))}
					</div>
				</TabPanel>

				<BtwComposer
					sessionId={sessionId}
					activeTab={activeTab}
					pending={pending}
					inputRef={inputRef}
					onSend={send}
					onKeyDown={handleKeyDown}
				/>
				</>
				) : null}

				{RESIZE_HANDLES.map(({ edge, className }) => (
					<div
						key={edge}
						className={`inno-btw-resize-handle ${className}`}
						role="presentation"
						aria-hidden="true"
						onPointerDown={(event) => beginResize(event, edge)}
						onPointerMove={moveResize}
						onPointerUp={endResize}
						onPointerCancel={endResize}
					/>
				))}

				{confirmingTab ? (
					<Dialog
						scoped
						role="alertdialog"
						label={t("btw.closeConfirm", { number: confirmingTab.number })}
						onClose={() => setConfirmingTabId(null)}
					>
						<ConfirmCard
							className="w-full max-w-[360px]"
							icon={<AlertTriangle size={20} className="shrink-0 text-[var(--inno-danger)]" />}
							title={t("btw.closeConfirm", { number: confirmingTab.number })}
							titleId="btw-close-title"
							description={t("btw.closeConfirmDetail")}
							actions={
								<>
									<PromptButton ref={confirmCancelRef} variant="secondary" onClick={() => setConfirmingTabId(null)}>
										{t("btw.cancel")}
									</PromptButton>
									<PromptButton ref={confirmDeleteRef} variant="danger" data-autofocus onClick={confirmClose}>
										{t("btw.closeAndDelete")}
									</PromptButton>
								</>
							}
						/>
					</Dialog>
				) : null}
			</motion.div>
		</AnimatePresence>
	);
}
