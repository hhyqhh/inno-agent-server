import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Globe, Info, LogOut, Monitor, Moon, Palette, Settings as SettingsIcon, Sun } from "lucide-react";
import { signOut } from "../../api/auth.js";
import { setLocale } from "../../i18n/index.js";
import { appStore } from "../../stores/app-store.js";
import { themeStore } from "../../stores/theme-store.js";
import packageJson from "../../../package.json";
import { useStoreSnapshot } from "../hooks.js";
import {
	Button,
	DropdownMenu,
	DropdownMenuActionItem,
	DropdownMenuContent,
	DropdownMenuOptionItem,
	DropdownMenuRadioGroup,
	DropdownMenuSeparator,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
	DropdownMenuTrigger,
} from "../ui/index.js";

export function NavItem({
	icon,
	label,
	active,
	onClick,
}: {
	icon: ReactNode;
	label: string;
	active: boolean;
	onClick: () => void;
}) {
	return (
		<Button
			variant="ghost"
			size="sm"
			className="inno-sidebar-nav-button"
			aria-current={active ? "page" : undefined}
			onClick={onClick}
		>
			<span className="shrink-0 text-[var(--inno-text-muted)]">{icon}</span>
			<span className="min-w-0 truncate text-sm">{label}</span>
		</Button>
	);
}

const NARROW_MENU_MAX_WIDTH = 580;
const SUBMENU_OPEN_DELAY_MS = 90;

/** Delay pointer-driven submenu opens without interfering with Radix pointer grace. */
function DelayedDropdownMenuSub({
	rootOpen,
	children,
}: {
	rootOpen: boolean;
	children: (handlers: {
		onPointerEnter: () => void;
		onPointerLeave: () => void;
		onKeyDown: () => void;
	}) => ReactNode;
}) {
	const [subOpen, setSubOpen] = useState(false);
	const openTimerRef = useRef<number | null>(null);
	const keyboardIntentRef = useRef(false);

	function clearOpenTimer() {
		if (openTimerRef.current !== null) {
			window.clearTimeout(openTimerRef.current);
			openTimerRef.current = null;
		}
	}

	useEffect(() => {
		if (!rootOpen) {
			clearOpenTimer();
			setSubOpen(false);
		}
	}, [rootOpen]);
	useEffect(() => () => clearOpenTimer(), []);

	function handleOpenChange(nextOpen: boolean) {
		clearOpenTimer();
		if (nextOpen) {
			if (keyboardIntentRef.current) {
				keyboardIntentRef.current = false;
				setSubOpen(true);
				return;
			}
			openTimerRef.current = window.setTimeout(() => {
				openTimerRef.current = null;
				setSubOpen(true);
			}, SUBMENU_OPEN_DELAY_MS);
			return;
		}
		keyboardIntentRef.current = false;
		setSubOpen(false);
	}

	return (
		<DropdownMenuSub open={subOpen} onOpenChange={handleOpenChange}>
			{children({
				onPointerEnter: () => { keyboardIntentRef.current = false; },
				onPointerLeave: clearOpenTimer,
				onKeyDown: () => { keyboardIntentRef.current = true; },
			})}
		</DropdownMenuSub>
	);
}

export function SidebarUserMenu({ compact = false }: { compact?: boolean }) {
	const { t, i18n } = useTranslation();
	const [open, setOpen] = useState(false);
	const [isNarrowViewport, setIsNarrowViewport] = useState(
		() => typeof window !== "undefined" && window.innerWidth <= NARROW_MENU_MAX_WIDTH,
	);
	const theme = useStoreSnapshot(themeStore, () => themeStore.preference);
	const currentLanguage = i18n.language === "en" ? "en" : "zh-CN";

	useEffect(() => {
		if (!open || typeof window === "undefined") return;
		const updateViewport = () => setIsNarrowViewport(window.innerWidth <= NARROW_MENU_MAX_WIDTH);
		updateViewport();
		window.addEventListener("resize", updateViewport);
		return () => window.removeEventListener("resize", updateViewport);
	}, [open]);

	const preferenceSections = [
		{
			id: "language" as const,
			icon: <Globe size={15} />,
			label: t("nav.language"),
			value: t(`settings.languageOptions.${currentLanguage}`),
			radioValue: currentLanguage,
			onValueChange: (value: string) => setLocale(value as "zh-CN" | "en"),
			options: (["zh-CN", "en"] as const).map((lng) => ({
				value: lng,
				label: t(`settings.languageOptions.${lng}`),
				icon: undefined as ReactNode,
			})),
		},
		{
			id: "theme" as const,
			icon: <Palette size={15} />,
			label: t("nav.theme"),
			value: t(`settings.themeOptions.${theme}`),
			radioValue: theme,
			onValueChange: (value: string) => void themeStore.save(value as "light" | "dark" | "system"),
			options: (["light", "dark", "system"] as const).map((id) => ({
				value: id,
				label: t(`settings.themeOptions.${id}`),
				icon: id === "system" ? <Monitor size={14} /> : id === "light" ? <Sun size={14} /> : <Moon size={14} />,
			})),
		},
	];

	return (
		<DropdownMenu
			open={open}
			onOpenChange={(nextOpen) => {
				setOpen(nextOpen);
				if (nextOpen && typeof window !== "undefined") {
					setIsNarrowViewport(window.innerWidth <= NARROW_MENU_MAX_WIDTH);
				}
			}}
		>
			<DropdownMenuTrigger asChild>
				<Button
					variant="ghost"
					size="sm"
					className={`inno-sidebar-user-trigger${compact ? " inno-sidebar-user-trigger--compact" : ""}${open ? " is-open" : ""}`}
					aria-label={compact ? t("nav.settings") : undefined}
				>
					<span className="flex h-7 w-7 shrink-0 select-none items-center justify-center rounded-full border border-[var(--inno-border)] bg-[var(--inno-surface)] text-[length:var(--inno-font-size-2xs)] font-semibold text-[var(--inno-text)]">IA</span>
					{!compact ? <>
						<span className="min-w-0 flex-1 truncate text-[length:var(--inno-font-size-caption)] font-medium text-[var(--inno-text)]">Inno Agent</span>
						<SettingsIcon size={14} className="shrink-0 text-[var(--inno-text-subtle)]" />
					</> : null}
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent side={compact ? "right" : "top"} align={compact ? "end" : "start"} sideOffset={6} aria-label={t("nav.settings")} className="inno-sidebar-user-menu">
				<div className="inno-sidebar-user-menu-header">
					<span className="inno-sidebar-user-menu-avatar" aria-hidden="true">IA</span>
					<div className="inno-sidebar-user-menu-meta">
						<span className="inno-sidebar-user-menu-name">Inno Agent</span>
						<span className="inno-sidebar-user-menu-version">v{packageJson.version}</span>
					</div>
				</div>
				<DropdownMenuSeparator />
				<DelayedDropdownMenuSub rootOpen={open}>
					{({ onPointerEnter, onPointerLeave, onKeyDown }) => (
						<>
							<DropdownMenuSubTrigger
								className="inno-sidebar-user-menu-option"
								onPointerEnter={onPointerEnter}
								onPointerLeave={onPointerLeave}
								onKeyDown={onKeyDown}
							>
								<span className="inno-ui-menu-item-icon" aria-hidden="true"><Palette size={15} /></span>
								<span className="inno-ui-menu-item-label">{t("nav.preferences")}</span>
							</DropdownMenuSubTrigger>
							<DropdownMenuSubContent
								className="inno-sidebar-user-submenu"
								sideOffset={isNarrowViewport ? 4 : 8}
								alignOffset={-4}
							>
								{preferenceSections.map((section) => (
									<DelayedDropdownMenuSub key={section.id} rootOpen={open}>
										{(subHandlers) => (
											<>
												<DropdownMenuSubTrigger
													className="inno-sidebar-user-menu-option"
													onPointerEnter={subHandlers.onPointerEnter}
													onPointerLeave={subHandlers.onPointerLeave}
													onKeyDown={subHandlers.onKeyDown}
												>
													<span className="inno-ui-menu-item-icon" aria-hidden="true">{section.icon}</span>
													<span className="inno-ui-menu-item-label">{section.label}</span>
													<span className="inno-ui-menu-shortcut">{section.value}</span>
												</DropdownMenuSubTrigger>
												<DropdownMenuSubContent
													className="inno-sidebar-user-sub-options"
													sideOffset={isNarrowViewport ? 4 : 8}
													alignOffset={-4}
												>
													<DropdownMenuRadioGroup value={section.radioValue} onValueChange={section.onValueChange}>
														{section.options.map((opt) => (
															<DropdownMenuOptionItem
																key={opt.value}
																value={opt.value}
																icon={opt.icon}
																label={opt.label}
																className="inno-sidebar-user-menu-option"
																onSelect={(event) => event.preventDefault()}
															/>
														))}
													</DropdownMenuRadioGroup>
												</DropdownMenuSubContent>
											</>
										)}
									</DelayedDropdownMenuSub>
								))}
							</DropdownMenuSubContent>
						</>
					)}
				</DelayedDropdownMenuSub>
				<DropdownMenuActionItem
					icon={<SettingsIcon size={15} />}
					label={t("nav.settings")}
					className="inno-sidebar-user-menu-option"
					onSelect={() => appStore.openSettings("general")}
				/>
				<DropdownMenuSeparator />
				<DropdownMenuActionItem
					icon={<Info size={15} />}
					label={t("nav.about")}
					className="inno-sidebar-user-menu-option"
					onSelect={() => appStore.openSettings("about")}
				/>
				<DropdownMenuSeparator />
				<DropdownMenuActionItem
					icon={<LogOut size={15} />}
					label={t("auth.signOut")}
					className="inno-sidebar-user-menu-option"
					onSelect={() => void signOut().then(() => window.location.reload())}
				/>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
