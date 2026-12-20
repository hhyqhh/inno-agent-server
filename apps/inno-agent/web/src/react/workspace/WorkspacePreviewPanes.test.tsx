// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceFileDetail } from "../../types/workspace.js";
import { renderWithTooltipProvider as render } from "../test-utils.js";
import { HtmlPreview } from "./WorkspacePreviewPanes.js";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

function htmlFile(content: string): WorkspaceFileDetail {
	return {
		path: "index.html",
		name: "index.html",
		kind: "html",
		mimeType: "text/html",
		size: content.length,
		updatedAt: "2026-12-20T00:00:00.000Z",
		content,
	};
}

afterEach(cleanup);

describe("HtmlPreview", () => {
	it("requires renewed consent after a same-length HTML replacement", () => {
		const first = "<script>window.one=1</script>";
		const replacement = "<script>window.two=2</script>";
		expect(replacement).toHaveLength(first.length);
		const { rerender } = render(<HtmlPreview file={htmlFile(first)} />);

		fireEvent.click(screen.getByRole("button", { name: "preview.enableScripts" }));
		const interactive = document.querySelector("iframe")!;
		expect(interactive.getAttribute("sandbox")).toBe("allow-scripts");

		rerender(<HtmlPreview file={htmlFile(replacement)} />);
		const restricted = document.querySelector("iframe")!;
		expect(restricted).not.toBe(interactive);
		expect(restricted.getAttribute("sandbox")).toBe("");
		expect(restricted.getAttribute("srcdoc")).toContain("window.two=2");
		expect(restricted.getAttribute("srcdoc")).not.toContain("script-src 'unsafe-inline'");
	});
});
