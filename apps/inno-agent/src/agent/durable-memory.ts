import type { ToolRegistration } from "@earendil-works/pi-durable";
import { buildExperimentInstructions, createExperimentTools } from "../memory/experiments/experiment-tools.js";
import { createL2Tools } from "../memory/l2/l2-tools.js";
import type { WorkspaceFileAccess } from "../workspace/workspace-files.js";
import { createL3Tools, type ScopedL3Memory } from "../memory/l3/l3-tools.js";

export interface DurableMemoryToolOptions {
	sessionId: string;
	experimentDataDir?: string;
	l2DataDir: string;
	workspaceDir: string;
	/** Workspace file access seam for l2_archive file parsing/materialization. */
	files?: WorkspaceFileAccess;
	experimentMemoryEnabled?: boolean;
	l2Enabled: boolean;
	l3?: {
		memory: Pick<ScopedL3Memory, "recall">;
		enabled: boolean;
	};
}

export async function buildDurableInstructions(
	baseInstructions: string,
	options: Pick<DurableMemoryToolOptions, "experimentDataDir" | "experimentMemoryEnabled">,
): Promise<string> {
	if (!options.experimentDataDir) return baseInstructions;
	return buildExperimentInstructions(baseInstructions, options.experimentDataDir, options.experimentMemoryEnabled !== false);
}

/** Experiment writes dedupe by durable operation ID; L2 archive resumes by
 * content hash; L3 recall is read-only. */
export function createDurableMemoryTools(options: DurableMemoryToolOptions): ToolRegistration[] {
	const experimentTools = options.experimentDataDir
		? createExperimentTools({
			target: options.experimentDataDir,
			sessionId: options.sessionId,
			isEnabled: () => options.experimentMemoryEnabled !== false,
		})
		: [];
	const l2Tools = createL2Tools(
		options.l2DataDir,
		() => options.l2Enabled,
		undefined,
		() => options.workspaceDir,
		true,
		true,
		undefined,
		() => options.files,
	);
	const l3Tools = options.l3
		? createL3Tools(options.l3.memory, () => options.sessionId, () => options.l3!.enabled)
		: [];
	return [...experimentTools, ...l2Tools, ...l3Tools];
}

export function createDurableMemoryRegistrations(
	options: DurableMemoryToolOptions,
): ToolRegistration[] {
	return createDurableMemoryTools(options).map((tool) => ({ ...tool, replay: "safe" }));
}
