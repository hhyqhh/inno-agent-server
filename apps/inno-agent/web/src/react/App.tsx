import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LayoutGroup } from "motion/react";
import { useTranslation } from "react-i18next";
import { appStore, pageFromSearch, type AppPage, type WorkspaceMode } from "../stores/app-store.js";
import { settingsStore } from "../stores/settings-store.js";
import { themeStore, type ThemeId } from "../stores/theme-store.js";
import { sessionsStore } from "../stores/sessions-store.js";
import { workspacesStore } from "../stores/workspaces-store.js";
import { chatStore } from "../stores/chat-store.js";
import { workspaceStore } from "../stores/workspace-store.js";
import { useStoreSnapshot } from "./hooks.js";
import { InnoDndProvider } from "./ui/dnd-backend.js";
import { ChatCenter } from "./ChatCenter.js";
import { FeaturePage } from "./FeaturePage.js";
import { SessionSidebar, startNewChat } from "./SessionSidebar.js";
import { WorkspacePanel } from "./WorkspacePanel.js";
import { WorkspacePreviewTabs } from "./WorkspacePreviewTabs.js";
import { DesktopWindowChrome } from "./DesktopWindowChrome.js";
import { scheduleIdlePagePreload } from "./page-prefetch.js";
import { NoticeHost, PromptHost, pushNotice } from "./ui/index.js";
import {
	CHAT_ONLY_BP,
	CHAT_BASELINE_WIDTH,
	DESKTOP_SIDEBAR_RAIL_WIDTH,
	fitPanelLayout,
	getMaximumSidebarWidth,
	getSidebarLayoutWidth,
	hasWorkbenchSidebar,
	WORKSPACE_DEFAULT_WIDTH,
} from "../stores/app-layout.js";
import {
	getNavigationAvailability,
	initializeNavigationHistory,
	NAVIGATION_HISTORY_CHANGE_EVENT,
	type NavigationAvailability,
} from "../stores/navigation-history.js";

const SettingsOverlay = lazy(() => import("./settings/SettingsOverlay.js").then((module) => ({ default: module.SettingsOverlay })));

let initializationPromise: Promise<void> | null = null;

function initializeApp(): Promise<void> {
	if (initializationPromise) return initializationPromise;
	initializationPromise = (async () => {
		await Promise.all([sessionsStore.load(), workspacesStore.load()]);
		const requestedSession = new URL(window.location.href).searchParams.get("session");
		if (requestedSession) await sessionsStore.openSession(requestedSession, { historyMode: "none" });
	})();
	return initializationPromise;
}

/** Open the existing workspace surface, or create its first start page. */
function ensureWorkspaceOpenSurface(): void {
	const hasFiles = workspaceStore.previewTabs.length > 0 || Boolean(workspaceStore.streamingPreview);
	if (!hasFiles) {
		workspaceStore.setActiveSurface("preview");
		workspaceStore.openStartPage();
		return;
	}
	if (workspaceStore.activeSurface !== "preview") workspaceStore.setActiveSurface("preview");
}

/** Keep session changes from leaving an empty workspace covering the chat. */
function reconcileWorkspaceSurface(hasOpenConversation: boolean): void {
	if (appStore.workspaceMode === "collapsed") return;
	if (appStore.workspaceMode === "full" && workspaceStore.activeSurface === "conversation" && hasOpenConversation) return;
	if (workspaceStore.previewTabs.length > 0 || workspaceStore.streamingPreview) {
		if (workspaceStore.activeSurface !== "conversation") workspaceStore.setActiveSurface("preview");
		return;
	}
	workspaceStore.setActiveSurface("preview");
	appStore.setWorkspaceMode("collapsed");
}

export function App() {
	const { t } = useTranslation();
	const [workbenchLayout, setWorkbenchLayout] = useState(() => hasWorkbenchSidebar(window.innerWidth, false));
	const [workspaceResizing, setWorkspaceResizing] = useState(false);
	const [sidebarResizing, setSidebarResizing] = useState(false);
	const [desktopHeaderHost, setDesktopHeaderHost] = useState<HTMLDivElement | null>(null);
	const setDesktopHeaderHostRef = useCallback((host: HTMLDivElement | null) => {
		setDesktopHeaderHost((current) => current === host ? current : host);
	}, []);
	const [navigation, setNavigation] = useState<NavigationAvailability>({ canGoBack: false, canGoForward: false });
	const showWorkspaceNarrowHint = useCallback(() => {
		pushNotice({
			id: "workspace-narrow-hint",
			scope: "window",
			tone: "warning",
			title: t("workspace.windowTooNarrow"),
			duration: 2800,
		});
	}, [t]);
	const app = useStoreSnapshot(appStore, () => ({
		page: appStore.page,
		settingsOpen: appStore.settingsOpen,
		sidebarCollapsed: appStore.sidebarCollapsed,
		sidebarWidth: appStore.sidebarWidth,
		workspaceMode: appStore.workspaceMode,
	}));
	const appLayoutRef = useRef<HTMLDivElement | null>(null);
	useEffect(() => {
		let previousWidth = appStore.workspaceWidth;
		return appStore.on("change", () => {
			const nextWidth = appStore.workspaceWidth;
			if (nextWidth === previousWidth) return;
			previousWidth = nextWidth;
			appLayoutRef.current?.style.setProperty("--inno-workspace-width", `${nextWidth}px`);
		});
	}, []);

	const currentSessionId = useStoreSnapshot(sessionsStore, () => sessionsStore.currentSessionId);
	const hasOpenConversation = useStoreSnapshot(sessionsStore, () => Boolean(sessionsStore.currentSessionId) && !sessionsStore.isWelcomeView);
	useEffect(() => {
		reconcileWorkspaceSurface(hasOpenConversation);
	}, [currentSessionId, hasOpenConversation]);
	const showNewChatControl = workbenchLayout && app.page === "chat" && app.sidebarCollapsed && currentSessionId !== null;

	useEffect(() => {
		let cancelled = false;
		let notified = false;
		let frameId = 0;
		let cancelIdlePreload: (() => void) | null = null;
		const notifyReady = () => {
			if (cancelled || notified) return;
			notified = true;
			cancelIdlePreload = scheduleIdlePagePreload();
		};
		const fallbackTimer = window.setTimeout(notifyReady, 1800);
		void initializeApp().finally(() => {
			if (cancelled || notified) return;
			frameId = window.requestAnimationFrame(() => notifyReady());
		});
		const updateNavigation = () => setNavigation(getNavigationAvailability());
		const onPopState = () => {
			updateNavigation();
			appStore.setPage(pageFromSearch(window.location.search), "none");
			const sessionId = new URL(window.location.href).searchParams.get("session");
			if (!sessionId) sessionsStore.showWelcomeFromHistory();
			else if (sessionId !== sessionsStore.currentSessionId) void sessionsStore.openSession(sessionId, { historyMode: "none" });
		};
		window.addEventListener(NAVIGATION_HISTORY_CHANGE_EVENT, updateNavigation);
		window.addEventListener("popstate", onPopState);
		initializeNavigationHistory();
		updateNavigation();
		return () => {
			cancelled = true;
			window.clearTimeout(fallbackTimer);
			if (frameId) window.cancelAnimationFrame(frameId);
			cancelIdlePreload?.();
			window.removeEventListener(NAVIGATION_HISTORY_CHANGE_EVENT, updateNavigation);
			window.removeEventListener("popstate", onPopState);
		};
	}, []);

	useEffect(() => {
		const root = document.documentElement;
		const markPointerInput = () => { root.dataset.innoInputModality = "pointer"; };
		const markKeyboardInput = () => { root.dataset.innoInputModality = "keyboard"; };
		document.addEventListener("pointerdown", markPointerInput, true);
		document.addEventListener("keydown", markKeyboardInput, true);
		return () => {
			document.removeEventListener("pointerdown", markPointerInput, true);
			document.removeEventListener("keydown", markKeyboardInput, true);
			delete root.dataset.innoInputModality;
		};
	}, []);

	useEffect(() => {
		void settingsStore.load();
		const unsubscribe = settingsStore.on("change", () => {
			const remote = settingsStore.settings?.ui?.theme as ThemeId | undefined;
			if (remote && remote !== themeStore.current) themeStore.apply(remote);
		});
		return unsubscribe;
	}, []);

	useEffect(() => {
		const onResume = () => {
			if (document.visibilityState !== "visible") return;
			void chatStore.handleAppResume();
		};
		document.addEventListener("visibilitychange", onResume);
		window.addEventListener("pageshow", onResume);
		window.addEventListener("online", onResume);
		return () => {
			document.removeEventListener("visibilitychange", onResume);
			window.removeEventListener("pageshow", onResume);
			window.removeEventListener("online", onResume);
		};
	}, []);

	// Above 960px the persistent 52px rail and optional resizable sidebar form
	// the workbench. At the breakpoint the same mounted surfaces become a drawer
	// and a full-width workspace instead of being destroyed and recreated.
	useEffect(() => {
		let previousWidth = window.innerWidth;
		const enforceChatOnly = () => {
			if (window.innerWidth > CHAT_ONLY_BP) return;
			if (!appStore.sidebarCollapsed) appStore.setSidebarCollapsed(true);
			if (appStore.workspaceMode === "half" || appStore.workspaceMode === "quarter") {
				appStore.setWorkspaceMode("full");
			}
		};
		const fitCurrentLayout = () => {
			if (appStore.page !== "chat") return;
			const hasRail = hasWorkbenchSidebar(window.innerWidth, false);
			if (hasRail && !appStore.sidebarCollapsed
				&& window.innerWidth < CHAT_BASELINE_WIDTH + getSidebarLayoutWidth(false, true, appStore.sidebarWidth)) {
				appStore.setSidebarCollapsed(true);
			}
			const currentMode = appStore.workspaceMode;
			if (currentMode === "collapsed" || currentMode === "full") return;
			const fitted = fitPanelLayout(
				window.innerWidth,
				appStore.sidebarCollapsed,
				currentMode,
				appStore.workspaceWidth,
				hasRail,
				appStore.sidebarWidth,
			);
			if (!fitted) {
				appStore.setWorkspaceMode("collapsed");
				return;
			}
			if (fitted.sidebarCollapsed !== appStore.sidebarCollapsed) appStore.setSidebarCollapsed(fitted.sidebarCollapsed);
			if (fitted.workspaceMode !== appStore.workspaceMode) appStore.setWorkspaceMode(fitted.workspaceMode);
			if (fitted.workspaceWidth !== appStore.workspaceWidth) appStore.setWorkspaceWidth(fitted.workspaceWidth, undefined, false);
		};
		const onResize = () => {
			if (previousWidth === window.innerWidth) return;
			previousWidth = window.innerWidth;
			setWorkbenchLayout(hasWorkbenchSidebar(previousWidth, false));
			enforceChatOnly();
			fitCurrentLayout();
		};
		enforceChatOnly();
		fitCurrentLayout();
		window.addEventListener("resize", onResize);
		return () => window.removeEventListener("resize", onResize);
	}, [app.page]);

	useEffect(() => {
		const viewport = window.visualViewport;
		if (!viewport) return;
		let lastHeight = -1;
		const apply = () => {
			if (viewport.scale !== 1) return;
			const nextHeight = Math.round(viewport.height);
			if (nextHeight === lastHeight) return;
			lastHeight = nextHeight;
			document.documentElement.style.setProperty("--inno-viewport-height", `${nextHeight}px`);
		};
		apply();
		viewport.addEventListener("resize", apply);
		viewport.addEventListener("scroll", apply);
		return () => {
			viewport.removeEventListener("resize", apply);
			viewport.removeEventListener("scroll", apply);
			document.documentElement.style.removeProperty("--inno-viewport-height");
		};
	}, []);

	const openSidebar = useCallback(() => {
		if (workbenchLayout) {
			appStore.setSidebarWidth(Math.min(appStore.sidebarWidth, getMaximumSidebarWidth(window.innerWidth)));
		}
		appStore.setSidebarCollapsed(false);
	}, [workbenchLayout]);
	const toggleSidebar = useCallback(() => {
		if (appStore.sidebarCollapsed) openSidebar();
		else appStore.setSidebarCollapsed(true);
	}, [openSidebar]);

	const openFilePreview = useCallback(async (minimumWidth: number) => {
		if (appStore.workspaceMode === "full") return;
		if (!workbenchLayout) {
			appStore.setWorkspaceMode("full");
			return;
		}
		const previewWidth = appStore.workspaceMode === "collapsed"
			? minimumWidth
			: Math.max(minimumWidth, appStore.workspaceWidth);
		appStore.setWorkspaceWidth(previewWidth);
		appStore.setWorkspaceMode("half");
		if (appStore.workspaceMode === "collapsed") appStore.setWorkspaceMode("full");
	}, [workbenchLayout]);

	const setWorkspaceMode = useCallback((mode: WorkspaceMode) => {
		if (mode === "collapsed" || app.workspaceMode !== "collapsed") {
			if (workspaceStore.activeSurface === "conversation") workspaceStore.setActiveSurface("preview");
			appStore.setWorkspaceMode(mode);
			return;
		}
		const requestedWidth = Math.max(appStore.workspaceWidth, WORKSPACE_DEFAULT_WIDTH);
		if (appStore.workspaceWidth < requestedWidth) appStore.setWorkspaceWidth(requestedWidth);
		ensureWorkspaceOpenSurface();
		appStore.setWorkspaceMode(mode);
		if (appStore.workspaceMode === "collapsed") showWorkspaceNarrowHint();
	}, [app.workspaceMode, showWorkspaceNarrowHint]);
	const toggleWorkspace = useCallback(() => {
		setWorkspaceMode(app.workspaceMode === "collapsed" ? "half" : "collapsed");
	}, [app.workspaceMode, setWorkspaceMode]);
	const setWorkspaceWidth = useCallback((width: number) => appStore.setWorkspaceWidth(width), []);

	const openPresetPanels = useCallback(async () => {
		if (!workbenchLayout) {
			appStore.setRightPanelTab("preview");
			appStore.setWorkspaceMode("full");
			return;
		}
		if (appStore.workspaceMode === "full") appStore.setWorkspaceMode("collapsed");
		if (appStore.sidebarCollapsed) openSidebar();
		appStore.setRightPanelTab("preview");
		appStore.setWorkspaceWidth(WORKSPACE_DEFAULT_WIDTH);
		ensureWorkspaceOpenSurface();
		appStore.setWorkspaceMode("half");
	}, [openSidebar, workbenchLayout]);

	const chatVisible = app.page === "chat";
	const layoutWorkspaceMode = chatVisible ? app.workspaceMode : "collapsed";
	const workspaceSurface = useStoreSnapshot(workspaceStore, () => workspaceStore.activeSurface);
	const browserFullscreen = !workbenchLayout && layoutWorkspaceMode === "full";
	const browserConversation = browserFullscreen && hasOpenConversation && workspaceSurface === "conversation";
	const chatElement = useMemo(() => {
		if (!chatVisible) return undefined;
		const props = {
			onOpenPresetPanels: openPresetPanels,
			onPreviewFile: openFilePreview,
			desktopHeaderHost: workbenchLayout ? desktopHeaderHost : undefined,
		};
		return <ChatCenter {...props} />;
	}, [chatVisible, desktopHeaderHost, openFilePreview, openPresetPanels, workbenchLayout]);
	const workspaceTabsElement = useMemo(() => (
		workbenchLayout ? <WorkspacePreviewTabs resizing={workspaceResizing || sidebarResizing} /> : undefined
	), [workbenchLayout, workspaceResizing, sidebarResizing]);
	const workspacePanel = useMemo(() => {
		const props = {
			mode: app.workspaceMode,
			width: appStore.workspaceWidth,
			merged: workbenchLayout,
			showFileTree: !workbenchLayout,
			showTerminalToggle: false,
			conversationVisible: browserConversation,
			onModeChange: setWorkspaceMode,
			onWidthChange: setWorkspaceWidth,
			onResizingChange: setWorkspaceResizing,
			onPreviewFile: openFilePreview,
		};
		return <WorkspacePanel {...props} />;
	}, [app.workspaceMode, browserConversation, openFilePreview, setWorkspaceMode, setWorkspaceWidth, workbenchLayout]);

	return (
		<LayoutGroup id="inno-workbench">
			<InnoDndProvider>
				<div
					ref={appLayoutRef}
					data-workspace-conversation={browserConversation || undefined}
					className={`app-layout app-layout--${workbenchLayout ? "desktop" : "browser"}${workbenchLayout ? " app-layout--browser-workbench" : ""}${chatVisible ? " app-layout--chat" : app.page === "notebook" ? " app-layout--notebook" : ""} app-layout--sidebar-${app.sidebarCollapsed ? "collapsed" : "expanded"} app-layout--workspace-${layoutWorkspaceMode}`}
					style={{
						"--inno-workspace-width": `${appStore.workspaceWidth}px`,
						"--sidebar-rail-w": `${DESKTOP_SIDEBAR_RAIL_WIDTH}px`,
						"--sidebar-content-w": `min(${app.sidebarWidth}px, calc(100vw - ${DESKTOP_SIDEBAR_RAIL_WIDTH + 8}px))`,
					} as React.CSSProperties}
				>
					<SessionSidebar
						onResizingChange={setSidebarResizing}
						onPreviewFile={openFilePreview}
						collapsed={app.sidebarCollapsed}
						isDesktopWindow={false}
						workbenchSidebar={workbenchLayout}
						onExpandSidebar={openSidebar}
						workspaceContent={chatVisible ? workspacePanel : undefined}
						chatContent={chatElement}
					/>
					{!chatVisible ? (
						<FeaturePage page={app.page as Exclude<AppPage, "chat">} isDesktopWindow={workbenchLayout} />
					) : null}
					<DesktopWindowChrome
						showWorkspaceControl={chatVisible}
						showSidebarControl={chatVisible || !workbenchLayout}
						workbenchLayout={workbenchLayout}
						showNewChatControl={showNewChatControl}
						showChatHeader={chatVisible}
						showPageDragHeader={false}
						pageTitle={undefined}
						pageTitleCount={undefined}
						hasOpenConversation={hasOpenConversation}
						workspaceTabs={workspaceTabsElement}
						workspaceMode={app.workspaceMode}
						workspaceFullLabel={t("workspace.full")}
						workspaceRestoreLabel={t("workspace.half")}
						onWorkspaceModeChange={setWorkspaceMode}
						sidebarCollapsed={app.sidebarCollapsed}
						newChatLabel={t("nav.newChat")}
						sidebarExpandLabel={t("sidebar.expandSidebar")}
						sidebarCollapseLabel={t("sidebar.collapseSidebar")}
						workspaceCollapsed={app.workspaceMode === "collapsed"}
						workspaceOpenLabel={t("workspace.openWorkspace")}
						workspaceCollapseLabel={t("workspace.collapseWorkspace")}
						backLabel={t("common.back")}
						forwardLabel={t("common.forward")}
						canNavigateBack={navigation.canGoBack}
						canNavigateForward={navigation.canGoForward}
						onHeaderHostChange={setDesktopHeaderHostRef}
						onToggleSidebar={toggleSidebar}
						onNewChat={startNewChat}
						onNavigateBack={() => window.history.back()}
						onNavigateForward={() => window.history.forward()}
						onToggleWorkspace={toggleWorkspace}
					/>
					{!workbenchLayout && !app.sidebarCollapsed ? (
						<div
							className="app-layout-scrim"
							aria-hidden="true"
							onClick={() => appStore.setSidebarCollapsed(true)}
						/>
					) : null}
				</div>
			</InnoDndProvider>
			{app.settingsOpen ? <Suspense fallback={null}><SettingsOverlay /></Suspense> : null}
			<NoticeHost />
			<PromptHost />
		</LayoutGroup>
	);
}
