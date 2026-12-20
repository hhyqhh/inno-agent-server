import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getCheckInHistory, getCheckInStatus } from "../../api/checkins.js";
import type { CheckInHistoryDay, CheckInOccurrence, CheckInStatus } from "../../types/checkins.js";
import { jobsStore } from "../../stores/jobs-store.js";
import { findJobById, runJobInConversation } from "./runJobInConversation.js";
import { CheckInCardBodySkeleton } from "../ui/index.js";
import { pushNotice } from "../ui/index.js";
import { CheckInHeatmap, type CheckInFilterMode, type CheckInRange } from "./CheckInHeatmap.js";
import { CheckInDayDetail } from "./CheckInDayDetail.js";

interface CheckInCardProps {
	onStatusChange?: (status: CheckInStatus) => void;
	refreshSignal?: number;
}

const RANGE_OPTIONS: Array<{ value: CheckInRange; labelKey: string }> = [
	{ value: "7d", labelKey: "jobs.checkIn.range7d" },
	{ value: "30d", labelKey: "jobs.checkIn.range30d" },
	{ value: "1y", labelKey: "jobs.checkIn.range1y" },
];

const MODE_OPTIONS: Array<{ value: CheckInFilterMode; labelKey: string }> = [
	{ value: "all", labelKey: "jobs.checkIn.modeAll" },
	{ value: "checkin", labelKey: "jobs.checkIn.modeCheckIn" },
];

function localTodayKey(): string {
	const now = new Date();
	const y = now.getFullYear();
	const m = String(now.getMonth() + 1).padStart(2, "0");
	const d = String(now.getDate()).padStart(2, "0");
	return `${y}-${m}-${d}`;
}

export function CheckInCard({ onStatusChange, refreshSignal }: CheckInCardProps) {
	const { t } = useTranslation();
	const [status, setStatus] = useState<CheckInStatus | null>(null);
	const [history, setHistory] = useState<CheckInHistoryDay[]>([]);
	const [isLoading, setIsLoading] = useState(true);
	const [range, setRange] = useState<CheckInRange>("1y");
	const [mode, setMode] = useState<CheckInFilterMode>("all");
	const [selectedDate, setSelectedDate] = useState<string>(localTodayKey);
	const [runningOccurrenceId, setRunningOccurrenceId] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const lastDayStatus = useRef<CheckInStatus["dayStatus"] | null>(null);

	const applyStatus = useCallback((next: CheckInStatus): void => {
		if (lastDayStatus.current !== null && lastDayStatus.current !== "completed" && next.dayStatus === "completed") {
			pushNotice({
				id: "checkin-auto-completed",
				tone: "success",
				title: t("jobs.checkIn.autoCompleted"),
				duration: 3800,
			});
		}
		lastDayStatus.current = next.dayStatus;
		onStatusChange?.(next);
		setStatus(next);
		setSelectedDate((prev) => prev || next.today);
	}, [onStatusChange, t]);

	const refresh = useCallback(async (): Promise<void> => {
		try {
			const [nextStatus, nextHistory] = await Promise.all([
				getCheckInStatus(),
				getCheckInHistory().catch(() => [] as CheckInHistoryDay[]),
			]);
			applyStatus(nextStatus);
			setHistory(nextHistory);
			setError(null);
		} catch (err) {
			setError(err instanceof Error ? err.message : String(err));
		} finally {
			setIsLoading(false);
		}
	}, [applyStatus]);

	useEffect(() => {
		void refresh();
		const timer = setInterval(() => void refresh(), 15_000);
		const unsubscribe = jobsStore.on("change", () => void refresh());
		return () => {
			clearInterval(timer);
			unsubscribe();
		};
	}, [refresh, refreshSignal]);

	const today = status?.today ?? localTodayKey();
	const timezone = status?.timezone ?? "Asia/Shanghai";

	const historyByDate = useMemo(() => {
		const map = new Map<string, CheckInHistoryDay>();
		for (const day of history) {
			map.set(day.date, day);
		}
		if (status) {
			const occurrences = status.jobs.flatMap((job) => job.occurrences);
			map.set(status.today, {
				date: status.today,
				checkedIn: status.todayCheckedIn,
				checkedInAt: status.checkedInAt,
				completedCount: status.completedCount,
				totalCount: status.requiredCount,
				items: occurrences.map((occ) => ({
					occurrenceId: occ.occurrenceId,
					jobId: occ.jobId,
					jobName: occ.jobName,
					scheduledAt: occ.scheduledAt,
					status: occ.status,
					error: occ.error,
				})),
			});
		}
		return map;
	}, [history, status]);

	async function runOccurrence(occurrence: CheckInOccurrence): Promise<void> {
		if (runningOccurrenceId) return;
		setRunningOccurrenceId(occurrence.occurrenceId);
		setError(null);
		try {
			const job = await findJobById(occurrence.jobId);
			if (!job) {
				setError(t("jobs.errors.jobNotFound"));
				return;
			}
			await runJobInConversation(job, t, occurrence.occurrenceId);
			await refresh();
		} catch (err) {
			setError(err instanceof Error ? err.message : String(err));
			await refresh();
		} finally {
			setRunningOccurrenceId(null);
		}
	}

	const headerStatusText = !status
		? ""
		: status.dayStatus === "no_tasks"
			? t("jobs.checkIn.noTasks")
			: status.todayCheckedIn
				? t("jobs.checkIn.todayCheckedIn", { completed: status.completedCount, required: status.requiredCount })
				: t("jobs.checkIn.todayProgress", { completed: status.completedCount, required: status.requiredCount });

	return (
		<section
			className="rounded-xl border border-[var(--inno-border)] bg-[var(--inno-surface)] p-5"
			aria-live="polite"
		>
			{/* 顶部单行：标题 + 今日状态 + 统计 + 时间范围与维度切换 */}
			<div className="mb-4 flex flex-wrap items-center justify-between gap-3">
				<div className="flex items-center gap-2.5">
					<h2 className="text-sm font-semibold text-[var(--inno-text)]">{t("jobs.checkIn.cardTitle")}</h2>
					{headerStatusText ? (
						<span className={`text-xs ${status?.todayCheckedIn ? "text-[var(--inno-success)]" : "text-[var(--inno-text-subtle)]"}`}>
							{headerStatusText}
						</span>
					) : null}
				</div>

				<div className="flex flex-wrap items-center gap-3 text-xs text-[var(--inno-text-subtle)]">
					<span>
						{t("jobs.checkIn.currentStreakPrefix")} <strong className="font-semibold tabular-nums text-[var(--inno-text)]">{status?.currentStreak ?? 0}</strong> {t("jobs.checkIn.daysUnit")}
					</span>
					<span>
						{t("jobs.checkIn.totalCountPrefix")} <strong className="font-semibold tabular-nums text-[var(--inno-text)]">{status?.totalCount ?? 0}</strong> {t("jobs.checkIn.daysUnit")}
					</span>
					<span>
						{t("jobs.checkIn.longestStreakPrefix")} <strong className="font-semibold tabular-nums text-[var(--inno-text)]">{status?.longestStreak ?? 0}</strong> {t("jobs.checkIn.daysUnit")}
					</span>
					<span className="h-3 w-px bg-[var(--inno-border)]" />

					{/* 时间范围：7天 / 1个月 / 1年 */}
					<div className="flex items-center gap-0.5 rounded-full bg-[var(--inno-surface-muted)] p-0.5">
						{RANGE_OPTIONS.map((opt) => {
							const active = range === opt.value;
							return (
								<button
									key={opt.value}
									type="button"
									onClick={() => setRange(opt.value)}
									className={`cursor-pointer rounded-full px-2.5 py-0.5 transition-colors ${
										active
											? "bg-[var(--inno-surface)] font-medium text-[var(--inno-text)]"
											: "text-[var(--inno-text-subtle)] hover:text-[var(--inno-text)]"
									}`}
								>
									{t(opt.labelKey)}
								</button>
							);
						})}
					</div>

					{/* 维度切换：全部 / 仅打卡 */}
					<div className="flex items-center gap-1">
						{MODE_OPTIONS.map((opt) => {
							const active = mode === opt.value;
							return (
								<button
									key={opt.value}
									type="button"
									onClick={() => setMode(opt.value)}
									className={`cursor-pointer rounded-full px-2 py-0.5 transition-colors ${
										active
											? "bg-[var(--inno-surface-muted)] font-medium text-[var(--inno-text)]"
											: "text-[var(--inno-text-subtle)] hover:text-[var(--inno-text)]"
									}`}
								>
									{t(opt.labelKey)}
								</button>
							);
						})}
					</div>
				</div>
			</div>

			{isLoading && !status ? (
				<CheckInCardBodySkeleton />
			) : (
				<>
					<CheckInHeatmap
						today={today}
						range={range}
						mode={mode}
						selectedDate={selectedDate}
						historyByDate={historyByDate}
						onSelectDate={setSelectedDate}
					/>

					<CheckInDayDetail
						selectedDate={selectedDate}
						today={today}
						timezone={timezone}
						todayStatus={status}
						historyDay={historyByDate.get(selectedDate)}
						runningOccurrenceId={runningOccurrenceId}
						onRunOccurrence={(occ) => void runOccurrence(occ)}
					/>
				</>
			)}

			{error ? (
				<div className="mt-3 text-xs text-[var(--inno-danger)]">{error}</div>
			) : null}
		</section>
	);
}
