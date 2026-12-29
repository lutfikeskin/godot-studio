import { Button, Stack } from "@earendil-works/elanor-react";
import { createContext, type KeyboardEvent, useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReviewStatus } from "./frame-access.ts";
import { useLanguage } from "./locale.tsx";
import s from "./studio.module.css";

// An Elanor action can keep focus while pending and turn into the opposite
// action (revoke -> allow) or a confirmation. A held key is not fresh consent.
export function requireNewPress(event: KeyboardEvent<HTMLElement>) {
	if (
		event.repeat &&
		!event.nativeEvent.isComposing &&
		(event.key === "Enter" || event.key === " ") &&
		(event.target instanceof HTMLButtonElement ||
			(event.target instanceof HTMLElement && event.target.getAttribute("role") === "checkbox"))
	) {
		event.preventDefault();
		event.stopPropagation();
	}
}

// A session status does not establish which view owns a live lease.
type Decision = { proposal?: "project" | "script"; writing: boolean; unknown: boolean };
type Reporter = {
	project: (owned: boolean) => void;
	script: (owned: boolean) => void;
	decision: (next?: Decision) => void;
};
export const ReportReview = createContext<Reporter | undefined>(undefined);
export const BeforeSwitch = createContext<(action: () => void) => void>((action) => action());

export function useLocalReview(kind: "project" | "script", owned: boolean) {
	const report = useContext(ReportReview)?.[kind];
	useLayoutEffect(() => {
		report?.(owned);
		return () => report?.(false);
	}, [owned, report]);
}

export function useReportReview(status: ReviewStatus | undefined, current: boolean) {
	const report = useContext(ReportReview)?.decision;
	useLayoutEffect(() => {
		// Even otherwise identical successive proposals need fresh decisions.
		report?.({
			proposal: status?.pending ? (status.pending.files ? "project" : "script") : undefined,
			writing: !!status?.busy,
			unknown: !current,
		});
		return () => report?.();
	}, [status, current, report]);
}

const copy = {
	en: {
		title: "Leave this view?",
		writing: "A file operation is in progress. Leaving does not undo a write.",
		proposal: "Leaving ends sharing and discards the pending proposal.",
		draft: "Leaving stops project sharing and discards any draft. It does not undo writes.",
		unknown: "Review status is unavailable. Leaving could discard a draft or proposal.",
		cancel: "Stay here",
		leave: "Leave anyway",
	},
	tr: {
		title: "Bu görünümden ayrılmak istiyor musun?",
		writing: "Dosya işlemi sürüyor. Ayrılmak yazılanları geri almaz.",
		proposal: "Ayrılırsan paylaşım sona erer ve bekleyen değişiklik önerisi silinir.",
		draft: "Paylaşım sona erer ve varsa proje taslağı silinir. Yazılan dosyalar geri alınmaz.",
		unknown: "Review durumu doğrulanamadı. Ayrılırsan taslağın veya önerin silinebilir.",
		cancel: "Burada kal",
		leave: "Yine de ayrıl",
	},
};

export function useNavigation() {
	const [project, setProject] = useState(false);
	const [script, setScript] = useState(false);
	const [decision, setDecision] = useState<Decision>();
	const report = useMemo<Reporter>(() => ({ project: setProject, script: setScript, decision: setDecision }), []);
	const ready = !!decision?.proposal && !decision.unknown && !decision.writing;
	const state =
		project || (script && (decision?.proposal === "script" || decision?.unknown || decision?.writing))
			? decision
			: undefined;
	const t = copy[useLanguage()];
	const dialog = useRef<HTMLDialogElement>(null);
	const [intent, ask] = useState<{ action: () => void; state: Decision }>();
	useLayoutEffect(() => {
		if (!intent) return;
		if (intent.state !== state) {
			dialog.current?.close();
			ask(undefined);
			return;
		}
		dialog.current?.showModal();
	}, [intent, state]);
	function request(action: () => void) {
		if (state) ask({ action, state });
		else action();
	}
	return {
		request,
		ready,
		report,
		prompt: (
			<dialog
				ref={dialog}
				className={s.reviewDialog}
				data-testid="leave-review"
				onKeyDownCapture={requireNewPress}
				aria-label={t.title}
				onClose={() => ask(undefined)}
			>
				<strong>{t.title}</strong>
				<p>{state?.unknown ? t.unknown : state?.writing ? t.writing : state?.proposal ? t.proposal : t.draft}</p>
				<Stack direction="row" gap="small" wrap="wrap">
					<Button hierarchy="secondary" onClick={() => dialog.current?.close()}>
						{t.cancel}
					</Button>
					<Button
						hierarchy="secondary"
						semantic="negative"
						data-testid="leave-confirm"
						onClick={() => {
							if (!intent || intent.state !== state || !dialog.current?.open) return;
							dialog.current.close();
							ask(undefined);
							intent.action();
						}}
					>
						{t.leave}
					</Button>
				</Stack>
			</dialog>
		),
	};
}
