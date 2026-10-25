import { PanelLeftOpen, PanelRightClose, PanelRightOpen } from "lucide-react";

interface PanelTogglesProps {
	showWorkspaceControl: boolean;
	showSidebarControl: boolean;
	showNewChatControl: boolean;
	showChatHeader: boolean;
	hasOpenConversation?: boolean;
	isDesktopWindow: boolean;
	sidebarCollapsed: boolean;
	newChatLabel: string;
	sidebarExpandLabel: string;
	sidebarCollapseLabel: string;
	workspaceCollapsed: boolean;
	onToggleSidebar: () => void;
	onNewChat: () => void;
	onNavigateBack: () => void;
	onNavigateForward: () => void;
	onToggleWorkspace: () => void;
}

/**
 * Floating panel controls overlaid on the app shell: the collapsed-sidebar
 * expand button (the collapsed rail renders nothing itself) and the workspace
 * panel toggle anchored to the header's right edge.
 *
 * The sidebar toggle only renders while the sidebar is collapsed — the
 * expanded sidebar carries its own collapse button inside its header, so no
 * floating control ever overlaps the brand row (reference-app pattern).
 */
export function PanelToggles({
	showWorkspaceControl,
	showSidebarControl,
	showNewChatControl,
	showChatHeader,
	hasOpenConversation = false,
	isDesktopWindow,
	sidebarCollapsed,
	newChatLabel,
	sidebarExpandLabel,
	sidebarCollapseLabel,
	workspaceCollapsed,
	onToggleSidebar,
	onNewChat,
	onNavigateBack,
	onNavigateForward,
	onToggleWorkspace,
}: PanelTogglesProps) {
	return (
		<div className={`inno-window-chrome${showNewChatControl ? " has-new-chat-control" : ""}${hasOpenConversation ? " has-conversation-tabs" : ""}`} aria-label="窗口工具栏">
			{isDesktopWindow && showChatHeader ? (
				<>
					<div className="inno-window-chrome-chat-header" ref={onHeaderHostChange} />
					<div className="inno-window-chrome-divider" aria-hidden="true" />
				</>
			) : null}
			{showNavigationControls || showSidebarToggle ? (
				<div className="inno-window-chrome-bar">
					{showNavigationControls ? (
						<>
							<Tooltip label={backLabel} side="bottom">
								<button type="button" className="inno-window-chrome-button" aria-label={backLabel} disabled={!canNavigateBack} onClick={onNavigateBack}>
									<ArrowLeft size={15} />
								</button>
							</Tooltip>
							<Tooltip label={forwardLabel} side="bottom">
								<button type="button" className="inno-window-chrome-button" aria-label={forwardLabel} disabled={!canNavigateForward} onClick={onNavigateForward}>
									<ArrowRight size={15} />
								</button>
							</Tooltip>
						</>
					) : null}
					{showSidebarToggle ? (
						<Tooltip label={sidebarCollapsed ? sidebarExpandLabel : sidebarCollapseLabel} side="bottom">
							<button
								type="button"
								className="inno-window-chrome-button"
								aria-label={sidebarCollapsed ? sidebarExpandLabel : sidebarCollapseLabel}
								aria-controls="session-sidebar"
								aria-expanded={!sidebarCollapsed}
								onClick={onToggleSidebar}
							>
								{sidebarCollapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
							</button>
						</Tooltip>
					) : null}
					{showNewChatControl ? (
						<Tooltip label={newChatLabel} side="bottom">
							<button type="button" className="inno-window-chrome-button" aria-label={newChatLabel} onClick={onNewChat}>
								<SquarePen size={15} />
							</button>
						</Tooltip>
					) : null}
				</div>
			) : null}
			{showWorkspaceControl ? (
				<Tooltip label={workspaceCollapsed ? workspaceOpenLabel : workspaceCollapseLabel} side="bottom">
					<button
						type="button"
						className="inno-window-chrome-button inno-window-chrome-workspace-button"
						aria-label={workspaceCollapsed ? workspaceOpenLabel : workspaceCollapseLabel}
						aria-expanded={!workspaceCollapsed}
						onClick={onToggleWorkspace}
					>
						{workspaceCollapsed ? <PanelRightOpen size={15} /> : <PanelRightClose size={15} />}
					</button>
				</Tooltip>
			) : null}
		</div>
	);
}
