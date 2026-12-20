// @vitest-environment jsdom
import type { ComponentProps } from "react";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chatStore } from "../../stores/chat-store.js";
import { restoredQuestionPrompt } from "../../utils/questionnaire.js";
import { renderWithTooltipProvider } from "../test-utils.js";
import { ChatConversation } from "./ChatConversation.js";

vi.mock("react-i18next", () => {
	const t = (key: string, fallback?: string | Record<string, string>, options?: Record<string, string>) =>
		(typeof fallback === "string" ? fallback : key)
			.replace(/\{\{(\w+)\}\}/g, (match, name: string) => (typeof fallback === "object" ? fallback : options)?.[name] ?? match);
	return { useTranslation: () => ({ t, i18n: { language: "zh-CN" } }) };
});
vi.mock("../MarkdownArtifact.js", () => ({
	MarkdownArtifact: ({ content }: { content: string }) => <div data-testid="markdown-body">{content}</div>,
}));
vi.mock("./JobStreamBubbles.js", () => ({ JobStreamBubbles: () => null }));
vi.mock("./TodoWidget.js", () => ({ TodoWidget: () => null, extractTodoTasks: () => null }));
vi.mock("../ConversationMinimap.js", async (importOriginal) => ({
	...await importOriginal<typeof import("../ConversationMinimap.js")>(),
	ConversationMinimap: () => null,
}));

function resetChatStoreStream() {
	chatStore.streamingText = "";
	chatStore.streamingTrace = [];
	chatStore.activeTools = [];
	chatStore.completedTools = [];
	chatStore.isSending = false;
	chatStore.streamingError = "";
	chatStore.streamingStartedAt = null;
	chatStore.streamingFinishedAt = null;
	chatStore.pendingQuestion = null;
	chatStore.pendingPermission = null;
}

afterEach(() => {
	cleanup();
	resetChatStoreStream();
});

function baseProps(overrides?: Partial<ComponentProps<typeof ChatConversation>["chat"]>): ComponentProps<typeof ChatConversation> {
	return {
		chat: {
			messages: [{ role: "user", content: "你好", timestamp: 1000 }],
			isSending: false,
			isLoadingHistory: false,
			jobStreaming: false,
			jobStreamInCurrentSession: false,
			activeTools: [],
			completedTools: [],
			pendingQuestion: null,
			...overrides,
		},
		scrollRef: { current: null },
		onScroll: vi.fn(),
		onWheel: vi.fn(),
		onTouchStart: vi.fn(),
		onPointerDown: vi.fn(),
		onPauseAutoScroll: vi.fn(),
		showLatestButton: false,
		onJumpToLatest: vi.fn(),
		questionHint: null,
		busyBlocker: null,
		smartToast: null,
		composer: null,
		onOpenAttachment: vi.fn(),
		onOpenSkill: vi.fn(),
		onEditMessage: vi.fn(),
		canRetry: false,
		onRetry: vi.fn(),
		wsError: "",
	};
}

describe("ChatConversation restored question handoff", () => {
	it("anchors a restored pending question on the settled assistant and marks the turn incomplete", () => {
		const timestamp = new Date().setHours(19, 6, 0, 0);
		const { container } = renderWithTooltipProvider(
			<ChatConversation {...baseProps({
				messages: [
					{ role: "user", content: "你好", timestamp: 1000 },
					{
						role: "assistant", entryId: "interrupted-reply", content: "", timestamp,
						trace: [{ id: "thinking", kind: "thinking", status: "completed", title: "思考", text: "Thinking" }],
						traceEvents: [{ eventId: 1, event: { type: "system_event", eventType: "message_start" } }],
					},
				],
				pendingQuestion: {
					questionId: "restored-question",
					params: { questions: [{ question: "Choose one", header: "Choice", options: [{ label: "Option A", description: "" }] }] },
					restored: true,
					createdAt: new Date(timestamp).toISOString(),
				},
			})} />,
		);

		const reply = container.querySelector('[data-entry-id="interrupted-reply"]')!;
		expect(reply.querySelector(".inno-trace-process-toggle")?.textContent).toContain("未完成");
		expect(reply.querySelector(".inno-trace-process-toggle")?.textContent).toContain("19:06 曾中断");
		expect(screen.getByRole("radio", { name: "Option A" })).toBeTruthy();
		expect(reply.querySelector<HTMLTimeElement>(".inno-question-card-header time")?.dateTime).toBe(new Date(timestamp).toISOString());
	});

	it("merges the interrupted turn and restored prompt into the continuation trace", () => {
		const timestamp = new Date().setHours(19, 6, 0, 0);
		const params = { questions: [{ question: "Choose one", header: "Choice", options: [{ label: "Option A" }] }] };
		const prompt = restoredQuestionPrompt(
			"restored-question",
			params,
			{ answers: [{ questionIndex: 0, question: "Choose one", kind: "option", answer: "Option A" }], cancelled: false },
		);
		const { container } = renderWithTooltipProvider(
			<ChatConversation {...baseProps({ messages: [
				{ role: "user", content: "你好", timestamp: 1000 },
				{
					role: "assistant", entryId: "interrupted-reply", content: "", timestamp,
					trace: [{ id: "thinking", kind: "thinking", status: "completed", title: "思考", text: "Thinking" }],
					traceEvents: [{ eventId: 1, event: { type: "system_event", eventType: "message_start" } }],
				},
				{ role: "user", entryId: "restored-prompt", content: prompt, timestamp: timestamp + 60_000 },
				{
					role: "assistant", content: "", timestamp: timestamp + 61_000, entryId: "stopped-continuation",
					traceEvents: [{ eventId: 1, event: { type: "aborted", message: "Stopped by user", persisted: true } }],
				},
			] })} />,
		);

		expect(container.querySelector('[data-entry-id="interrupted-reply"]')).toBeNull();
		expect(container.querySelector('[data-entry-id="restored-prompt"]')).toBeNull();
		const continuation = container.querySelector('[data-entry-id="stopped-continuation"]')!;
		const toggle = continuation.querySelector<HTMLButtonElement>(".inno-trace-process-toggle")!;
		expect(toggle.textContent).toContain("续答已停止");
		expect(toggle.textContent).toContain("19:06 曾中断");
		fireEvent.click(toggle);
		expect(continuation.textContent).toContain("思考完成");
		expect(continuation.textContent).toContain("19:06 会话中断 · 19:07 恢复续接");
		expect(continuation.textContent).toContain("Choice：Option A");
	});

	it("renders cancelled cards and keeps standalone notifications out of the main trace", () => {
		const params = { questions: [{ question: "Choose one", header: "Choice", options: [{ label: "Option A" }] }] };
		const { container, rerender } = renderWithTooltipProvider(
			<ChatConversation {...baseProps({ messages: [
				{ role: "user", content: "你好", timestamp: 1000 },
				{
					role: "assistant", entryId: "cancelled-reply", content: "", timestamp: 2000,
					trace: [{ id: "thinking", kind: "thinking", status: "completed", title: "思考", text: "Thinking" }],
					cancelledQuestions: [{ questionId: "cancelled-question", params, createdAt: new Date(2000).toISOString() }],
				},
			] })} />,
		);
		expect(container.querySelector('[data-entry-id="cancelled-reply"] .inno-trace-process-toggle')?.textContent).toBe("已取消提问");
		expect(container.querySelector(".inno-question-card")?.textContent).toContain("question.cancelled");

		rerender(<ChatConversation {...baseProps({ messages: [
			{ role: "user", content: "你好", timestamp: 1000 },
			{
				role: "assistant", entryId: "main-reply", content: "正文", timestamp: 2000,
				trace: [{ id: "answer", kind: "answer", status: "completed", title: "回复", text: "正文" }],
			},
			{ role: "assistant", entryId: "reminder", content: "记得喝水", timestamp: 3000, notificationKind: "scheduler" },
		] })} />);
		expect(container.querySelector('[data-entry-id="main-reply"]')).not.toBeNull();
		expect(container.querySelector('[data-entry-id="reminder"] .inno-reminder-card')?.textContent).toContain("记得喝水");
	});

	it("mounts only the newest history turns initially and restores unanswered-user retry", () => {
		const messages = Array.from({ length: 20 }, (_, index) => ({
			role: index % 2 === 0 ? "user" as const : "assistant" as const,
			entryId: `message-${index}`,
			timestamp: index + 1000,
			content: `Message ${index}`,
		}));
		const onRetry = vi.fn();
		const { container, rerender } = renderWithTooltipProvider(<ChatConversation {...baseProps({ messages })} />);
		expect(container.querySelector('[data-entry-id="message-0"]')).toBeNull();
		expect(container.querySelector('[data-entry-id="message-19"]')).not.toBeNull();

		rerender(<ChatConversation {...baseProps({ messages: [{ role: "user", content: "生成doc", timestamp: 1000 }] })} canRetry onRetry={onRetry} />);
		expect(screen.getByRole("status").textContent).toContain("未完成");
		fireEvent.click(screen.getByRole("button", { name: "重试" }));
		expect(onRetry).toHaveBeenCalledOnce();
	});

	it("portals the conversation title into the workbench chrome without duplicating it inline", () => {
		const host = document.createElement("div");
		document.body.append(host);
		try {
		const props = { ...baseProps(), sessionTitle: "项目讨论", sessionHasTopic: true, desktopHeaderHost: host };
			const { container } = renderWithTooltipProvider(<ChatConversation {...props} />);
			expect(container.querySelector(".inno-conversation-header")).toBeNull();
			expect(host.querySelector(".inno-conversation-header")?.textContent).toContain("项目讨论");
			expect(document.querySelectorAll(".inno-conversation-title")).toHaveLength(1);
		} finally {
			host.remove();
		}
	});
});
