import { MessageSquarePlus, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { SkillInfo } from "../../types/skills.js";
import { getFriendlySkillDescription, getFriendlySkillName } from "../../i18n/skill-descriptions.js";
import { Button, IconButton } from "../ui/index.js";
import { SkillBadge } from "./SkillGlyph.js";

/** Soft brand-accent pill style so "Use" reads as the primary row action. */
export const SKILL_USE_BUTTON_CLASS =
	"!border-[color-mix(in_srgb,var(--inno-accent)_22%,transparent)] !bg-[var(--inno-accent-soft)] !text-[var(--inno-accent)] hover:!border-[color-mix(in_srgb,var(--inno-accent)_36%,transparent)] hover:!bg-[color-mix(in_srgb,var(--inno-accent)_16%,var(--inno-surface))]";

const SKILL_CARD_BASE =
	"group relative overflow-hidden flex h-full min-w-0 w-full cursor-pointer items-center gap-3.5 rounded-lg border bg-[var(--inno-surface)] px-3.5 py-3 text-left transition-[background-color,border-color] duration-[var(--inno-dur-ui)] ease-[var(--inno-ease-out)] focus-visible:outline-none focus-visible:border-[var(--inno-border-strong)]";

export function InstalledSkillRow({
	skill,
	category,
	onOpen,
	onUse,
	onRemove,
}: {
	skill: SkillInfo;
	category: string;
	onOpen: () => void;
	onUse: () => void;
	onRemove: () => void;
}) {
	const { t, i18n } = useTranslation();
	const friendlyName = getFriendlySkillName(skill.name, i18n.language);
	const friendlyDescription = getFriendlySkillDescription(skill.name, i18n.language)
		|| skill.description
		|| t("skills.noDescription");

	return (
		<div
			role="button"
			tabIndex={0}
			onClick={onOpen}
			onKeyDown={(e) => {
				if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
					e.preventDefault();
					onOpen();
				}
			}}
			className={`${SKILL_CARD_BASE} border-[var(--inno-border)] hover:border-[var(--inno-border-strong)] hover:bg-[var(--inno-surface-raised)]${!skill.enabled ? " opacity-75" : ""}`}
		>
			<SkillBadge name={skill.name} category={category} size="md" />

			<div className="min-w-0 flex-1">
				<div className="flex min-w-0 items-center gap-2">
					<span className="truncate text-sm font-semibold text-[var(--inno-text)]" title={skill.name}>
						{friendlyName}
					</span>
					{!skill.enabled ? (
						<span className="shrink-0 rounded-full bg-[var(--inno-chip-bg)] px-2 py-0.5 text-xs text-[var(--inno-text-subtle)]">
							{t("common.disabled", "Disabled")}
						</span>
					) : null}
				</div>

				<p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--inno-text-subtle)]">
					{friendlyDescription}
				</p>
			</div>

			<div className="flex shrink-0 items-center gap-1 self-center" onClick={(e) => e.stopPropagation()}>
				<IconButton
					size="xs"
					variant="ghost"
					shape="pill"
					className="text-[var(--inno-danger)] opacity-0 transition-opacity duration-[var(--inno-dur-ui)] group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100"
					aria-label={t("common.delete", "Delete")}
					title={t("common.delete", "Delete")}
					onClick={onRemove}
				>
					<Trash2 size={14} />
				</IconButton>
				<Button
					size="xs"
					variant="secondary"
					shape="pill"
					className={`shrink-0 ${SKILL_USE_BUTTON_CLASS}`}
					onClick={onUse}
				>
					<MessageSquarePlus size={13} />
					<span>{t("skills.useSkill", "Use")}</span>
				</Button>
			</div>
		</div>
	);
}
