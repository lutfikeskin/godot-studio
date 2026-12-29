import { Button, Chip, IconButton, Stack } from "@earendil-works/elanor-react";
import { ArrowDownwardIcon, ArrowUpwardIcon, CloseIcon } from "@earendil-works/pi-roam/v1/web";
import { useLayoutEffect, useRef } from "react";
import { browserCopy } from "./browser-copy.ts";
import { useLanguage } from "./locale.tsx";
import clarity from "./quote-clarity.module.css";
import { quoteCopy } from "./quote-copy.ts";
import { compose, MAX_REFERENCES, moveReference, type PreviewList, referenceWarning } from "./references.ts";
import s from "./studio.module.css";

export function QuotePreview({
	items,
	run,
	target,
	notice,
	busy,
	bind,
	change,
	insert,
}: {
	items: PreviewList;
	run?: string;
	target?: string;
	notice?: string;
	busy: boolean;
	bind?: () => void;
	change: (items: PreviewList) => void;
	insert: () => void;
}) {
	const language = useLanguage();
	const t = browserCopy[language];
	const copy = quoteCopy[language];
	const dialog = useRef<HTMLDialogElement>(null);
	const container = useRef<HTMLElement>(null);
	const text = compose(items);
	const lines = copy.lines(text.split("\n").length);
	const nodes = items.filter((item) => item.body).length;
	const stale = items.some((item) => item.run && item.run !== run);
	const count = items.length;
	const names = items.map((item) => item.label.split("/").at(-1)).join(" · ");
	const info = stale ? t.staleQuote : nodes > 1 ? t.singleNode : undefined;
	// A translated warning must not scroll an active trial out of view.
	useLayoutEffect(() => {
		if ((items.length || notice) && container.current?.parentElement) container.current.parentElement.scrollTop = 0;
	}, [items, notice]);
	return (
		<section
			ref={container}
			className={`${s.pending} ${s.quotes}`}
			data-testid="reference-list"
			aria-label={t.quotePreview}
		>
			<div className={s.label}>
				<strong title={names}>{t.quoteTitle(count, names)}</strong>
				<Button
					density="compact"
					hierarchy="tertiary"
					type="button"
					data-testid="edit-quotes"
					aria-haspopup="dialog"
					title={`${t.draftText} · ${lines}`}
					disabled={busy}
					onClick={() => dialog.current?.showModal()}
				>
					{count > 1 ? t.edit : t.expand}
				</Button>
			</div>
			{(target || !bind) && (
				<Stack direction="row" align="center" gap="small" className={s.quoteButtons}>
					<small className={clarity.target} title={target}>
						{target ? t.target(target) : lines}
					</small>
					{!bind && (
						<Chip.Root density="compact" variant="soft" title={t.textOnly}>
							<Chip.Label>{copy.draftOnly}</Chip.Label>
						</Chip.Root>
					)}
				</Stack>
			)}
			<pre className={clarity.payload} data-selectable="" key={text} data-testid="quote-preview" dir="ltr">
				{text}
			</pre>
			{bind && <small>{t.bindHint}</small>}
			{(info || notice) && <output>{info || referenceWarning(notice, language)}</output>}
			<Stack direction="row" align="center" wrap="wrap" gap="xSmall" className={s.quoteButtons}>
				<Button density="compact" hierarchy="tertiary" type="button" disabled={busy} onClick={() => change([])}>
					{t.remove}
				</Button>
				{bind ? (
					<Button density="compact" hierarchy="primary" type="button" pending={busy} onClick={bind}>
						{t.openProjectSession}
					</Button>
				) : (
					<Button
						density="compact"
						hierarchy="primary"
						data-add-quote=""
						aria-description={t.textOnly}
						type="button"
						disabled={busy}
						onClick={insert}
					>
						{t.addToDraft}
					</Button>
				)}
			</Stack>
			<dialog className={s.reviewDialog} aria-label={t.editQuotes} ref={dialog}>
				<Stack className={s.reviewTitle} direction="row" gap="small" align="center">
					<b>
						{t.quotes} · {count} / {MAX_REFERENCES}
					</b>
					<IconButton type="button" aria-label={t.close} title={t.close} onClick={() => dialog.current?.close()}>
						<CloseIcon />
					</IconButton>
				</Stack>
				{target && <span data-selectable="">{t.target(target)}</span>}
				<div className={s.quoteRows}>
					{items.map((item, i) => (
						<div key={item.id} data-testid="reference-row">
							<span data-selectable="">
								{i + 1}. <bdi>{item.label}</bdi>
								{item.run && item.run !== run && ` · ${t.previousRun}`}
							</span>
							<IconButton
								type="button"
								aria-label={t.moveUp}
								title={t.moveUp}
								disabled={!i}
								onClick={() => change(moveReference(items, i, -1))}
							>
								<ArrowUpwardIcon />
							</IconButton>
							<IconButton
								type="button"
								aria-label={t.moveDown}
								title={t.moveDown}
								disabled={i + 1 === count}
								onClick={() => change(moveReference(items, i, 1))}
							>
								<ArrowDownwardIcon />
							</IconButton>
							<IconButton
								type="button"
								data-remove-quote=""
								aria-label={t.removeQuote}
								title={t.removeQuote}
								onClick={() => {
									if (count === 1) dialog.current?.close();
									else {
										const buttons =
											dialog.current?.querySelectorAll<HTMLButtonElement>("[data-remove-quote]");
										// Focus a surviving sibling before this row unmounts.
										(buttons?.[i + 1] ?? buttons?.[i - 1])?.focus();
									}
									change(items.filter((ref) => ref !== item));
								}}
							>
								<CloseIcon />
							</IconButton>
						</div>
					))}
				</div>
				<Stack direction="row" gap="small" align="center" wrap="wrap">
					<b>{t.draftText}</b>
					<small>{lines}</small>
				</Stack>
				<pre className={clarity.payload} data-selectable="" key={text} dir="ltr">
					{text}
				</pre>
				<small>{t.textOnly}</small>
			</dialog>
		</section>
	);
}
