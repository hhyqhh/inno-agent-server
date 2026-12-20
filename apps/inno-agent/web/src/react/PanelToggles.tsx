import { PanelLeftOpen, PanelRightClose, PanelRightOpen } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Tooltip } from "./ui/index.js";

interface PanelTogglesProps {
	showWorkspaceControl: boolean;
	sidebarCollapsed: boolean;
	workspaceCollapsed: boolean;
	onToggleSidebar: () => void;
	onToggleWorkspace: () => void;
}

/** Floating panel controls for the collapsed session sidebar and workspace. */
export function PanelToggles({
	showWorkspaceControl,
	sidebarCollapsed,
	workspaceCollapsed,
	onToggleSidebar,
	onToggleWorkspace,
}: PanelTogglesProps) {
	const { t } = useTranslation();
	const workspaceLabel = workspaceCollapsed ? t("common.openWorkspace") : t("common.collapseWorkspace");
	return (
		<div className="inno-window-chrome" aria-label={t("nav.windowToolbar", "窗口工具栏")}>
			{sidebarCollapsed ? (
				<div className="inno-window-chrome-bar">
					<Tooltip label={t("common.expandSidebar")} side="bottom">
						<button
							type="button"
							className="inno-window-chrome-button"
							aria-label={t("common.expandSidebar")}
							aria-controls="session-sidebar"
							aria-expanded={false}
							onClick={onToggleSidebar}
						>
							<PanelLeftOpen size={15} />
						</button>
					</Tooltip>
				</div>
			) : null}
			{showWorkspaceControl ? (
				<Tooltip label={workspaceLabel} side="bottom">
					<button
						type="button"
						className="inno-window-chrome-button inno-window-chrome-workspace-button"
						aria-label={workspaceLabel}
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
