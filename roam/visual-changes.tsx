import { Button, Chip, IconButton, Stack } from "@earendil-works/elanor-react";
import { CloseIcon } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, useLayoutEffect, useRef, useState } from "react";
import { useLanguage } from "./locale.tsx";
import clarity from "./quote-clarity.module.css";
import studio from "./studio.module.css";
import type { ChangeRow, ChangeValue, VisualChanges } from "./visual.ts";
import s from "./visual-changes.module.css";
import { visualCopy } from "./visual-copy.ts";

// Give each reviewed value its own checkbox state and DOM target. A press on
// a replaced row must not land on the button that takes its place.
function version(row: ChangeRow) {
	return `${row.key}:${row.stamp}`;
}

function preventRepeat(e: KeyboardEvent<HTMLElement>) {
	if (e.repeat && (e.key === "Enter" || e.key === " ")) {
		e.preventDefault();
		e.stopPropagation();
	}
}

function Values({ row }: { row: ChangeRow }) {
	const t = visualCopy[useLanguage()];
	function format(value: ChangeValue, exact = false) {
		if (typeof value === "string") return value;
		if (typeof value === "boolean") return value ? t.visible : t.hidden;
		function vector(values: number[], unit = "") {
			const parts = values.map((n) => `${exact ? n : Number(n.toFixed(3))}${unit}`);
			return parts.length === 1 ? parts[0] : `(${parts.join(", ")})`;
		}
		if (Array.isArray(value)) return vector(value);
		return `${vector(value.rotation, "°")} · ${vector(value.scale)}`;
	}
	function value(side: "before" | "after", text: string) {
		const color = row[side];
		return (
			<span>
				<span className={studio.srOnly}>{t[side]}: </span>
				{typeof color === "string" && <span className={s.swatch} style={{ backgroundColor: color }} />}
				{text}
			</span>
		);
	}
	function compare(before: string, after: string) {
		return (
			<div className={s.values} data-selectable="">
				{value("before", before)}
				<span aria-hidden="true">→</span>
				{value("after", after)}
			</div>
		);
	}
	const before = format(row.before);
	const after = format(row.after);
	const from = format(row.before, true);
	const to = format(row.after, true);
	// Never round a small edit into an apparent no-op.
	if (before === after) return compare(from, to);
	return (
		<>
			{compare(before, after)}
			{(before !== from || after !== to) && (
				<details>
					<summary>{t.exact}</summary>
					{compare(from, to)}
				</details>
			)}
		</>
	);
}

export function VisualTray({
	changes: { rows, overflow } = { rows: [], overflow: false },
	onEmpty,
	locked,
	revert,
	quote,
}: {
	changes?: VisualChanges;
	onEmpty: () => void;
	locked: boolean;
	revert: (row: ChangeRow) => void;
	quote: (rows: ChangeRow[]) => void;
}) {
	const t = visualCopy[useLanguage()];
	const dialog = useRef<HTMLDialogElement>(null);
	const close = useRef<HTMLButtonElement>(null);
	const [open, setOpen] = useState(false);
	const [checks, setChecks] = useState(() => new Map<string, boolean>());
	const available = !!rows.length || overflow;
	useLayoutEffect(() => {
		if (!open) return;
		if (!available) {
			setOpen(false);
			onEmpty();
		} else if (!dialog.current?.open) dialog.current?.showModal();
	}, [open, available, onEmpty]);
	if (!available) return null;
	const count = `${rows.length}${overflow ? "+" : ""}`;
	const isChecked = (row: ChangeRow) => !row.stale && !!checks.get(version(row));
	const selected = open ? rows.filter(isChecked) : [];
	function entry(row: ChangeRow) {
		const id = version(row);
		const field = t.fields[row.field];
		const label = `${field} · ${row.path}`;
		return (
			<li key={id} data-testid="change-row" data-field={row.field} data-stale={row.stale}>
				<div className={s.head}>
					<label>
						<input
							type="checkbox"
							data-testid="change-select"
							aria-label={`${t.include}: ${label}`}
							title={row.stale ? t.stale : t.include}
							disabled={locked || row.stale}
							checked={isChecked(row)}
							onChange={(e) => {
								const { checked } = e.currentTarget;
								setChecks((old) => new Map(old).set(id, checked));
							}}
						/>
						{field}
					</label>
					<Button
						type="button"
						hierarchy="tertiary"
						density="compact"
						data-testid="change-revert"
						aria-label={`${t.revert}: ${label}`}
						title={row.stale ? t.stale : t.undoable}
						disabled={locked || row.stale}
						onClick={(e) => {
							if (e.detail > 1) return;
							// Focus a stable control, never the next Revert under a held key.
							close.current?.focus({ preventScroll: true });
							revert(row);
						}}
					>
						{t.revert}
					</Button>
				</div>
				<bdi className={s.path} data-selectable="" dir="ltr">
					{row.path}
				</bdi>
				<Values row={row} />
				{row.stale && <span className={s.warning}>{t.stale}</span>}
			</li>
		);
	}
	return (
		<>
			<Button
				type="button"
				hierarchy="secondary"
				density="compact"
				className={s.trigger}
				data-testid="changes-open"
				aria-label={`${t.changes} · ${count}`}
				aria-haspopup="dialog"
				title={`${t.title} · ${count}`}
				aria-description={t.previewOnly}
				disabled={locked}
				onKeyDownCapture={preventRepeat}
				onClick={() => {
					// Initialize only on open. A new version arriving during review needs a fresh check.
					setChecks((old) => new Map(rows.map((r) => [version(r), !r.stale && (old.get(version(r)) ?? true)])));
					setOpen(true);
				}}
			>
				<span className={s.caption}>{t.changes}</span>
				<span className={s.count}>{count}</span>
			</Button>
			{open && (
				<dialog
					ref={dialog}
					className={studio.reviewDialog}
					data-testid="changes-dialog"
					aria-label={t.title}
					onKeyDownCapture={preventRepeat}
					onClose={() => setOpen(false)}
				>
					<Stack className={studio.reviewTitle} direction="row" gap="small" align="center">
						<Stack direction="row" align="center" wrap="wrap" gap="small">
							<b>
								{t.title} · {count}
							</b>
							<Chip.Root density="compact" variant="soft">
								<Chip.Label>{t.previewOnly}</Chip.Label>
							</Chip.Root>
						</Stack>
						<IconButton
							ref={close}
							type="button"
							data-testid="changes-close"
							aria-label={t.close}
							title={t.close}
							onClick={() => dialog.current?.close()}
						>
							<CloseIcon />
						</IconButton>
					</Stack>
					<Stack gap="xSmall">
						<p>{t.local}</p>
						<small>{t.undoable}</small>
					</Stack>
					{overflow && <p className={s.warning}>{t.overflow}</p>}
					{!!rows.length && <ul className={s.list}>{rows.map(entry)}</ul>}
					<Stack className={studio.quoteButtons} direction="row" wrap="wrap" align="center" gap="small">
						<small className={clarity.selection}>{t.selection}</small>
						<Button
							type="button"
							data-testid="changes-quote"
							disabled={locked || !selected.length}
							onClick={() => {
								if (!dialog.current?.open) return;
								setOpen(false);
								dialog.current.close();
								quote(selected);
							}}
						>
							{t.preview} ({selected.length})
						</Button>
					</Stack>
				</dialog>
			)}
		</>
	);
}
