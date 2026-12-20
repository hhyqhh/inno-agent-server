// @vitest-environment jsdom
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MermaidArtifactRenderer } from "./MermaidArtifactRenderer.js";

const mermaidRender = vi.hoisted(() => vi.fn());
vi.mock("@streamdown/mermaid", () => ({
	mermaid: { getMermaid: () => ({ render: mermaidRender }) },
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

beforeEach(() => {
	mermaidRender.mockResolvedValue({
		svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40"><style>body, .inno-app { display: none; }</style><rect width="100" height="40" /></svg>',
	});
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	mermaidRender.mockReset();
});

describe("MermaidArtifactRenderer", () => {
	it("contains sanitized diagram CSS inside the restricted frame", async () => {
		const { container } = render(<MermaidArtifactRenderer language="mermaid" code="graph TD; A-->B" isIncomplete={false} />);
		await waitFor(() => expect(container.querySelector("iframe.inno-mermaid-chart-svg-frame")).not.toBeNull());

		const frame = container.querySelector<HTMLIFrameElement>("iframe.inno-mermaid-chart-svg-frame")!;
		expect(frame.getAttribute("sandbox")).toBe("");
		expect(frame.getAttribute("srcdoc")).toContain("body, .inno-app { display: none; }");
		expect(frame.getAttribute("srcdoc")).toContain("default-src 'none'");
		expect(container.querySelector(".inno-mermaid-chart-svg > svg")).toBeNull();
		expect(container.querySelector(".inno-mermaid-chart-svg style")).toBeNull();
	});
});
