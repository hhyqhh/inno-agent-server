import "../../i18n/index.js";
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithTooltipProvider as render } from "../test-utils.js";
import { BtwExchangeItem, type BtwExchangeItemProps } from "./BtwExchangeItem.js";
import type { BtwExchange } from "../../types/btw.js";

vi.mock("../MarkdownArtifact.js", () => ({
	MarkdownArtifact: ({ content }: { content: string }) => <div data-testid="btw-answer">{content}</div>,
}));

const exchange: BtwExchange = {
	id: "exchange-1",
	question: "Why is the sky blue?",
	answer: "Rayleigh scattering.",
	status: "done",
};

function props(overrides: Partial<BtwExchangeItemProps> = {}): BtwExchangeItemProps {
	return {
		exchange,
		pending: false,
		copiedQuestion: false,
		copiedAnswer: false,
		canBringBack: true,
		bringingBackBusy: false,
		isBringingBack: false,
		savingNoteBusy: false,
		isSavingNote: false,
		onCopy: vi.fn(),
		onRetry: vi.fn(),
		onBringBack: vi.fn(),
		onSaveAsNote: vi.fn(),
		...overrides,
	};
}

describe("BtwExchangeItem", () => {
	it("exposes copy, retry, bring-back and save-as-note actions", () => {
		const current = props();
		render(<BtwExchangeItem {...current} />);
		expect(screen.getByText(exchange.question)).toBeTruthy();
		expect(screen.getByTestId("btw-answer").textContent).toBe(exchange.answer);

		const copyButtons = screen.getAllByRole("button", { name: "复制" });
		expect(copyButtons).toHaveLength(2);
		fireEvent.click(copyButtons[0]);
		expect(current.onCopy).toHaveBeenCalledWith("exchange-1:question", exchange.question);
		fireEvent.click(copyButtons[1]);
		expect(current.onCopy).toHaveBeenCalledWith("exchange-1:answer", exchange.answer);

		fireEvent.click(screen.getByRole("button", { name: "重试上一条消息" }));
		expect(current.onRetry).toHaveBeenCalledWith(exchange.id);
		fireEvent.click(screen.getByRole("button", { name: "带回主对话" }));
		expect(current.onBringBack).toHaveBeenCalledWith(exchange);
		fireEvent.click(screen.getByRole("button", { name: "存为笔记" }));
		expect(current.onSaveAsNote).toHaveBeenCalledWith(exchange);
	});

	it("keeps the source pending and retry presentations", () => {
		const pending = props({ exchange: { ...exchange, answer: "", status: "pending" } });
		const { unmount } = render(<BtwExchangeItem {...pending} />);
		expect(screen.getByText("思考中…")).toBeTruthy();
		unmount();

		const failed = props({ exchange: { ...exchange, status: "error", error: "offline" } });
		render(<BtwExchangeItem {...failed} />);
		fireEvent.click(screen.getByRole("button", { name: "重试" }));
		expect(failed.onRetry).toHaveBeenCalledWith(exchange.id);
	});
});
