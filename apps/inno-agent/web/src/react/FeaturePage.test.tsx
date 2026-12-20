// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FeaturePage } from "./FeaturePage.js";

vi.mock("react-dnd", () => ({ useDragDropManager: () => ({}) }));
vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("./Notebook.js", () => ({
	Notebook: ({ desktopManagedSidebar = false }: { desktopManagedSidebar?: boolean }) => (
		<div data-testid="notebook" data-desktop-managed={desktopManagedSidebar}>Notebook</div>
	),
}));

describe("FeaturePage Notebook integration", () => {
	it("delegates sidebar ownership to the workbench shell without duplicating it", async () => {
		const { rerender } = render(<FeaturePage page="notebook" isDesktopWindow />);
		expect((await screen.findByTestId("notebook")).getAttribute("data-desktop-managed")).toBe("true");

		rerender(<FeaturePage page="notebook" isDesktopWindow={false} />);
		expect((await screen.findByTestId("notebook")).getAttribute("data-desktop-managed")).toBe("false");
	});
});
