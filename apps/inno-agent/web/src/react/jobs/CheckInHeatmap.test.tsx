// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CheckInHeatmap } from "./CheckInHeatmap.js";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, options?: { date?: string; count?: number }) =>
			key === "jobs.checkIn.executionTimes" ? `${options?.date}:${options?.count}` : key,
	}),
}));

afterEach(cleanup);

describe("CheckInHeatmap", () => {
	it("includes today and the current week in the 52-week view on a Wednesday", () => {
		const today = "2026-12-16";
		const { container } = render(
			<CheckInHeatmap
				today={today}
				range="1y"
				mode="all"
				selectedDate={today}
				historyByDate={new Map([[today, {
					date: today,
					checkedIn: true,
					completedCount: 3,
					totalCount: 3,
					items: [],
				}]])}
				onSelectDate={() => undefined}
			/>,
		);

		const cells = [...container.querySelectorAll<HTMLButtonElement>("button")];
		expect(cells).toHaveLength(52 * 7);
		const titles = cells.map((cell) => cell.title);
		expect(titles).toContain(`${today}:3`);
		expect(titles[0]).toBe("2025-12-22:0");
		expect(titles.at(-1)).toBe("2026-12-20");
		expect(cells.at(-1)?.disabled).toBe(true);
	});
});
