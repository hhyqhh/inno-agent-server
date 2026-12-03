import type { IncomingMessage as HttpReq, ServerResponse } from "node:http";
import { json, matchRoute, readBody } from "../http-helpers.js";
import { logger } from "../../logger.js";
import type { SessionMessageSummary } from "../session-model.js";
import type { TenantStore } from "../../tenants/store.js";
import { ownsRequestResource } from "../../tenants/http.js";
import type { DurableHttpContext } from "../durable-routes.js";
import type { TenantStateKv } from "../../tenants/state-store.js";
import {
	readBtwState,
	writeBtwState,
	type BtwExchangeState,
	type BtwSessionState,
	type BtwStateResponse,
	type BtwTabState,
} from "../btw-store.js";

/**
 * /api/btw route domain — "顺便问问" side-question channel.
 *
 * A btw answer is a stateless side-channel completion (completeSideQuestion):
 * it never touches the session file, never enters the shared prompt queue,
 * and has no tools. The only write path is /api/btw/bring-back, which appends
 * a confirmed Q/A pair to the main session as an assistant notification so
 * the agent can build on it later.
 */

export interface BtwRouteContext {
	/** Per-tenant sidecar state (`tenant_state`). */
	stateKv: TenantStateKv;
	tenantStore: TenantStore;
	durableSessions: DurableHttpContext["service"];
}

const MAX_QUESTION_LEN = 4000;
const MAX_THREAD_TURNS = 20;
/** Recent messages sampled into the digest, and per-message truncation. */
const DIGEST_MESSAGE_COUNT = 12;
const DIGEST_MESSAGE_MAX_CHARS = 800;

interface BtwThreadTurn {
	question: string;
	answer: string;
}

/** Build the read-only digest of the conversation the side question refers to. */
export function buildBtwContextDigest(messages: SessionMessageSummary[]): string {
	const recent = messages
		.filter((m) => (m.role === "user" || m.role === "assistant") && m.content.trim())
		.slice(-DIGEST_MESSAGE_COUNT);
	if (!recent.length) return "";
	const lines = recent.map((m) => {
		const who = m.role === "user" ? "学生" : "助教";
		const text = m.content.length > DIGEST_MESSAGE_MAX_CHARS
			? `${m.content.slice(0, DIGEST_MESSAGE_MAX_CHARS)}…`
			: m.content;
		return `${who}: ${text}`;
	});
	return [
		"以下是主线学习对话的最近片段(只读参考,不是本次对话的一部分):",
		"",
		...lines,
		"",
		"以上仅供你理解上下文。接下来的问答不会进入主线对话。",
	].join("\n");
}

function readThread(raw: unknown): BtwThreadTurn[] | null {
	if (raw === undefined) return [];
	if (!Array.isArray(raw)) return null;
	const thread: BtwThreadTurn[] = [];
	for (const item of raw.slice(-MAX_THREAD_TURNS)) {
		if (!item || typeof item !== "object") return null;
		const { question, answer } = item as Record<string, unknown>;
		if (typeof question !== "string" || typeof answer !== "string" || !question.trim() || !answer.trim()) return null;
		thread.push({ question: question.slice(0, MAX_QUESTION_LEN), answer: answer.slice(0, 16_000) });
	}
	return thread;
}

function formatBtwForSession(question: string, answer: string): string {
	return [
		"📌 旁注问答(学生在“顺便问问”中确认过的内容,供后续参考):",
		"",
		`Q: ${question}`,
		"",
		`A: ${answer}`,
	].join("\n");
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function finiteNumber(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value);
}

function parseExchange(raw: unknown): BtwExchangeState | null {
	if (!isRecord(raw)) return null;
	if (
		typeof raw.id !== "string" || !raw.id ||
		typeof raw.question !== "string" ||
		typeof raw.answer !== "string" ||
		(raw.status !== "pending" && raw.status !== "done" && raw.status !== "error")
	) return null;
	return {
		id: raw.id,
		question: raw.question,
		answer: raw.answer,
		status: raw.status,
		...(typeof raw.error === "string" && raw.error ? { error: raw.error } : {}),
		...(raw.broughtBack === true ? { broughtBack: true } : {}),
	};
}

function parseTab(raw: unknown): BtwTabState | null {
	if (!isRecord(raw) || typeof raw.id !== "string" || !raw.id || !finiteNumber(raw.number) || raw.number < 1) return null;
	if (typeof raw.draft !== "string" || !finiteNumber(raw.scrollTop) || !Array.isArray(raw.exchanges)) return null;
	const exchanges = raw.exchanges.map(parseExchange);
	if (exchanges.some((exchange) => exchange === null)) return null;
	return {
		id: raw.id,
		number: Math.floor(raw.number),
		draft: raw.draft,
		scrollTop: Math.max(0, raw.scrollTop),
		exchanges: exchanges as BtwExchangeState[],
	};
}

function parseSessionState(raw: unknown): BtwSessionState | null {
	if (!isRecord(raw) || !finiteNumber(raw.nextTabNumber) || raw.nextTabNumber < 1 || !Array.isArray(raw.tabs)) return null;
	const tabs = raw.tabs.map(parseTab);
	if (tabs.some((tab) => tab === null)) return null;
	if (raw.activeTabId !== null && typeof raw.activeTabId !== "string") return null;
	return {
		nextTabNumber: Math.floor(raw.nextTabNumber),
		activeTabId: raw.activeTabId,
		tabs: tabs as BtwTabState[],
	};
}

function parseStatePayload(raw: unknown): BtwStateResponse | null {
	if (!isRecord(raw) || !isRecord(raw.window)) return null;
	const session = parseSessionState(raw.session);
	if (!session) return null;
	const window = raw.window;
	if (!finiteNumber(window.x) || !finiteNumber(window.y) || !finiteNumber(window.width) || !finiteNumber(window.height)) return null;
	if (window.width < 1 || window.height < 1 || typeof raw.windowInitialized !== "boolean" || typeof raw.minimized !== "boolean") return null;
	return {
		session,
		window: { x: window.x, y: window.y, width: window.width, height: window.height },
		windowInitialized: raw.windowInitialized,
		minimized: raw.minimized,
	};
}

function attachAbortSignal(req: HttpReq, res: ServerResponse): { signal: AbortSignal; cleanup: () => void } {
	const controller = new AbortController();
	const abort = () => controller.abort();
	const onRequestClose = () => {
		// A normal request can emit close after its body has been read. Only treat
		// an incomplete request as a client disconnect here.
		if (req.complete === false) abort();
	};
	const onResponseClose = () => {
		if (!res.writableEnded) abort();
	};
	req.once("aborted", abort);
	req.once("close", onRequestClose);
	if (typeof res.once === "function") res.once("close", onResponseClose);
	return {
		signal: controller.signal,
		cleanup: () => {
			req.removeListener("aborted", abort);
			req.removeListener("close", onRequestClose);
			if (typeof res.removeListener === "function") res.removeListener("close", onResponseClose);
		},
	};
}

const GLOBAL_BTW_SYSTEM_PROMPT = [
	"你是 InnoAgent 工作台起始页的全局“随便问问”只读助手，负责帮用户跨工作区查找文件、回溯历史对话、梳理项目材料或直接讨论任何问题。",
	"规则:",
	"1. 如果上方提供了系统只读检索到的工作区文件、文件内容、历史对话或知识库片段，优先基于这些真实证据回答，并准确提及文件名或会话名。",
	"2. 严格只读：绝不编造不存在的文件，也不要声称你修改了文件或执行了写命令。",
	"3. 如果问题是一般性知识、思路推演或闲聊，直接简洁清晰地回答，不要强行提及检索。",
	"4. 用中文回答，除非用户用其他语言提问。",
].join("\n");

interface ParsedBtwAskRequest {
	sessionId: string;
	question: string;
	thread: BtwThreadTurn[];
	investigate: boolean;
	activeWorkspaceId: string | null;
	modelOverride?: { provider: string; id: string };
	thinkingLevelOverride?: ModelThinkingLevel;
	isGlobal: boolean;
	sessionDigest: string;
	systemPromptOverride?: string;
}

function parseBtwAskRequest(
	body: Record<string, unknown>,
	ctx: BtwRouteContext,
): { ok: true; value: ParsedBtwAskRequest } | { ok: false; status: number; error: string } {
	const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
	const question = typeof body.question === "string" ? body.question.trim() : "";
	const thread = readThread(body.thread);
	const investigate = body.investigate === true;
	const activeWorkspaceId = typeof body.activeWorkspaceId === "string" ? body.activeWorkspaceId : null;
	const rawModel = isRecord(body.modelOverride) ? body.modelOverride : null;
	const modelOverride = rawModel && typeof rawModel.provider === "string" && typeof rawModel.id === "string" && rawModel.provider && rawModel.id
		? { provider: rawModel.provider, id: rawModel.id }
		: undefined;
	const rawThinking = typeof body.thinkingLevelOverride === "string" ? body.thinkingLevelOverride : undefined;
	const thinkingLevelOverride = rawThinking && ["off", "minimal", "low", "medium", "high", "xhigh", "max"].includes(rawThinking)
		? rawThinking as ModelThinkingLevel
		: undefined;
	if (!sessionId || !question || !thread) {
		return { ok: false, status: 400, error: "Missing sessionId/question, or malformed thread" };
	}
	if (question.length > MAX_QUESTION_LEN) {
		return { ok: false, status: 400, error: `question too long (max ${MAX_QUESTION_LEN} chars)` };
	}
	const isGlobal = sessionId === GLOBAL_BTW_SESSION_ID;
	const sessionPath = isGlobal ? null : sessionPathFor(ctx, sessionId);
	if (!isGlobal && !sessionPath) {
		return { ok: false, status: 404, error: "Session not found" };
	}
	const parsed = sessionPath ? ctx.parseSessionFile(sessionPath) : null;
	const sessionDigest = parsed ? buildBtwContextDigest(parsed.messages) : "";
	const systemPromptOverride = isGlobal || investigate ? GLOBAL_BTW_SYSTEM_PROMPT : undefined;
	return {
		ok: true,
		value: {
			sessionId,
			question,
			thread,
			investigate,
			activeWorkspaceId,
			modelOverride,
			thinkingLevelOverride,
			isGlobal,
			sessionDigest,
			systemPromptOverride,
		},
	};
}

export async function handleBtwRoutes(
	req: HttpReq,
	res: ServerResponse,
	method: string,
	url: string,
	ctx: BtwRouteContext,
): Promise<boolean> {
	const ownsSession = (sessionId: string) => ownsRequestResource(req, ctx.tenantStore, "session", sessionId);
	const stateMatch = matchRoute("GET", method, url, "/api/btw/state/:sessionId")
		?? matchRoute("PUT", method, url, "/api/btw/state/:sessionId");
	if (stateMatch) {
		const sessionId = stateMatch.sessionId;
		if (!await ownsSession(sessionId)) { json(res, 404, { error: "Session not found" }); return true; }
		if (!await ctx.durableSessions.get(req, sessionId)) {
			json(res, 404, { error: "Session not found" });
			return true;
		}
		if (method === "GET") {
			json(res, 200, await readBtwState(ctx.stateKv, sessionId));
			return true;
		}
		const body = await readBody(req);
		const parsed = parseStatePayload(body);
		if (!parsed) {
			json(res, 400, { error: "Malformed btw state" });
			return true;
		}
		json(res, 200, await writeBtwState(ctx.stateKv, sessionId, parsed));
		return true;
	}

	if (method === "POST" && url === "/api/btw/ask") {
		const body = (await readBody(req)) as Record<string, unknown>;
		const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
		if (sessionId && !await ownsSession(sessionId)) { json(res, 404, { error: "Session not found" }); return true; }
		const question = typeof body.question === "string" ? body.question.trim() : "";
		const thread = readThread(body.thread);
		if (!sessionId || !question || !thread) {
			json(res, 400, { error: "Missing sessionId/question, or malformed thread" });
			return true;
		}
		if (question.length > MAX_QUESTION_LEN) {
			json(res, 400, { error: `question too long (max ${MAX_QUESTION_LEN} chars)` });
			return true;
		}
		if (!await ctx.durableSessions.get(req, sessionId)) {
			json(res, 404, { error: "Session not found" });
			return true;
		}
		const snapshot = await ctx.durableSessions.snapshot(req, sessionId);
		const digest = buildBtwContextDigest(snapshot.messages);
		const requestAbort = attachAbortSignal(req, res);
		try {
			const answer = await ctx.durableSessions.completeSideQuestion(req, sessionId, {
				contextDigest: digest, thread, question, signal: requestAbort.signal,
			});
			if (requestAbort.signal.aborted) return true;
			if (!answer) {
				json(res, 502, { error: "Side question completion failed or timed out" });
				return true;
			}
			json(res, 200, { answer });
			return true;
		} finally {
			requestAbort.cleanup();
		}
	}

	if (method === "POST" && url === "/api/btw/ask/stream") {
		const body = (await readBody(req)) as Record<string, unknown>;
		const reqParsed = parseBtwAskRequest(body, ctx);
		if (!reqParsed.ok) {
			json(res, reqParsed.status, { error: reqParsed.error });
			return true;
		}
		const {
			sessionId,
			question,
			thread,
			investigate,
			activeWorkspaceId,
			modelOverride,
			thinkingLevelOverride,
			sessionDigest,
			systemPromptOverride,
		} = reqParsed.value;
		res.writeHead(200, {
			"Content-Type": "text/event-stream",
			"Cache-Control": "no-cache",
			"Connection": "keep-alive",
			"X-Accel-Buffering": "no",
		});
		const requestAbort = attachAbortSignal(req, res);
		let ended = false;
		const cleanupStream = () => {
			ended = true;
			clearInterval(heartbeat);
		};
		const heartbeat = setInterval(() => {
			if (!ended && !res.writableEnded) {
				try {
					res.write(": heartbeat\n\n");
				} catch (err) {
					logger.warn({ sessionId, err }, "btw SSE heartbeat write failed");
					cleanupStream();
				}
			}
		}, 15_000);
		if (typeof res.on === "function") {
			res.on("close", cleanupStream);
			res.on("error", cleanupStream);
		}
		const sendEvent = (payload: Record<string, unknown>) => {
			if (ended || res.writableEnded) return;
			try {
				res.write(`data: ${JSON.stringify(payload)}\n\n`);
			} catch (err) {
				logger.warn({ sessionId, err }, "btw SSE write failed");
				cleanupStream();
			}
		};
		const finishStream = () => {
			if (ended) return;
			ended = true;
			clearInterval(heartbeat);
			if (!res.writableEnded) {
				try {
					res.write("data: [DONE]\n\n");
					res.end();
				} catch {
					// Stream already closed by client.
				}
			}
		};
		try {
			const startedAt = new Date().toISOString();
			sendEvent({ type: "start", startedAt });
			const investigation = investigate && ctx.paths && ctx.workspaceRegistry
				? await investigateGlobalContext({
					dataDir: ctx.dataDir,
					paths: ctx.paths,
					workspaceRegistry: ctx.workspaceRegistry,
					question,
					activeWorkspaceId,
					signal: requestAbort.signal,
					onStep: (step) => sendEvent({ type: "trace_step", step }),
				})
				: { contextDigest: "", traceSteps: [], refs: [] };
			if (requestAbort.signal.aborted || ended) return true;
			if (investigation.refs.length > 0) {
				sendEvent({ type: "refs", refs: investigation.refs });
			}
			const combinedDigest = [sessionDigest, investigation.contextDigest].filter(Boolean).join("\n\n");
			const detailed = await streamSideQuestion({
				contextDigest: combinedDigest,
				thread,
				question,
				signal: requestAbort.signal,
				...(modelOverride ? { modelOverride } : {}),
				...(thinkingLevelOverride ? { thinkingLevelOverride } : {}),
				...(systemPromptOverride ? { systemPromptOverride } : {}),
				onThinkingDelta: (delta) => sendEvent({ type: "thinking_delta", delta }),
				onTextDelta: (delta) => sendEvent({ type: "text_delta", delta }),
			});
			if (requestAbort.signal.aborted || ended) return true;
			if (!detailed?.answer) {
				sendEvent({ type: "error", error: "Side question completion failed or timed out" });
				return true;
			}
			sendEvent({
				type: "done",
				answer: detailed.answer,
				...(detailed.thinking ? { thinking: detailed.thinking } : {}),
				startedAt: detailed.startedAt ?? startedAt,
				finishedAt: detailed.finishedAt ?? new Date().toISOString(),
				...(investigation.traceSteps.length > 0 ? { traceSteps: investigation.traceSteps } : {}),
				...(investigation.refs.length > 0 ? { refs: investigation.refs } : {}),
			});
			return true;
		} catch (err) {
			if (!requestAbort.signal.aborted && !ended) {
				logger.warn({ err, sessionId }, "btw stream failed");
				sendEvent({ type: "error", error: err instanceof Error ? err.message : "Side question stream failed" });
			}
			return true;
		} finally {
			finishStream();
			if (typeof res.removeListener === "function") {
				res.removeListener("close", cleanupStream);
				res.removeListener("error", cleanupStream);
			}
			requestAbort.cleanup();
		}
	}

	if (method === "POST" && url === "/api/btw/bring-back") {
		const body = (await readBody(req)) as Record<string, unknown>;
		const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
		if (sessionId && !await ownsSession(sessionId)) { json(res, 404, { error: "Session not found" }); return true; }
		const question = typeof body.question === "string" ? body.question.trim() : "";
		const answer = typeof body.answer === "string" ? body.answer.trim() : "";
		if (!sessionId || !question || !answer) {
			json(res, 400, { error: "Missing sessionId, question or answer" });
			return true;
		}
		if (!await ctx.durableSessions.get(req, sessionId)) {
			json(res, 404, { error: "Session not found" });
			return true;
		}
		const clientRequestId = typeof body.clientRequestId === "string" ? body.clientRequestId.trim() : "";
		if (!clientRequestId) {
			json(res, 400, { error: "Missing clientRequestId for durable bring-back" });
			return true;
		}
		try {
			await ctx.durableSessions.appendAssistantNotification(req, sessionId, formatBtwForSession(question, answer), clientRequestId);
		} catch (err) {
			logger.warn({ err, sessionId }, "btw bring-back failed");
			json(res, 500, { error: "Failed to append the note to the session" });
			return true;
		}
		json(res, 200, { ok: true });
		return true;
	}

	return false;
}
