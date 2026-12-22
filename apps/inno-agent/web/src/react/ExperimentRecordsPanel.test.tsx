// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { experimentStore } from "../stores/experiment-store.js";
import type { ExperimentRecord } from "../types/experiments.js";
import { ExperimentRecordsPanel } from "./ExperimentRecordsPanel.js";
import { TooltipProvider } from "./ui/index.js";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }),
}));

const record: ExperimentRecord = {
	id: "exp-1",
	title: "Esterification kinetics",
	status: "running",
	objective: "Measure the reaction rate",
	hypothesis: "Temperature changes the rate",
	protocol: "Follow the approved SOP",
	conditions: [{ name: "Temperature", value: "25", unit: "°C" }],
	observations: "The solution remained clear",
	results: "Samples are awaiting analysis",
	conclusion: "",
	tags: ["kinetics"],
	references: [{ kind: "doi", value: "10.1000/example", label: "Method paper" }],
	version: 2,
	createdAt: "2026-12-20T00:00:00.000Z",
	updatedAt: "2026-12-20T00:00:00.000Z",
};

beforeEach(() => {
	experimentStore.experiments = [record];
	experimentStore.selected = record;
	experimentStore.isLoading = false;
	experimentStore.isSaving = false;
	experimentStore.hasLoaded = true;
	experimentStore.error = null;
	vi.spyOn(experimentStore, "load").mockResolvedValue(undefined);
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

describe("ExperimentRecordsPanel", () => {
	it("renders the complete record and a resolvable DOI reference", () => {
		render(<TooltipProvider><ExperimentRecordsPanel /></TooltipProvider>);
		expect(screen.getAllByText("Esterification kinetics").length).toBeGreaterThan(0);
		expect(screen.getByText("The solution remained clear")).toBeTruthy();
		expect(screen.getByText("25 °C")).toBeTruthy();
		expect(screen.getByRole("link", { name: "Method paper" }).getAttribute("href")).toBe("https://doi.org/10.1000%2Fexample");
	});

	it("opens a blank create form", () => {
		render(<TooltipProvider><ExperimentRecordsPanel /></TooltipProvider>);
		fireEvent.click(screen.getAllByRole("button", { name: /experiments.new/ })[0]!);
		expect(screen.getByRole("dialog", { name: "experiments.form.newTitle" })).toBeTruthy();
		expect(screen.getAllByText("experiments.form.protocol").length).toBeGreaterThan(0);
	});

	it("keeps status options inside the native top-layer dialog", () => {
		render(<TooltipProvider><ExperimentRecordsPanel /></TooltipProvider>);
		fireEvent.click(screen.getAllByRole("button", { name: /experiments.new/ })[0]!);
		const dialog = screen.getByRole("dialog", { name: "experiments.form.newTitle" });
		fireEvent.click(screen.getByRole("combobox", { name: "experiments.form.status" }));
		const option = screen.getByRole("option", { name: "experiments.status.running" });
		expect(dialog.contains(option)).toBe(true);
		fireEvent.click(option);
		expect(screen.getByRole("combobox", { name: "experiments.form.status" }).textContent).toContain("experiments.status.running");
	});
});
