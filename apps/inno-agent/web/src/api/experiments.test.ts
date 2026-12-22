import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock("./client.js", () => ({ apiFetch }));

import { createExperiment, deleteExperiment, getExperiment, listExperiments, updateExperiment } from "./experiments.js";

beforeEach(() => apiFetch.mockReset());

describe("experiment API", () => {
	it("encodes list filters and unwraps records", async () => {
		apiFetch.mockResolvedValue({ experiments: [{ id: "a" }] });
		expect(await listExperiments({ query: "acid & base", status: "completed", limit: 25 })).toEqual([{ id: "a" }]);
		expect(apiFetch).toHaveBeenCalledWith("/api/experiments?query=acid+%26+base&status=completed&limit=25");
	});

	it("uses resource-scoped CRUD requests and JSON bodies", async () => {
		apiFetch.mockResolvedValue({ id: "a/b" });
		await getExperiment("a/b");
		expect(apiFetch).toHaveBeenLastCalledWith("/api/experiments/a%2Fb");
		await createExperiment({ title: "T", objective: "O" });
		expect(apiFetch).toHaveBeenLastCalledWith("/api/experiments", { method: "POST", body: JSON.stringify({ title: "T", objective: "O" }) });
		await updateExperiment("a/b", { expectedVersion: 3, status: "completed" });
		expect(apiFetch).toHaveBeenLastCalledWith("/api/experiments/a%2Fb", { method: "PATCH", body: JSON.stringify({ expectedVersion: 3, status: "completed" }) });
		await deleteExperiment("a/b");
		expect(apiFetch).toHaveBeenLastCalledWith("/api/experiments/a%2Fb", { method: "DELETE" });
	});
});
