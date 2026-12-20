// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithTooltipProvider as render } from "../test-utils.js";
import { MarkdownFullscreenDialog } from "./shared.js";

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	delete document.documentElement.dataset.theme;
});

describe("shared fullscreen viewer", () => {
	it.each(["light", "dark"])("renders header actions without native window chrome in %s mode", (theme) => {
		document.documentElement.dataset.theme = theme;
		const onClose = vi.fn();
		const { unmount } = render(<MarkdownFullscreenDialog open title="Preview" closeLabel="Exit" onClose={onClose} actions={<button>Copy</button>}><div>Content</div></MarkdownFullscreenDialog>);
		const dialog = screen.getByRole("dialog");
		expect(dialog.children[0].className).toBe("inno-markdown-fullscreen-header");
		expect(dialog.children[0].textContent).toContain("Copy");
		expect(dialog.querySelector(".inno-markdown-fullscreen-titlebar")).toBeNull();
		expect(document.body.style.overflow).toBe("hidden");
		fireEvent.keyDown(document, { key: "Escape" });
		expect(onClose).toHaveBeenCalledOnce();
		unmount();
		expect(document.body.style.overflow).toBe("");
	});
});
