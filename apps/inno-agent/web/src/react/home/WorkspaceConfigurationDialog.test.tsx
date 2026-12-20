import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceMeta } from "../../api/workspaces.js";
import { workspacesStore } from "../../stores/workspaces-store.js";
import { TooltipProvider } from "../ui/index.js";
import { WorkspaceConfigurationDialog } from "./WorkspaceConfigurationDialog.js";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));

const existing: WorkspaceMeta = {
	id: "ws-edit",
	name: "Math Studio",
	relPath: "ws-edit",
	isTemp: false,
	createdAt: "2026-01-01T00:00:00.000Z",
	updatedAt: "2026-01-01T00:00:00.000Z",
};

beforeAll(() => {
	if (!HTMLDialogElement.prototype.showModal) {
		HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
		HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
	}
});

beforeEach(() => {
	workspacesStore.workspaces = [existing];
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

function renderDialog(workspace?: WorkspaceMeta, onSaved = vi.fn()) {
	render(<TooltipProvider><WorkspaceConfigurationDialog workspace={workspace} workspaces={workspace ? [workspace] : []} onClose={vi.fn()} onSaved={onSaved} /></TooltipProvider>);
	return onSaved;
}

describe("WorkspaceConfigurationDialog", () => {
	it("creates a durable non-temporary workspace and pins it by default", async () => {
		const created = { ...existing, id: "ws-new", name: "Lesson Planning", relPath: "ws-new" };
		const create = vi.spyOn(workspacesStore, "create").mockResolvedValue(created);
		const onSaved = renderDialog();

		fireEvent.change(screen.getByRole("textbox", { name: "home.name" }), { target: { value: "  Lesson Planning  " } });
		fireEvent.click(screen.getByRole("button", { name: "common.save" }));

		await waitFor(() => expect(create).toHaveBeenCalledWith({ name: "Lesson Planning", isTemp: false }));
		expect(onSaved).toHaveBeenCalledWith(created, true);
	});

	it("allows creating without pinning to the home page", async () => {
		const created = { ...existing, id: "ws-new", name: "Unpinned" };
		vi.spyOn(workspacesStore, "create").mockResolvedValue(created);
		const onSaved = renderDialog();

		fireEvent.change(screen.getByRole("textbox", { name: "home.name" }), { target: { value: "Unpinned" } });
		fireEvent.click(screen.getByRole("checkbox", { name: "home.pin" }));
		fireEvent.click(screen.getByRole("button", { name: "common.save" }));

		await waitFor(() => expect(onSaved).toHaveBeenCalledWith(created, false));
	});

	it("renames an existing workspace without exposing unsupported metadata", async () => {
		const renamed = { ...existing, name: "Updated Math" };
		const rename = vi.spyOn(workspacesStore, "rename").mockImplementation(async () => {
			workspacesStore.workspaces = [renamed];
		});
		const onSaved = renderDialog(existing);

		expect(screen.queryByRole("checkbox", { name: "home.pin" })).toBeNull();
		fireEvent.change(screen.getByRole("textbox", { name: "home.name" }), { target: { value: "Updated Math" } });
		fireEvent.click(screen.getByRole("button", { name: "common.save" }));

		await waitFor(() => expect(rename).toHaveBeenCalledWith(existing.id, "Updated Math"));
		expect(onSaved).toHaveBeenCalledWith(renamed, false);
	});

	it("rejects an empty name and reports save failures", async () => {
		const saveButton = screen.queryByRole("button", { name: "common.save" });
		expect(saveButton).toBeNull();
		const create = vi.spyOn(workspacesStore, "create").mockRejectedValue(new Error("failed"));
		const onSaved = renderDialog();

		const button = screen.getByRole<HTMLButtonElement>("button", { name: "common.save" });
		expect(button.disabled).toBe(true);
		expect(create).not.toHaveBeenCalled();
		fireEvent.change(screen.getByRole("textbox", { name: "home.name" }), { target: { value: "Math" } });
		fireEvent.click(button);
		expect((await screen.findByRole("alert")).textContent).toBe("home.saveError");
		expect(onSaved).not.toHaveBeenCalled();
	});
});
