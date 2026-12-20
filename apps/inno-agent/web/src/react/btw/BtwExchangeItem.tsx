import { memo } from "react";
import { Check, Copy, CornerUpLeft, FileText, Loader2, RotateCcw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { MarkdownArtifact } from "../MarkdownArtifact.js";
import { Button, IconButton } from "../ui/index.js";
import type { BtwExchange } from "../../types/btw.js";

export interface BtwExchangeItemProps {
	exchange: BtwExchange;
	pending: boolean;
	copiedQuestion: boolean;
	copiedAnswer: boolean;
	canBringBack: boolean;
	bringingBackBusy: boolean;
	isBringingBack: boolean;
	savingNoteBusy: boolean;
	isSavingNote: boolean;
	onCopy: (key: string, text: string) => void;
	onRetry: (exchangeId: string) => void;
	onBringBack: (exchange: BtwExchange) => void;
	onSaveAsNote: (exchange: BtwExchange) => void;
}

/** Floating side-question exchange. The server BTW runtime is intentionally
 * tool-less and non-streaming, so this keeps the source card layout without
 * inventing trace, model-override or docking state. */
export const BtwExchangeItem = memo(function BtwExchangeItem({
	exchange,
	pending,
	copiedQuestion,
	copiedAnswer,
	canBringBack,
	bringingBackBusy,
	isBringingBack,
	savingNoteBusy,
	isSavingNote,
	onCopy,
	onRetry,
	onBringBack,
	onSaveAsNote,
}: BtwExchangeItemProps) {
	const { t } = useTranslation();
	const questionCopyKey = `${exchange.id}:question`;
	const answerCopyKey = `${exchange.id}:answer`;
	return (
		<div className="flex flex-col gap-5">
			<div className="flex justify-end">
				<div className="inno-message-wrap group relative w-fit max-w-[85%]">
					<div className="inno-message inno-user-message whitespace-pre-wrap break-words rounded-2xl rounded-tr-sm bg-[var(--inno-user-bubble-bg)] px-3.5 py-2 text-[length:var(--inno-font-size-body-xs)] leading-relaxed text-[var(--inno-text)] shadow-none">
						{exchange.question}
					</div>
					<div className="inno-message-actions">
						<IconButton
							size="xs"
							className="inno-message-action"
							title={copiedQuestion ? t("common.copied") : t("common.copy")}
							aria-label={copiedQuestion ? t("common.copied") : t("common.copy")}
							onClick={() => onCopy(questionCopyKey, exchange.question)}
						>
							{copiedQuestion ? <Check size={14} /> : <Copy size={14} />}
						</IconButton>
					</div>
				</div>
			</div>
			<div className="inno-message inno-assistant-message inno-assistant-message--no-actions group relative w-full min-w-0 max-w-full overflow-visible px-0 py-0 text-[length:var(--inno-font-size-body-xs)] leading-relaxed text-[var(--inno-text)]">
				{exchange.status === "pending" ? (
					<div className="flex items-center gap-2 rounded-lg border border-[var(--inno-border)] bg-[var(--inno-surface-muted)] px-3 py-2 text-[var(--inno-text-muted)]">
						<Loader2 size={14} className="animate-spin" aria-hidden="true" />
						{t("btw.thinking")}
					</div>
				) : exchange.status === "error" ? (
					<span className="flex items-center gap-2 rounded-lg border border-[var(--inno-border)] bg-[var(--inno-surface-muted)] px-3 py-2 text-[var(--inno-danger)]">
						<span className="min-w-0 flex-1 text-xs">{t("btw.error", { message: exchange.error ?? "" })}</span>
						<Button variant="secondary" size="compact" shape="pill" className="shrink-0" onClick={() => onRetry(exchange.id)}>
							<RotateCcw size={12} aria-hidden="true" />
							{t("btw.retry")}
						</Button>
					</span>
				) : (
					<>
						<MarkdownArtifact content={exchange.answer} />
						<div className="mt-2 flex flex-wrap items-center gap-1 text-xs text-[var(--inno-text-muted)]">
							{exchange.answer.trim() ? (
								<IconButton
									size="xs"
									className="inno-message-action"
									title={copiedAnswer ? t("common.copied") : t("common.copy")}
									aria-label={copiedAnswer ? t("common.copied") : t("common.copy")}
									onClick={() => onCopy(answerCopyKey, exchange.answer)}
								>
									{copiedAnswer ? <Check size={14} /> : <Copy size={14} />}
								</IconButton>
							) : null}
							{!pending ? (
								<IconButton size="xs" className="inno-message-action" title={t("chat.retryLast", "重新生成")} aria-label={t("chat.retryLast", "重新生成")} onClick={() => onRetry(exchange.id)}>
									<RotateCcw size={14} />
								</IconButton>
							) : null}
							{canBringBack ? (
								exchange.broughtBack ? (
									<span className="inline-flex items-center gap-1 px-1.5 text-xs text-[var(--inno-text-subtle)]">
										<Check size={13} aria-hidden="true" />
										{t("btw.broughtBack")}
									</span>
								) : (
									<Button variant="ghost" size="xs" shape="pill" disabled={bringingBackBusy} title={t("btw.bringBackHint")} onClick={() => onBringBack(exchange)}>
										{isBringingBack ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <CornerUpLeft size={13} aria-hidden="true" />}
										{t("btw.bringBack")}
									</Button>
								)
							) : null}
							<Button variant="ghost" size="xs" shape="pill" disabled={savingNoteBusy} onClick={() => onSaveAsNote(exchange)}>
								{isSavingNote ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <FileText size={12} aria-hidden="true" />}
								<span>{t("btw.saveAsNote", "存为笔记")}</span>
							</Button>
						</div>
					</>
				)}
			</div>
		</div>
	);
});
