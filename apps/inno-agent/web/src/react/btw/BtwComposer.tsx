import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from "react";
import { ArrowUp, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { btwStore } from "../../stores/btw-store.js";
import { Tooltip } from "../ui/index.js";
import type { BtwTabState } from "../../types/btw.js";

export interface BtwComposerProps {
	sessionId: string;
	activeTab: BtwTabState;
	pending: boolean;
	inputRef: RefObject<HTMLTextAreaElement | null>;
	onSend: () => void;
	onKeyDown: (event: ReactKeyboardEvent<HTMLTextAreaElement>) => void;
}

export function BtwComposer({ sessionId, activeTab, pending, inputRef, onSend, onKeyDown }: BtwComposerProps) {
	const { t } = useTranslation();
	return (
		<div className="shrink-0 px-3 pb-3 pt-1.5">
			<div className="inno-btw-composer inno-btw-composer--floating">
				<textarea
					ref={inputRef}
					className="inno-btw-composer-input"
					placeholder={t("btw.placeholder")}
					rows={1}
					value={activeTab.draft}
					onChange={(event) => btwStore.setDraft(sessionId, activeTab.id, event.target.value)}
					onKeyDown={onKeyDown}
				/>
				<Tooltip label={pending ? t("btw.thinking") : t("btw.send")}>
					<button
						type="button"
						className="inno-composer-send flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-35"
						aria-label={pending ? t("btw.thinking") : t("btw.send")}
						disabled={pending || !activeTab.draft.trim()}
						title={pending || !activeTab.draft.trim() ? t("btw.send") : undefined}
						onClick={onSend}
					>
						{pending ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <ArrowUp size={15} strokeWidth={2.2} />}
					</button>
				</Tooltip>
			</div>
		</div>
	);
}
