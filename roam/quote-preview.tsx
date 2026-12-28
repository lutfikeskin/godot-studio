import { Button, IconButton, Stack } from "@earendil-works/elanor-react";
import { ArrowDownwardIcon, ArrowUpwardIcon, CloseIcon } from "@earendil-works/pi-roam/v1/web";
import { useLayoutEffect, useRef } from "react";
import { compose, MAX_REFERENCES, moveReference, type PreviewList } from "./references.ts";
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
	const dialog = useRef<HTMLDialogElement>(null);
	const container = useRef<HTMLElement>(null);
	const text = compose(items);
	const nodes = items.filter((item) => item.body).length;
	const stale = items.some((item) => item.run && item.run !== run);
	const count = items.length;
	const names = items.map((item) => item.label.split("/").at(-1)).join(" · ");
	const info = stale
		? "Önceki çalışmadan alıntı var."
		: nodes > 1
			? "Kare paylaşımı için tek düğüm bırak."
			: undefined;
	useLayoutEffect(() => {
		if ((items.length || notice) && container.current?.parentElement) container.current.parentElement.scrollTop = 0;
	}, [items, notice]);
	return (
		<section
			ref={container}
			className={`${s.pending} ${s.quotes}`}
			data-testid="reference-list"
			aria-label="Alıntı önizlemesi"
		>
			<div className={s.label}>
				<strong title={names}>{count > 1 ? `${count} alıntı · ${names}` : `Alıntı · ${names}`}</strong>
				<Button
					density="compact"
					hierarchy="tertiary"
					type="button"
					data-testid="edit-quotes"
					disabled={busy}
					onClick={() => dialog.current?.showModal()}
				>
					{count > 1 ? "Düzenle" : "Genişlet"}
				</Button>
			</div>
			{target && <small title={target}>Hedef: {target}</small>}
			<pre data-selectable="" key={text} data-testid="quote-preview" dir="ltr">
				{text}
			</pre>
			{bind && <small>Alıntı için boş oturum aç. Mevcut yazı taşınmaz.</small>}
			{(info || notice) && <output>{info || notice}</output>}
			<Stack direction="row" align="center" wrap="wrap" gap="xSmall" className={s.quoteButtons}>
				<Button density="compact" hierarchy="tertiary" type="button" disabled={busy} onClick={() => change([])}>
					Kaldır
				</Button>
				{bind ? (
					<Button density="compact" hierarchy="primary" type="button" pending={busy} onClick={bind}>
						Projeye bağlı oturum aç
					</Button>
				) : (
					<Button
						density="compact"
						hierarchy="primary"
						data-add-quote=""
						type="button"
						disabled={busy}
						onClick={insert}
					>
						Taslağa ekle
					</Button>
				)}
			</Stack>
			<dialog className={s.reviewDialog} aria-label="Alıntıları düzenle" ref={dialog}>
				<Stack className={s.reviewTitle} direction="row" gap="small" align="center">
					<b>
						Alıntılar · {count} / {MAX_REFERENCES}
					</b>
					<IconButton type="button" aria-label="Kapat" title="Kapat" onClick={() => dialog.current?.close()}>
						<CloseIcon />
					</IconButton>
				</Stack>
				{target && <span data-selectable="">Hedef: {target}</span>}
				<div className={s.quoteRows}>
					{items.map((item, i) => (
						<div key={item.id} data-testid="reference-row">
							<span data-selectable="">
								{i + 1}. <bdi>{item.label}</bdi>
								{item.run && item.run !== run && " · Önceki çalışma"}
							</span>
							<IconButton
								type="button"
								aria-label="Yukarı taşı"
								title="Yukarı taşı"
								disabled={!i}
								onClick={() => change(moveReference(items, i, -1))}
							>
								<ArrowUpwardIcon />
							</IconButton>
							<IconButton
								type="button"
								aria-label="Aşağı taşı"
								title="Aşağı taşı"
								disabled={i + 1 === count}
								onClick={() => change(moveReference(items, i, 1))}
							>
								<ArrowDownwardIcon />
							</IconButton>
							<IconButton
								type="button"
								data-remove-quote=""
								aria-label="Alıntıyı sil"
								title="Alıntıyı sil"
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
				<b>Taslağa eklenecek metin</b>
				<pre data-selectable="" dir="ltr">
					{text}
				</pre>
				<small>Yalnızca metin eklenir. Mesaj gönderilmez, erişim izni verilmez.</small>
			</dialog>
		</section>
	);
}
