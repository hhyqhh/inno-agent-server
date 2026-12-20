import { useTranslation } from "react-i18next";
import type { JobRunRecord } from "../../types/jobs.js";
import { JobRunHistorySkeleton } from "../ui/index.js";

interface JobRunHistoryListProps {
	runs: JobRunRecord[];
	isLoading: boolean;
}

function formatRunTime(iso: string, locale: string): string {
	try {
		return new Date(iso).toLocaleString(locale, {
			month: "numeric",
			day: "numeric",
			hour: "2-digit",
			minute: "2-digit",
			hour12: false,
		});
	} catch {
		return iso;
	}
}

function formatDuration(ms?: number): string {
	if (ms == null) return "-";
	if (ms < 1000) return `${ms}ms`;
	return `${(ms / 1000).toFixed(1)}s`;
}

export function JobRunHistoryList({ runs, isLoading }: JobRunHistoryListProps) {
	const { t, i18n } = useTranslation();
	if (isLoading && runs.length === 0) {
		return <JobRunHistorySkeleton />;
	}

	if (runs.length === 0) {
		return (
			<div className="rounded-xl border border-[var(--inno-border)] bg-[var(--inno-surface)] py-12 text-center text-xs text-[var(--inno-text-subtle)]">
				{t("jobs.runs.empty")}
			</div>
		);
	}

	return (
		<div className="divide-y divide-[var(--inno-border)] overflow-hidden rounded-xl border border-[var(--inno-border)] bg-[var(--inno-surface)]">
			{runs.map((run) => {
				const dotColor = run.status === "success"
					? "bg-[var(--inno-success)]"
					: run.status === "error"
						? "bg-[var(--inno-danger)]"
						: run.status === "running"
							? "bg-[var(--inno-accent)]"
							: "bg-[var(--inno-text-subtle)]";
				const statusLabel = run.status === "success"
					? t("jobs.runs.statusSuccess")
					: run.status === "error"
						? t("jobs.runs.statusError")
						: run.status === "running"
							? t("jobs.runs.statusRunning")
							: t("jobs.runs.statusSkipped");
				const triggerLabel = run.trigger === "manual" ? t("jobs.runs.triggerManual") : run.trigger === "api" ? "API" : t("jobs.runs.triggerScheduled");
				const detail = run.error || run.outputPreview;

				return (
					<div key={run.id} className="space-y-1 px-4 py-3">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<div className="flex min-w-0 items-center gap-2">
								<span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotColor}`} />
								<span className="truncate text-sm font-medium text-[var(--inno-text)]">{run.jobName}</span>
								<span className="shrink-0 text-xs text-[var(--inno-text-subtle)]">
									{statusLabel} · {triggerLabel}
								</span>
							</div>
							<div className="flex shrink-0 items-center gap-3 text-xs tabular-nums text-[var(--inno-text-subtle)]">
								{run.pushedToChannel ? <span>{run.pushedToChannel}</span> : null}
								<span>{formatDuration(run.durationMs)}</span>
								<span>{formatRunTime(run.startedAt, i18n.language)}</span>
							</div>
						</div>
						{detail ? (
							<p className={`line-clamp-2 pl-3.5 text-xs ${run.error ? "text-[var(--inno-danger)]" : "text-[var(--inno-text-muted)]"}`}>
								{detail}
							</p>
						) : null}
					</div>
				);
			})}
		</div>
	);
}
