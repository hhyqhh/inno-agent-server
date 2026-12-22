import { describe, expect, it } from "vitest";
import { InMemoryExperimentBackend } from "./backend.js";
import { ExperimentConflictError } from "./types.js";
import { validateExperimentCreate, validateExperimentPatch } from "./validation.js";

const input = {
	title: "Ester hydrolysis",
	objective: "Measure conversion over time",
	conditions: [{ name: "temperature", value: "25", unit: "°C" }],
	tags: ["kinetics"],
};

describe("experiment memory", () => {
	it("creates, searches, updates and deletes structured records", async () => {
		const backend = new InMemoryExperimentBackend();
		const { record } = await backend.create(input);
		expect(record.status).toBe("planned");
		expect(record.version).toBe(1);
		expect(await backend.list({ query: "KINETICS" })).toHaveLength(1);
		expect(await backend.list({ status: "completed" })).toHaveLength(0);

		const updated = await backend.update(record.id, {
			expectedVersion: 1,
			status: "running",
			observations: "00:00 solution remained colorless",
		});
		expect(updated?.record.version).toBe(2);
		expect(updated?.record.conditions).toEqual(input.conditions);
		await expect(backend.update(record.id, { expectedVersion: 1, status: "failed" })).rejects.toBeInstanceOf(ExperimentConflictError);
		expect(await backend.delete(record.id)).toBe(true);
		expect(await backend.get(record.id)).toBeNull();
	});

	it("deduplicates durable create and update operations", async () => {
		const backend = new InMemoryExperimentBackend();
		const first = await backend.create(input, "session:call-1");
		const replay = await backend.create(input, "session:call-1");
		expect(replay.record.id).toBe(first.record.id);
		expect(replay.duplicate).toBe(true);
		expect(await backend.list()).toHaveLength(1);

		const updated = await backend.update(first.record.id, { expectedVersion: 1, status: "completed" }, "session:call-2");
		const updateReplay = await backend.update(first.record.id, { expectedVersion: 1, status: "failed" }, "session:call-2");
		expect(updated?.record.status).toBe("completed");
		expect(updateReplay?.record.status).toBe("completed");
		expect(updateReplay?.duplicate).toBe(true);
		expect((await backend.get(first.record.id))?.status).toBe("completed");
	});
});

describe("experiment input validation", () => {
	it("validates bounded structures and HTTPS references", () => {
		expect(validateExperimentCreate({
			...input,
			references: [{ kind: "doi", value: "10.1021/example" }],
		}).references).toHaveLength(1);
		expect(() => validateExperimentCreate({ title: "", objective: "x" })).toThrow("title is required");
		expect(() => validateExperimentCreate({
			...input,
			references: [{ kind: "url", value: "javascript:alert(1)" }],
		})).toThrow("must use HTTPS");
		expect(validateExperimentPatch({ expectedVersion: 2, observations: "precipitate formed" }).expectedVersion).toBe(2);
		expect(() => validateExperimentPatch({ expectedVersion: 0, status: "failed" })).toThrow("positive integer");
	});
});
