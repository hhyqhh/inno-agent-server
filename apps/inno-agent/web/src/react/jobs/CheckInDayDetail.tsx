import { Check, Circle, CircleAlert, SkipForward } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { CheckInHistoryDay, CheckInOccurrence, CheckInStatus } from "../../types/checkins.js";
import { Button } from "../ui/index.js";
import { Spinner } from "../ui/Spinner.js";
import { CheckInProgressRing } from "./CheckInProgressRing.js";

interface CheckInDayDetailProps {
	selectedDate: string;
	today: string;
	timezone: string;
	todayStatus: CheckInStatus | null;
	historyDay?: CheckInHistoryDay;
	runningOccurrenceId: string | null;
	onRunOccurrence: (occurrence: CheckInOccurrence) => void;
}

function formatTime(iso: string, timezone: string, locale: string): string {
	try {
		return new Date(iso).toLocaleTimeString(locale, {
			timeZone: timezone,
			hour: "2-digit",
			minute: "2-digit",
			hour12: false,
		});
	} catch {
		return iso;
	}
}

function StatusIcon({ status }: { status: CheckInOccurrence["status"] }) {
	if (status === "success") return <Check size={14} className="shrink-0 text-[var(--inno-success)]" />;
	if (status === "error") return <CircleAlert size={14} className="shrink-0 text-[var(--inno-danger)]" />;
	if (status === "skipped") return <SkipForward size={14} className="shrink-0 text-[var(--inno-text-subtle)]" />;
	return <Circle size={14} className="shrink-0 text-[var(--inno-text-subtle)]" />;
}

export function CheckInDayDetail({
	selectedDate,
	today,
	timezone,
	todayStatus,
	historyDay,
	runningOccurrenceId,
	onRunOccurrence,
}: CheckInDayDetailProps) {
	const { t, i18n } = useTranslation();
	const isToday = selectedDate === today;

	if (isToday && todayStatus) {
		const occurrences = todayStatus.jobs.flatMap((job) => job.occurrences);
		const completed = todayStatus.dayStatus === "completed";
		const summaryText = todayStatus.dayStatus === "no_tasks"
			? t("jobs.checkIn.noTasks")
			: completed
				? t("jobs.checkIn.todayCompleted")
				: t("jobs.checkIn.inProgress");

		return (
			<div className="mt-4 border-t border-[var(--inno-border)] pt-4">
				<div className="mb-2.5 flex items-center justify-between gap-3">
					<div className="flex items-center gap-2 text-xs">
						<span className="text-sm font-semibold text-[var(--inno-text)]">{selectedDate ? t("jobs.checkIn.dateWithToday", { date: selectedDate, today: t("common.today") }) : null}</span>
						<span className={completed ? "text-[var(--inno-success)]" : "text-[var(--inno-text-subtle)]"}>
							{summaryText}
						</span>
					</div>
					{todayStatus.dayStatus !== "no_tasks" ? (
						<CheckInProgressRing
							done={todayStatus.completedCount}
							total={todayStatus.requiredCount}
							completed={completed}
						/>
					) : null}
				</div>

				{occurrences.length === 0 ? (
					<div className="py-1 text-xs text-[var(--inno-text-subtle)]">{t("jobs.checkIn.noTasks")}</div>
				) : (
					<div className="flex flex-col gap-1">
						{occurrences.map((occ) => {
							const isRunning = runningOccurrenceId === occ.occurrenceId;
							const canRun = occ.status === "pending" || occ.status === "error";
							return (
								<div
									key={occ.occurrenceId}
									className="flex items-center justify-between gap-3 rounded-lg bg-[var(--inno-surface-muted)] px-2.5 py-2 text-xs"
								>
									<div className="flex min-w-0 items-center gap-2.5">
										<StatusIcon status={occ.status} />
										<span className="shrink-0 font-mono tabular-nums text-[var(--inno-text-subtle)]">
											{formatTime(occ.scheduledAt, timezone, i18n.language)}
										</span>
										<span className="truncate font-medium text-[var(--inno-text)]">{occ.jobName}</span>
									</div>

									<div className="flex shrink-0 items-center gap-2">
										{occ.status === "success" ? (
											<span className="text-[var(--inno-success)]">{t("jobs.checkIn.slotSuccess")}</span>
										) : occ.status === "skipped" ? (
											<span className="text-[var(--inno-text-subtle)]">{t("jobs.checkIn.slotSkipped")}</span>
										) : (
											<>
												<span className={occ.status === "error" ? "text-[var(--inno-danger)]" : "text-[var(--inno-text-subtle)]"}>
													{occ.status === "error" ? t("jobs.checkIn.slotFailed") : t("jobs.checkIn.slotPending")}
												</span>
												{canRun ? (
													<Button
														variant="secondary"
														size="compact"
														disabled={Boolean(runningOccurrenceId)}
														onClick={() => onRunOccurrence(occ)}
														className="h-6 whitespace-nowrap px-2 text-xs"
													>
														{isRunning ? <Spinner size={12} /> : null}
														<span>{isRunning ? t("jobs.actions.running") : occ.status === "error" ? t("jobs.checkIn.retry") : t("jobs.checkIn.runNow")}</span>
													</Button>
												) : null}
											</>
										)}
									</div>
								</div>
							);
						})}
					</div>
				)}
			</div>
		);
	}

	const count = historyDay?.completedCount ?? 0;
	const total = historyDay?.totalCount ?? 0;
	const checkedIn = Boolean(historyDay?.checkedIn);

	return (
		<div className="mt-4 border-t border-[var(--inno-border)] pt-4">
			<div className="mb-2.5 flex items-center justify-between gap-3">
				<div className="flex items-center gap-2 text-xs">
					<span className="text-sm font-semibold text-[var(--inno-text)]">{selectedDate}</span>
					<span className={checkedIn ? "text-[var(--inno-success)]" : "text-[var(--inno-text-subtle)]"}>
						{checkedIn ? t("jobs.checkIn.completedCheckIn") : count > 0 ? t("jobs.checkIn.partial") : t("jobs.checkIn.notCheckedIn")}
					</span>
				</div>
				{total > 0 ? <CheckInProgressRing done={count} total={total} completed={checkedIn} /> : null}
			</div>

			{!historyDay || historyDay.items.length === 0 ? (
				<div className="py-1 text-xs text-[var(--inno-text-subtle)]">
					{checkedIn ? t("jobs.checkIn.historyCompleted") : t("jobs.checkIn.historyEmpty")}
				</div>
			) : (
				<div className="flex flex-col gap-1">
					{historyDay.items.map((item) => (
						<div
							key={item.occurrenceId}
							className="flex items-center justify-between gap-3 rounded-lg bg-[var(--inno-surface-muted)] px-2.5 py-2 text-xs"
						>
							<div className="flex min-w-0 items-center gap-2.5">
								<StatusIcon status={item.status} />
								<span className="shrink-0 font-mono tabular-nums text-[var(--inno-text-subtle)]">
									{formatTime(item.scheduledAt, timezone, i18n.language)}
								</span>
								<span className="truncate font-medium text-[var(--inno-text)]">{item.jobName}</span>
							</div>
							<span
								className={
									item.status === "success"
										? "text-[var(--inno-success)]"
										: item.status === "error"
											? "text-[var(--inno-danger)]"
											: "text-[var(--inno-text-subtle)]"
								}
							>
								{item.status === "success"
									? t("jobs.checkIn.slotSuccess")
									: item.status === "error"
										? t("jobs.checkIn.slotFailed")
										: item.status === "skipped"
											? t("jobs.checkIn.slotSkipped")
											: t("jobs.checkIn.slotPending")}
							</span>
						</div>
					))}
				</div>
			)}
		</div>
	);
}
