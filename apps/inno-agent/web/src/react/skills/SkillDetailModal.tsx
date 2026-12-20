import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FolderCode, MessageSquarePlus, X } from "lucide-react";
import type { SkillInfo } from "../../types/skills.js";
import { getSkillContent } from "../../api/skills.js";
import { getFriendlySkillDescription, getFriendlySkillName } from "../../i18n/skill-descriptions.js";
import { extractSkillVersion, stripSkillFrontmatter } from "../../utils/skill-markdown.js";
import { Button, Dialog, IconButton, Switch } from "../ui/index.js";
import { WorkingLogo } from "../chat/WorkingLogo.js";
import { MarkdownArtifact } from "../MarkdownArtifact.js";
import { SkillBadge } from "./SkillGlyph.js";

export function SkillDetailModal({
	skill,
	onClose,
	onToggleEnabled,
	onUse,
	onOpenFiles,
}: {
	skill?: SkillInfo | null;
	onClose: () => void;
	onToggleEnabled?: (enabled: boolean) => void;
	onUse?: () => void;
	onOpenFiles?: () => void;
}) {
	const { t, i18n } = useTranslation();
	const [rawMarkdown, setRawMarkdown] = useState<string | null>(null);
	const [isLoadingContent, setIsLoadingContent] = useState(false);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [retryToken, setRetryToken] = useState(0);

	useEffect(() => {
		if (!skill) {
			setRawMarkdown(null);
			setIsLoadingContent(false);
			setLoadError(null);
			return;
		}
		let cancelled = false;
		setIsLoadingContent(true);
		setLoadError(null);
		setRawMarkdown(null);
		void getSkillContent(skill.name)
			.then((res) => {
				if (!cancelled) setRawMarkdown(res.content ?? "");
			})
			.catch((err) => {
				if (!cancelled) {
					setRawMarkdown(null);
					setLoadError(err instanceof Error ? err.message : t("skills.loadContentFailed", "Failed to load, please retry"));
				}
			})
			.finally(() => {
				if (!cancelled) setIsLoadingContent(false);
			});
		return () => {
			cancelled = true;
		};
	}, [skill?.name, retryToken]);

	if (!skill) return null;

	const friendlyName = getFriendlySkillName(skill.name, i18n.language);
	const friendlyDescription = getFriendlySkillDescription(skill.name, i18n.language)
		|| skill.description
		|| t("skills.noDescription");
	const category = skill.category ?? "";
	const cleanedMarkdown = rawMarkdown ? stripSkillFrontmatter(rawMarkdown) : "";
	const version = rawMarkdown ? extractSkillVersion(rawMarkdown) : null;
	const updatedLabel = skill.updatedAt
		? (() => {
				const d = new Date(skill.updatedAt);
				return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString(i18n.language, { year: "numeric", month: "2-digit", day: "2-digit" });
			})()
		: null;
	const metaItems: string[] = [];
	if (category) metaItems.push(t(`categories.${category}`, category));
	metaItems.push(t("skills.sourceLocal", "Installed locally"));
	if (updatedLabel) metaItems.push(t("skills.updatedAtLabel", { date: updatedLabel, defaultValue: `Updated ${updatedLabel}` }));
	if (version) metaItems.push(version.startsWith("v") ? version : `v${version}`);

	return (
		<Dialog
			label={friendlyName}
			onClose={onClose}
			className="m-auto max-h-[82vh] w-[min(600px,calc(100vw-32px))] overflow-hidden rounded-2xl border border-[var(--inno-border)] bg-[var(--inno-background)] p-0 text-[var(--inno-text)] shadow-[var(--inno-shadow-panel)]"
		>
			<div className="flex max-h-[82vh] flex-col">
				<div className="flex items-start justify-between gap-3 px-6 pb-3 pt-5">
					<div className="flex min-w-0 items-center gap-3">
						<SkillBadge name={skill.name} category={category} size="md" />
						<div className="min-w-0">
							<h3 className="truncate text-base font-semibold leading-snug text-[var(--inno-text)]" title={skill.name}>
								{friendlyName}
							</h3>
							<div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-[var(--inno-text-subtle)]">
								{metaItems.map((item, idx) => (
									<span key={item} className="inline-flex items-center gap-1.5">
										{idx > 0 ? <span aria-hidden="true">·</span> : null}
										<span>{item}</span>
									</span>
								))}
							</div>
						</div>
					</div>

					<div className="flex shrink-0 items-center gap-3 pt-0.5">
						{onToggleEnabled ? (
							<label className="flex items-center gap-2 text-xs text-[var(--inno-text-muted)]">
								<span>{skill.enabled ? t("common.enabled", "Enabled") : t("common.disabled", "Disabled")}</span>
								<Switch
									checked={skill.enabled}
									onChange={onToggleEnabled}
									aria-label={t("skills.toggleEnable", "Enable or disable skill")}
								/>
							</label>
						) : null}
						<IconButton
							size="xs"
							variant="ghost"
							shape="pill"
							aria-label={t("common.close", "Close")}
							title={t("common.close", "Close")}
							onClick={onClose}
						>
							<X size={16} />
						</IconButton>
					</div>
				</div>

				<div className="inno-stable-scroll flex-1 space-y-4 overflow-y-auto px-6 pb-2">
					<p className="text-sm leading-relaxed text-[var(--inno-text-muted)]">{friendlyDescription}</p>

					{skill.diagnostics.length > 0 ? (
						<div className="rounded-lg bg-[var(--inno-warning-bg)] px-3 py-2 text-xs text-[var(--inno-warning)]">
							{skill.diagnostics.join("；")}
						</div>
					) : null}

					<div className="inno-stable-scroll max-h-[380px] overflow-y-auto rounded-xl bg-[var(--inno-surface-muted)] px-5 py-4">
						<div className="mb-2 flex items-center justify-between gap-2 text-xs text-[var(--inno-text-subtle)]">
							<span>{t("skills.fromSkillMd", "Content from SKILL.md")}</span>
							{onOpenFiles ? (
								<Button variant="ghost" size="compact" shape="pill" onClick={onOpenFiles}>
									<FolderCode size={13} />
									{t("skills.openFiles", "Files & source")}
								</Button>
							) : null}
						</div>

						{isLoadingContent ? (
							<div className="flex flex-col items-center justify-center gap-2.5 py-12 text-xs text-[var(--inno-text-subtle)]">
								<WorkingLogo />
								<span>{t("common.loading", "Loading...")}</span>
							</div>
						) : loadError ? (
							<div className="flex items-center justify-between gap-3 py-4 text-xs text-[var(--inno-danger)]">
								<span className="truncate">{loadError}</span>
								<Button variant="secondary" size="compact" shape="pill" onClick={() => setRetryToken((n) => n + 1)}>
									{t("common.retry", "Retry")}
								</Button>
							</div>
						) : cleanedMarkdown ? (
							<div className="text-sm [&>*:first-child]:mt-0">
								<MarkdownArtifact content={cleanedMarkdown} compact />
							</div>
						) : (
							<div className="py-4 text-xs text-[var(--inno-text-subtle)]">
								{t("skills.noContent", "No additional documentation available")}
							</div>
						)}
					</div>
				</div>

				<div className="flex items-center justify-end gap-2 px-6 pb-5 pt-3">
					{onUse ? (
						<Button variant="primary" size="sm" shape="pill" onClick={onUse}>
							<MessageSquarePlus size={14} />
							{t("skills.useSkill", "Use")}
						</Button>
					) : null}
				</div>
			</div>
		</Dialog>
	);
}
