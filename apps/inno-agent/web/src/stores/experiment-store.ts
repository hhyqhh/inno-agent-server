import { EventEmitter } from "./event-emitter.js";
import {
	createExperiment,
	deleteExperiment,
	getExperiment,
	listExperiments,
	updateExperiment,
} from "../api/experiments.js";
import type {
	ExperimentCreateInput,
	ExperimentListOptions,
	ExperimentRecord,
	ExperimentUpdateInput,
	ExperimentStatus,
} from "../types/experiments.js";

interface ExperimentStoreEvents {
	change: void;
}

class ExperimentStoreImpl extends EventEmitter<ExperimentStoreEvents> {
	experiments: ExperimentRecord[] = [];
	selected: ExperimentRecord | null = null;
	isLoading = false;
	isSaving = false;
	hasLoaded = false;
	error: string | null = null;
	private loadRequest = 0;

	async load(options: ExperimentListOptions = {}): Promise<void> {
		const request = ++this.loadRequest;
		this.isLoading = true;
		this.error = null;
		this.emit("change", undefined);
		try {
			const records = await listExperiments({ limit: 100, ...options });
			if (request !== this.loadRequest) return;
			this.experiments = records;
			this.hasLoaded = true;
			if (this.selected) {
				this.selected = this.experiments.find((item) => item.id === this.selected?.id) ?? this.selected;
			}
		} catch (error) {
			if (request === this.loadRequest) this.error = error instanceof Error ? error.message : String(error);
			throw error;
		} finally {
			if (request === this.loadRequest) {
				this.isLoading = false;
				this.emit("change", undefined);
			}
		}
	}

	async search(query: string, status?: ExperimentStatus): Promise<void> {
		return this.load({ ...(query.trim() ? { query: query.trim() } : {}), ...(status ? { status } : {}) });
	}

	async select(id: string): Promise<ExperimentRecord | null> {
		this.error = null;
		try {
			this.selected = await getExperiment(id);
			this.emit("change", undefined);
			return this.selected;
		} catch (error) {
			this.error = error instanceof Error ? error.message : String(error);
			this.emit("change", undefined);
			return null;
		}
	}

	clearSelection(): void {
		this.selected = null;
		this.emit("change", undefined);
	}

	async create(input: ExperimentCreateInput): Promise<ExperimentRecord> {
		this.isSaving = true;
		this.error = null;
		this.emit("change", undefined);
		try {
			const record = await createExperiment(input);
			this.experiments = [record, ...this.experiments];
			this.selected = record;
			this.hasLoaded = true;
			return record;
		} catch (error) {
			this.error = error instanceof Error ? error.message : String(error);
			throw error;
		} finally {
			this.isSaving = false;
			this.emit("change", undefined);
		}
	}

	async update(id: string, input: ExperimentUpdateInput): Promise<ExperimentRecord> {
		this.isSaving = true;
		this.error = null;
		this.emit("change", undefined);
		try {
			const record = await updateExperiment(id, input);
			this.experiments = this.experiments.map((item) => item.id === id ? record : item);
			this.selected = record;
			return record;
		} catch (error) {
			this.error = error instanceof Error ? error.message : String(error);
			throw error;
		} finally {
			this.isSaving = false;
			this.emit("change", undefined);
		}
	}

	async remove(id: string): Promise<void> {
		this.isSaving = true;
		this.error = null;
		this.emit("change", undefined);
		try {
			await deleteExperiment(id);
			this.experiments = this.experiments.filter((item) => item.id !== id);
			if (this.selected?.id === id) this.selected = null;
		} catch (error) {
			this.error = error instanceof Error ? error.message : String(error);
			throw error;
		} finally {
			this.isSaving = false;
			this.emit("change", undefined);
		}
	}
}

export const experimentStore = new ExperimentStoreImpl();
