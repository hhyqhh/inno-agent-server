// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithTooltipProvider as render } from "../test-utils.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MessageBubble } from "./MessageBubble.js";
import type { ChatMessage } from "../../types/chat.js";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, fallback?: string, options?: Record<string, unknown>) =>
			(fallback ?? key).replace(/\{\{(\w+)\}\}/g, (match, name: string) => String(options?.[name] ?? match)),
	}),
}));

afterEach(cleanup);

function renderCommand(content: string, onOpenSkill?: (skillName: string) => void) {
	const message: ChatMessage = {
		role: "user",
		content,
		timestamp: Date.now(),
	};
	render(<MessageBubble message={message} onOpenSkill={onOpenSkill} />);
	return document.querySelector<HTMLElement>(".inno-smart-agent-ref-bubble");
}

describe("sent Agent command bubbles", () => {
	it("renders a user-side skill command bubble immediately after sending", () => {
		const chip = renderCommand("/skill:backwards-design-unit-planner");

		expect(chip?.textContent).toContain("backwards-design-unit-planner");
	});

	it("renders persisted expanded skill messages as the same compact bubble", () => {
		const chip = renderCommand('<skill name="backwards-design-unit-planner" location="/tmp/SKILL.md">\nbody\n</skill>\n\n请帮我规划课程');

		expect(chip?.textContent).toContain("backwards-design-unit-planner");
		expect(document.querySelector(".inno-smart-agent-ref-args")?.textContent).toBe("请帮我规划课程");
	});

	it("shows the command hint on non-skill bubbles", async () => {
		const chip = renderCommand("/recall");

		expect(chip?.textContent).toContain("回顾对话");
		fireEvent.pointerMove(chip!, { clientX: 1, clientY: 1, pointerType: "mouse" });
		await waitFor(() => expect(screen.getByRole("tooltip").textContent).toContain("查找并回顾以前的对话"));
	});

	it("opens the skill detail panel from the assistant timeline row", () => {
		let openedSkill = "";
		render(
			<MessageBubble
				message={{
					role: "assistant",
					content: "",
					timestamp: Date.now(),
					trace: [{
						id: "skill:planner",
						kind: "skill",
						status: "completed",
						title: "已载入技能 · backwards-design-unit-planner",
						skillName: "backwards-design-unit-planner",
						skillState: "expanded",
					}],
				}}
				onOpenSkill={(skillName) => { openedSkill = skillName; }}
			/>,
		);

		fireEvent.click(screen.getByRole("button", { name: /^展开工作过程/ }));
		fireEvent.click(screen.getByRole("button", { name: /展开.*backwards-design-unit-planner/ }));
		fireEvent.click(screen.getByRole("button", { name: "打开 Skills 面板" }));
		expect(openedSkill).toBe("backwards-design-unit-planner");
	});

	it("renders legacy thinking as a timeline row", () => {
		render(
			<MessageBubble
				message={{ role: "assistant", content: "", thinking: "Planning", timestamp: Date.now() }}
			/>,
		);

		fireEvent.click(screen.getByRole("button", { name: /^展开工作过程/ }));
		expect(screen.getByRole("button", { name: /展开思考/ }).textContent).toContain("思考");
		expect(document.querySelector("details")).toBeNull();
	});

	it("renders a command bubble together with attachment chips", () => {
		render(
			<MessageBubble
				message={{
					role: "user",
					content: "/skill:planner 请结合附件",
					timestamp: Date.now(),
					attachments: {
						bindings: [],
						loose: [{ path: "notes.md", kind: "file", source: "workspace" }],
					},
				}}
			/>,
		);

		expect(document.querySelector(".inno-smart-agent-ref-bubble")?.textContent).toContain("planner");
		expect(document.querySelector(".inno-user-message")?.textContent).toContain("请结合附件");
		expect(document.querySelector(".inno-smart-ref-chip")?.textContent).toContain("notes.md");
	});

	it("restores compaction and scheduler notices as standalone records", () => {
		const { rerender } = render(
			<MessageBubble message={{ role: "assistant", content: "上下文已压缩", timestamp: Date.now(), notificationKind: "compaction" }} />,
		);
		expect(document.querySelector(".inno-compaction-divider")?.textContent).toContain("上下文已压缩");
		expect(document.querySelector(".inno-message-actions")).toBeNull();

		rerender(<MessageBubble message={{ role: "assistant", content: "记得喝水", timestamp: Date.now(), notificationKind: "scheduler" }} />);
		expect(document.querySelector(".inno-reminder-card")?.textContent).toContain("站内定时提醒");
		expect(document.querySelector(".inno-reminder-card")?.textContent).toContain("记得喝水");
	});

	it("keeps plain assistant replies full width", () => {
		render(<MessageBubble message={{ role: "assistant", content: "完整回复", timestamp: Date.now() }} />);
		expect(document.querySelector(".inno-assistant-message")?.className).toContain("w-full max-w-full");
	});
	it("can hide actions on an intermediate assistant fragment", () => {
		render(
			<MessageBubble
				message={{ role: "assistant", content: "前一段", timestamp: Date.now() }}
				showActions={false}
			/>,
		);

		expect(document.querySelector(".inno-message-actions")).toBeNull();
	});
});
