import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ExperimentRecord } from "../types/experiments.js";

const mocks = vi.hoisted(() => ({
	listExperiments: vi.fn(),
	getExperiment: vi.fn(),
	createExperiment: vi.fn(),
	updateExperiment: vi.fn(),
	deleteExperiment: vi.fn(),
}));

vi.mock("../api/experiments.js", () => mocks);

import { experimentStore } from "./experiment-store.js";

function record(id: string, version = 1): ExperimentRecord {
	return {
		id,
		title: `Experiment ${id}`,
		status: "running",
		objective: "Measure esterification yield",
		hypothesis: "Higher temperature increases the initial rate",
		protocol: "Follow the approved SOP",
		conditions: [{ name: "Temperature", value: "25", unit: "°C" }],
		observations: "Clear solution",
		results: "Awaiting analysis",
		conclusion: "",
		tags: ["esterification"],
		references: [{ kind: "doi", value: "10.1000/example" }],
		version,
		createdAt: "2026-12-20T00:00:00.000Z",
		updatedAt: "2026-12-20T00:00:00.000Z",
	};
}

describe("experimentStore", () => {
	beforeEach(() => {
		experimentStore.experiments = [];
		experimentStore.selected = null;
		experimentStore.isLoading = false;
		experimentStore.isSaving = false;
		experimentStore.hasLoaded = false;
		experimentStore.error = null;
		for (const mock of Object.values(mocks)) mock.mockReset();
	});

	it("loads bounded records and applies search filters", async () => {
		mocks.listExperiments.mockResolvedValue([record("a")]);
		await experimentStore.search(" ester ", "running");
		expect(mocks.listExperiments).toHaveBeenCalledWith({ limit: 100, query: "ester", status: "running" });
		expect(experimentStore.experiments.map((item) => item.id)).toEqual(["a"]);
		expect(experimentStore.hasLoaded).toBe(true);
	});

	it("keeps the newest search when responses arrive out of order", async () => {
		let resolveFirst!: (records: ExperimentRecord[]) => void;
		let resolveSecond!: (records: ExperimentRecord[]) => void;
		mocks.listExperiments
			.mockImplementationOnce(() => new Promise<ExperimentRecord[]>((resolve) => { resolveFirst = resolve; }))
			.mockImplementationOnce(() => new Promise<ExperimentRecord[]>((resolve) => { resolveSecond = resolve; }));
		const first = experimentStore.search("old");
		const second = experimentStore.search("new");
		resolveSecond([record("new")]);
		await second;
		resolveFirst([record("old")]);
		await first;
		expect(experimentStore.experiments.map((item) => item.id)).toEqual(["new"]);
		expect(experimentStore.isLoading).toBe(false);
	});

	it("creates and selects a record", async () => {
		mocks.createExperiment.mockResolvedValue(record("new"));
		const created = await experimentStore.create({ title: "New", objective: "Objective" });
		expect(created.id).toBe("new");
		expect(experimentStore.selected?.id).toBe("new");
		expect(experimentStore.experiments[0]?.id).toBe("new");
	});

	it("replaces a record after a versioned update", async () => {
		experimentStore.experiments = [record("a")];
		experimentStore.selected = record("a");
		mocks.updateExperiment.mockResolvedValue(record("a", 2));
		await experimentStore.update("a", { results: "72% yield", expectedVersion: 1 });
		expect(mocks.updateExperiment).toHaveBeenCalledWith("a", { results: "72% yield", expectedVersion: 1 });
		expect(experimentStore.selected?.version).toBe(2);
		expect(experimentStore.experiments[0]?.version).toBe(2);
	});

	it("keeps records and exposes an update failure", async () => {
		experimentStore.experiments = [record("a")];
		mocks.updateExperiment.mockRejectedValue(new Error("Version conflict"));
		await expect(experimentStore.update("a", { expectedVersion: 1 })).rejects.toThrow("Version conflict");
		expect(experimentStore.experiments).toHaveLength(1);
		expect(experimentStore.error).toBe("Version conflict");
		expect(experimentStore.isSaving).toBe(false);
	});

	it("selects a record and clears selection after deletion", async () => {
		mocks.getExperiment.mockResolvedValue(record("a"));
		mocks.deleteExperiment.mockResolvedValue(undefined);
		experimentStore.experiments = [record("a")];
		await experimentStore.select("a");
		expect(experimentStore.selected?.id).toBe("a");
		await experimentStore.remove("a");
		expect(experimentStore.selected).toBeNull();
		expect(experimentStore.experiments).toEqual([]);
	});
});
