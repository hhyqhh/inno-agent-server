import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DragDropManager } from "dnd-core";
import { ChevronDown, ChevronRight, Plus, Puzzle, RefreshCw, Search, Upload, WandSparkles, X } from "lucide-react";
import { skillsStore } from "../stores/skills-store.js";
import { appStore } from "../stores/app-store.js";
import { chatStore } from "../stores/chat-store.js";
import { sessionsStore } from "../stores/sessions-store.js";
import type { SkillInfo } from "../types/skills.js";
import { groupByCategory, matchesQuery } from "../utils/category-grouping.js";
import { getFriendlySkillDescription, getFriendlySkillName } from "../i18n/skill-descriptions.js";
import { useStoreSnapshot } from "./hooks.js";
import {
	Button,
	Dialog,
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
	IconButton,
	Input,
	SkillsBodySkeleton,
	TabPanel,
	WORKBENCH_PAGE_ACTIONS_CLASS,
	WORKBENCH_PAGE_CONTAINER_CLASS,
	WORKBENCH_PAGE_SCROLL_CLASS,
	WORKBENCH_PAGE_SEARCH_CLASS,
	WORKBENCH_PAGE_TOPBAR_CLASS,
	workbenchPageTabClass,
	WorkbenchPageTabCount,
} from "./ui/index.js";
import { InstalledSkillRow } from "./skills/SkillRow.js";
import { SkillDetailModal } from "./skills/SkillDetailModal.js";
import { SkillDetailView } from "./skills/SkillDetailView.js";
import { SkillScenarioModal } from "./skills/SkillScenarioModal.js";

const ALL_VIEW_GROUP_LIMIT = 6;

export function SkillsPanel(_props: { dndManager?: DragDropManager }) {
	const { t, i18n } = useTranslation();
	const uploadRef = useRef<HTMLInputElement | null>(null);
	const searchInputRef = useRef<HTMLInputElement | null>(null);
	const state = useStoreSnapshot(skillsStore, () => ({
		skills: skillsStore.skills,
		selectedSkill: skillsStore.selectedSkill,
		previewSkill: skillsStore.previewSkill,
		isLoading: skillsStore.isLoading,
		hasLoaded: skillsStore.hasLoaded,
		isUploading: skillsStore.isUploading,
		error: skillsStore.error,
	}));
	const [query, setQuery] = useState("");
	const [searchOpen, setSearchOpen] = useState(false);
	const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
	const [isStartingGenerator, setIsStartingGenerator] = useState(false);
	const [scenarioSkillName, setScenarioSkillName] = useState<string | null>(null);
	const [pendingDeleteName, setPendingDeleteName] = useState<string | null>(null);

	useEffect(() => {
		void skillsStore.load();
	}, []);

	useEffect(() => {
		if (!state.previewSkill || state.isLoading || !state.hasLoaded) return;
		if (!state.skills.some((skill) => skill.name === state.previewSkill)) skillsStore.clearSkillPreview();
	}, [state.previewSkill, state.skills, state.isLoading, state.hasLoaded]);

	useEffect(() => {
		// Clear sticky detail state only when navigating away from Skills, not on
		// React StrictMode's development remount of the same page.
		const mountedOnSkillsPage = appStore.page === "skills";
		return () => {
			if (mountedOnSkillsPage && appStore.page !== "skills") {
				if (skillsStore.selectedSkill !== null) skillsStore.deselectSkill();
				skillsStore.clearSkillPreview();
			}
		};
	}, []);

	useEffect(() => {
		if (searchOpen) searchInputRef.current?.focus();
	}, [searchOpen]);

	useEffect(() => {
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
			const target = event.target as HTMLElement | null;
			if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
			event.preventDefault();
			setSearchOpen(true);
			requestAnimationFrame(() => searchInputRef.current?.focus());
		};
		window.addEventListener("keydown", handleKeyDown);
		return () => window.removeEventListener("keydown", handleKeyDown);
	}, []);

	function handleUpload(event: React.ChangeEvent<HTMLInputElement>) {
		const file = event.target.files?.[0];
		if (!file) return;
		void skillsStore.upload(file);
		event.target.value = "";
	}

	async function startSkillGenerator() {
		if (isStartingGenerator || chatStore.isSending) return;
		setIsStartingGenerator(true);
		try {
			if (!sessionsStore.currentSessionId) await sessionsStore.createSessionWith();
			if (!sessionsStore.currentSessionId) return;
			appStore.setPage("chat");
			void chatStore.send("/skill-create");
		} finally {
			setIsStartingGenerator(false);
		}
	}

	async function launchSkillInChat(skillName: string, prompt: string | null) {
		if (chatStore.isSending) return;
		if (!sessionsStore.currentSessionId) await sessionsStore.createSessionWith();
		if (!sessionsStore.currentSessionId) return;
		appStore.setPage("chat");
		void chatStore.send(prompt ?? `/${skillName}`);
	}

	const activeSkill = state.selectedSkill ? state.skills.find((s) => s.name === state.selectedSkill) ?? null : null;
	const previewInstalledSkill = state.previewSkill
		? state.skills.find((s) => s.name === state.previewSkill) ?? null
		: null;
	const scenarioSkill = scenarioSkillName ? state.skills.find((s) => s.name === scenarioSkillName) ?? null : null;
	const pendingDeleteSkill = pendingDeleteName ? state.skills.find((s) => s.name === pendingDeleteName) ?? null : null;

	const uncategorizedLabel = t("skills.uncategorized");
	const groups = useMemo(
		() => groupByCategory(
			state.skills.filter((skill) => {
				const friendlyName = getFriendlySkillName(skill.name, i18n.language);
				const friendlyDescription = getFriendlySkillDescription(skill.name, i18n.language);
				return matchesQuery(
					{
						...skill,
						name: `${skill.name} ${friendlyName}`,
						description: `${friendlyDescription} ${skill.description}`,
					},
					query,
					skill.category ? t(`categories.${skill.category}`, skill.category) : undefined,
				);
			}),
			uncategorizedLabel,
		),
		[state.skills, query, uncategorizedLabel, t, i18n.language],
	);
	const visibleGroups = useMemo(
		() => (categoryFilter ? groups.filter(([cat]) => cat === categoryFilter) : groups),
		[groups, categoryFilter],
	);
	const totalMatched = useMemo(() => groups.reduce((sum, [, items]) => sum + items.length, 0), [groups]);

	function handleScenarioConfirm(prompt: string | null) {
		if (!scenarioSkill) return;
		const name = scenarioSkill.name;
		setScenarioSkillName(null);
		void launchSkillInChat(name, prompt);
	}

	const deleteDialog = pendingDeleteSkill ? (
		<Dialog
			label={t("skills.deleteConfirmTitle", "Delete skill")}
			onClose={() => setPendingDeleteName(null)}
			className="m-auto w-[min(420px,calc(100vw-32px))] overflow-hidden rounded-xl border border-[var(--inno-border)] bg-[var(--inno-surface)] p-6 text-[var(--inno-text)] shadow-[var(--inno-shadow-panel)]"
		>
			<h3 className="text-base font-semibold text-[var(--inno-text)]">
				{t("skills.deleteConfirmTitle", "Delete skill")}
			</h3>
			<p className="mt-2 text-sm leading-relaxed text-[var(--inno-text-muted)]">
				{t("skills.deleteConfirmDesc", {
					name: getFriendlySkillName(pendingDeleteSkill.name, i18n.language),
					defaultValue: `Delete “${getFriendlySkillName(pendingDeleteSkill.name, i18n.language)}”? This removes the local skill files and cannot be undone.`,
				})}
			</p>
			<div className="mt-5 flex items-center justify-end gap-2">
				<Button variant="secondary" size="sm" shape="pill" onClick={() => setPendingDeleteName(null)}>
					{t("common.cancel", "Cancel")}
				</Button>
				<Button
					variant="danger"
					size="sm"
					shape="pill"
					onClick={() => {
						const name = pendingDeleteSkill.name;
						setPendingDeleteName(null);
						void skillsStore.remove(name);
						if (skillsStore.selectedSkill === name) skillsStore.deselectSkill();
					}}
				>
					{t("common.delete", "Delete")}
				</Button>
			</div>
		</Dialog>
	) : null;

	if (activeSkill) {
		return (
			<div className="inno-skill-detail-canvas flex h-full min-h-0 w-full flex-col overflow-hidden">
				<div className="flex min-h-0 flex-1 flex-col overflow-hidden">
					<SkillDetailView
						skill={activeSkill}
						onBack={() => skillsStore.deselectSkill()}
						onUse={() => setScenarioSkillName(activeSkill.name)}
						onRequestDelete={() => setPendingDeleteName(activeSkill.name)}
					/>
				</div>
				<SkillScenarioModal
					skill={scenarioSkill}
					onClose={() => setScenarioSkillName(null)}
					onConfirm={handleScenarioConfirm}
				/>
				{deleteDialog}
			</div>
		);
	}

	return (
		<div className={`skills-panel-scroll ${WORKBENCH_PAGE_SCROLL_CLASS}`}>
			<div className={WORKBENCH_PAGE_CONTAINER_CLASS}>
				<div className={WORKBENCH_PAGE_TOPBAR_CLASS}>
					<div role="tablist" aria-label={t("skills.tabs.label")} className="flex items-center gap-6">
						<button
							id="skills-source-tab-mine"
							type="button"
							role="tab"
							aria-selected="true"
							aria-controls="skills-source-panel"
							className={workbenchPageTabClass(true)}
						>
							<span>{t("skills.tabs.mine")}</span>
							{state.skills.length > 0 ? <WorkbenchPageTabCount count={state.skills.length} /> : null}
						</button>
					</div>

					<div className={WORKBENCH_PAGE_ACTIONS_CLASS}>
						<div className="flex items-center">
							<div
								className={`${WORKBENCH_PAGE_SEARCH_CLASS} mr-0 w-[220px] transition-colors duration-[var(--inno-dur-ui)] focus-within:border-[var(--inno-border-strong)] ${
									searchOpen ? "flex" : "hidden sm:flex"
								}`}
							>
								<Search size={13} className="shrink-0 text-[var(--inno-text-subtle)]" aria-hidden="true" />
								<Input
									ref={searchInputRef}
									type="text"
									variant="bare"
									size="sm"
									value={query}
									onChange={(e) => setQuery(e.target.value)}
									onKeyDown={(e) => {
										if (e.key === "Escape") {
											if (query) setQuery("");
											else {
												setSearchOpen(false);
												searchInputRef.current?.blur();
											}
										}
									}}
									placeholder={t("skills.searchPlaceholder")}
									aria-label={t("skills.searchPlaceholder", "Search skills")}
									className="h-full min-w-0 flex-1 text-xs"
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
								) : (
									<kbd className="hidden shrink-0 rounded border border-[var(--inno-border)] bg-[var(--inno-surface-muted)] px-1.5 py-0.5 font-sans text-xs leading-none text-[var(--inno-text-subtle)] sm:inline">
										/
									</kbd>
								)}
							</div>
							{!searchOpen ? (
								<span className="sm:hidden">
									<IconButton
										size="sm"
										shape="pill"
										aria-label={t("skills.searchPlaceholder", "Search skills")}
										title={t("skills.searchPlaceholder", "Search skills")}
										onClick={() => setSearchOpen(true)}
									>
										<Search size={15} />
									</IconButton>
								</span>
							) : null}
						</div>

						<IconButton
							size="sm"
							shape="pill"
							aria-label={t("preview.refresh", "Refresh")}
							title={t("preview.refresh", "Refresh")}
							onClick={() => void skillsStore.reload()}
						>
							<RefreshCw size={15} />
						</IconButton>

						<input ref={uploadRef} type="file" className="hidden" accept=".zip,application/zip,.md,text/markdown,text/plain" onChange={handleUpload} />

						<DropdownMenu>
							<DropdownMenuTrigger asChild>
								<Button variant="primary" size="sm" shape="pill" className="shrink-0">
									<Plus size={14} />
									<span>{t("skills.add", "Add")}</span>
									<ChevronDown size={13} />
								</Button>
							</DropdownMenuTrigger>
							<DropdownMenuContent align="end" className="w-64 p-1.5">
								<DropdownMenuItem
									disabled={isStartingGenerator}
									onSelect={() => void startSkillGenerator()}
									className="items-start gap-3 rounded-lg px-3 py-2.5"
								>
									<WandSparkles size={15} className="mt-0.5 shrink-0 text-[var(--inno-text)]" />
									<div className="min-w-0 flex-1">
										<div className="text-sm font-medium text-[var(--inno-text)]">
											{isStartingGenerator ? t("skills.generating") : t("skills.createViaChat", "Create via chat")}
										</div>
										<div className="mt-0.5 truncate text-xs text-[var(--inno-text-subtle)]">
											{t("skills.createViaChatDesc", "Create a custom skill saved locally")}
										</div>
									</div>
								</DropdownMenuItem>
								<DropdownMenuItem
									disabled={state.isUploading}
									onSelect={() => uploadRef.current?.click()}
									className="items-start gap-3 rounded-lg px-3 py-2.5"
								>
									<Upload size={15} className="mt-0.5 shrink-0 text-[var(--inno-text)]" />
									<div className="min-w-0 flex-1">
										<div className="text-sm font-medium text-[var(--inno-text)]">
											{state.isUploading ? t("skills.uploading") : t("skills.uploadSkill", "Upload skill")}
										</div>
										<div className="mt-0.5 truncate text-xs text-[var(--inno-text-subtle)]">
											{t("skills.uploadSkillDesc", "Import a skill package locally")}
										</div>
									</div>
								</DropdownMenuItem>
							</DropdownMenuContent>
						</DropdownMenu>
					</div>
				</div>

				<TabPanel id="skills-source-panel" labelledBy="skills-source-tab-mine">
					{groups.length > 1 || categoryFilter ? (
						<div className="mb-5 flex flex-wrap items-center justify-between gap-2 py-1">
							<div className="flex flex-wrap items-center gap-1.5">
								<Button
									variant={categoryFilter === null ? "secondary" : "ghost"}
									size="xs"
									shape="pill"
									className={`shrink-0 ${categoryFilter === null ? "!font-semibold text-[var(--inno-text)]" : "!font-normal text-[var(--inno-text-subtle)]"}`}
									aria-pressed={categoryFilter === null}
									onClick={() => setCategoryFilter(null)}
								>
									<span>{t("skills.filterAll")}</span>
									<span className="text-xs font-normal tabular-nums text-[var(--inno-text-subtle)]">{totalMatched}</span>
								</Button>
								{groups.map(([cat, catItems]) => (
									<Button
										key={cat}
										variant={categoryFilter === cat ? "secondary" : "ghost"}
										size="xs"
										shape="pill"
										className={`shrink-0 ${categoryFilter === cat ? "!font-semibold text-[var(--inno-text)]" : "!font-normal text-[var(--inno-text-subtle)]"}`}
										aria-pressed={categoryFilter === cat}
										onClick={() => setCategoryFilter(cat)}
									>
										<span>{cat === uncategorizedLabel ? cat : t(`categories.${cat}`, cat)}</span>
										<span className="text-xs font-normal tabular-nums text-[var(--inno-text-subtle)]">{catItems.length}</span>
									</Button>
								))}
							</div>
						</div>
					) : null}

					{state.error ? (
						<div className="mb-3 rounded-lg bg-[var(--inno-danger-bg)] px-3 py-2 text-xs text-[var(--inno-danger)]">
							{state.error}
						</div>
					) : null}

					{state.isLoading ? (
						<SkillsBodySkeleton variant="mine" showFilters={!(groups.length > 1 || Boolean(categoryFilter))} />
					) : state.skills.length === 0 ? (
						<div className="flex flex-col items-center py-24 text-center">
							<Puzzle size={44} strokeWidth={1.5} className="mb-3.5 text-[var(--inno-text-subtle)] opacity-60" />
							<div className="mb-1.5 text-base font-semibold text-[var(--inno-text)]">{t("skills.empty")}</div>
							<div className="text-xs text-[var(--inno-text-subtle)]">
								{t("skills.createViaChatDesc")} · {t("skills.uploadSkillDesc")}
							</div>
						</div>
					) : totalMatched === 0 ? (
						<div className="py-16 text-center text-sm text-[var(--inno-text-muted)]">{t("skills.noResults")}</div>
					) : (
						visibleGroups.map(([category, items]) => {
							const canCollapse = categoryFilter === null && !query.trim() && items.length > ALL_VIEW_GROUP_LIMIT;
							const displayedItems = canCollapse ? items.slice(0, ALL_VIEW_GROUP_LIMIT) : items;
							return (
								<div key={category} className="mb-7">
									<div className="mb-2.5 mt-1 flex items-center justify-between gap-2 px-0.5">
										<div className="flex items-baseline gap-2">
											<span className="text-xs font-medium text-[var(--inno-text-subtle)]">
												{category === uncategorizedLabel ? category : t(`categories.${category}`, category)}
											</span>
											<span className="text-xs tabular-nums text-[var(--inno-text-subtle)]">· {items.length}</span>
										</div>
										{canCollapse ? (
											<Button
												variant="ghost"
												size="compact"
												shape="pill"
												className="text-xs font-normal text-[var(--inno-text-subtle)] hover:text-[var(--inno-text)]"
												onClick={() => setCategoryFilter(category)}
											>
												<span>{t("skills.viewAllInCategory", { count: items.length, defaultValue: `View all ${items.length}` })}</span>
												<ChevronRight size={13} />
											</Button>
										) : null}
									</div>
									<div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2">
										{(displayedItems as SkillInfo[]).map((skill) => (
											<InstalledSkillRow
												key={skill.name}
												skill={skill}
												category={category}
												onOpen={() => void skillsStore.selectSkill(skill.name)}
												onUse={() => setScenarioSkillName(skill.name)}
												onRemove={() => setPendingDeleteName(skill.name)}
											/>
										))}
									</div>
								</div>
							);
						})
					)}
				</TabPanel>
			</div>

			<SkillDetailModal
				skill={previewInstalledSkill}
				onClose={() => skillsStore.clearSkillPreview()}
				onToggleEnabled={previewInstalledSkill ? (enabled) => void skillsStore.setEnabled(previewInstalledSkill.name, enabled) : undefined}
				onUse={previewInstalledSkill ? () => {
					const name = previewInstalledSkill.name;
					skillsStore.clearSkillPreview();
					setScenarioSkillName(name);
				} : undefined}
				onOpenFiles={previewInstalledSkill ? () => {
					const name = previewInstalledSkill.name;
					skillsStore.clearSkillPreview();
					void skillsStore.selectSkill(name);
				} : undefined}
			/>

			<SkillScenarioModal
				skill={scenarioSkill}
				onClose={() => setScenarioSkillName(null)}
				onConfirm={handleScenarioConfirm}
			/>
			{deleteDialog}
		</div>
	);
}
