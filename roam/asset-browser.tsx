import { Button, IconButton, Stack } from "@earendil-works/elanor-react";
import {
	ChevronLeftIcon,
	ChevronRightIcon,
	ExpandLessIcon,
	ExpandMoreIcon,
	LayersIcon,
} from "@earendil-works/pi-roam/v1/web";
import { type DragEvent, type KeyboardEvent, type Ref, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import a from "./asset-clarity.module.css";
import { browserCopy, filterCards } from "./browser-copy.ts";
import { useLanguage } from "./locale.tsx";
import { PathSearch } from "./path-search.tsx";
import type { ResourceCard, ResourceShelf } from "./resource-cards.ts";
import s from "./studio.module.css";

type Props = {
	shelf: ResourceShelf;
	scene: string;
	quote: (item: ResourceCard) => void;
	place?: (card: ResourceCard) => void;
	eligible?: (card: ResourceCard) => boolean;
	blocked: boolean;
	start: (e: DragEvent<HTMLButtonElement>, card: ResourceCard) => void;
	clear: () => void;
};

const PAGE = 12;
const icons = {
	image: "M3 4h18v16H3zM3 17l6-6 4 4 2-2 6 6M16 8h1v1h-1z",
	sound: "M3 10v4m4-9v14m5-16v18m5-14v10m4-7v4",
	model: "M12 2 2 16l10 6 10-6zM12 2v20M2 16l10-5 10 5",
	scene: "M3 9h18v11H3zM3 9 2 5l18-3 1 4zM7 4l3 3.5M14 3l3 3.5M10 13l4 2-4 2z",
	script: "M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16",
	resource: "M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5v4",
	shader: "M2 14c7-1 7-2 8-9 1 7 1 8 8 9-7 1-7 2-8 8-1-6-1-7-8-8ZM18 2v7m-3.5-3.5h7",
};

function Icon({ name }: { name: keyof typeof icons }) {
	return (
		<svg
			aria-hidden="true"
			width="16"
			height="16"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.7"
			strokeLinejoin="round"
			strokeLinecap="round"
		>
			<path d={icons[name]} />
		</svg>
	);
}

export function AssetBrowser(props: Props) {
	const t = browserCopy[useLanguage()];
	const [open, setOpen] = useState(false);
	const toggle = useRef<HTMLButtonElement>(null);
	const id = useId();
	const { cards, total } = props.shelf;
	const count = total > cards.length ? `${cards.length} / ${total}` : cards.length;
	const scope = `${t.localOnly} · ${t.launchResources}`;
	const drawer = useRef<HTMLElement>(null);
	const keyboard = useRef(false);
	useLayoutEffect(() => {
		// The drawer precedes its trigger in the tab order. Enter it even on
		// touch screens, without opening a virtual keyboard after a tap.
		const panel = drawer.current;
		if (!open || !panel) return;
		if (keyboard.current || matchMedia("(pointer:fine)").matches) panel.querySelector("input")?.focus();
		else panel.focus();
	}, [open]);
	return (
		<div className={`${s.assetShelf} ${a.shelf}`} data-open={open}>
			{open && (
				<section
					id={id}
					ref={drawer}
					tabIndex={-1}
					data-testid="asset-browser"
					className={s.assetDrawer}
					aria-label={t.launchResources}
					onKeyDown={(e) => {
						if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
						e.preventDefault();
						e.stopPropagation();
						setOpen(false);
						toggle.current?.focus();
					}}
				>
					<Drawer key={props.scene} {...props} />
				</section>
			)}
			<Stack className={a.bar} direction="row" align="center" gap="small">
				<Button
					ref={toggle}
					className={a.toggle}
					type="button"
					density="compact"
					hierarchy="tertiary"
					iconStart={<LayersIcon />}
					iconEnd={open ? <ExpandMoreIcon /> : <ExpandLessIcon />}
					data-testid="assets-toggle"
					aria-expanded={open}
					aria-controls={open ? id : undefined}
					aria-description={scope}
					title={scope}
					onClick={(event) => {
						keyboard.current = event.detail === 0;
						setOpen(!open);
					}}
				>
					{t.assets} ({count})
				</Button>
				{open && (
					<small>
						{t.localOnly}
						<span> · {t.launchResources}</span>
					</small>
				)}
			</Stack>
		</div>
	);
}

function Drawer({ shelf, scene, quote, place, eligible, blocked, start: lift, clear }: Props) {
	const language = useLanguage();
	const t = browserCopy[language];
	const [query, setQuery] = useState("");
	const [kind, setKind] = useState("");
	const [start, setStart] = useState(0);
	const [selection, select] = useState<ResourceCard>();
	const activeCard = useRef<HTMLButtonElement>(null);
	const results = useMemo(() => filterCards(shelf.cards, kind, query, language), [shelf.cards, kind, query, language]);
	const page = useMemo(() => results.slice(start, start + PAGE), [results, start]);
	// A removed source may never receive dragend. A replacement snapshot may
	// even reuse the same button for a different card with the same key.
	useLayoutEffect(() => {
		if (page.length) return clear;
	}, [clear, page]);
	// Both actions must refer to the exact card still visible in this snapshot and page.
	const item = page.find((card) => card === selection);
	const canPlace = place && eligible;
	function turn(offset: number) {
		setStart(offset);
		select(undefined);
	}
	return (
		<>
			<div className={s.assetTools}>
				<div className={s.filter}>
					<PathSearch
						label={t.searchAssets}
						asset
						onDown={page.length ? () => activeCard.current?.focus() : undefined}
						value={query}
						onChange={(next) => {
							setQuery(next);
							turn(0);
						}}
					/>
				</div>
				<select
					className={s.select}
					data-testid="asset-kind"
					aria-label={t.assetType}
					value={kind}
					onChange={(e) => {
						setKind(e.currentTarget.value);
						turn(0);
					}}
				>
					<option value="">{t.allTypes}</option>
					{Object.entries(t.kinds).map(([value, label]) => (
						<option key={value} value={value}>
							{label}
						</option>
					))}
				</select>
				<output>
					{results.length > PAGE
						? `${start + 1}–${start + page.length} / ${results.length}`
						: t.results(results.length)}
				</output>
				{results.length > PAGE && (
					<>
						<IconButton aria-label={t.previousPage} disabled={!start} onClick={() => turn(start - PAGE)}>
							<ChevronLeftIcon />
						</IconButton>
						<IconButton
							aria-label={t.nextPage}
							disabled={start + PAGE >= results.length}
							onClick={() => turn(start + PAGE)}
						>
							<ChevronRightIcon />
						</IconButton>
					</>
				)}
			</div>
			{page.length ? (
				<div className={s.assetBody}>
					<Cards
						activeCard={activeCard}
						start={lift}
						clear={clear}
						eligible={canPlace}
						key={`${start}:${kind}:${query}`}
						page={page}
						scene={scene}
						selected={item}
						select={select}
					/>
					{item ? (
						<div className={s.assetDetails} key={item.key}>
							<Stack direction="column" gap="xxSmall" data-selectable="" aria-live="polite">
								<strong>
									<bdi dir="ltr">{item.key}</bdi>
								</strong>
								<div>
									{t.kinds[item.kind]}
									{item.root && ` · ${item.root}`}
									{item.width && ` · ${item.width} × ${item.height} px`}
									{item.model && ` · ${t.model(item.model)}`}
									{item.sampleRate &&
										item.frames &&
										item.channels &&
										` · ${t.audio(item.sampleRate, item.channels, item.frames)}`}
									{item.nodes !== undefined && ` · ${t.nodes(item.nodes)}`} · {t.bytes(item.bytes)}
								</div>
								{item.colors.length > 0 && (
									<div>
										{t.colors}: {item.colors.join(" · ")}
									</div>
								)}
								{item.links.length > 0 && (
									<div>
										{t.links}: {item.links.join(" · ")}
									</div>
								)}
							</Stack>
							{blocked && <output>{t.preparingSession}</output>}
							<div className={s.assetActions}>
								<Button
									density="compact"
									hierarchy="secondary"
									data-testid="asset-quote"
									type="button"
									title={t.quoteHint}
									disabled={blocked}
									onClick={() => quote(item)}
								>
									{t.quote}
								</Button>
								{place && eligible?.(item) && (
									<Button
										density="compact"
										hierarchy="secondary"
										data-testid="asset-place"
										type="button"
										title={t.placeHint}
										aria-haspopup="dialog"
										onClick={(e) => {
											if (!e.isTrusted || e.detail > 1) return;
											// The button goes away while the dialog is open.
											// Give native focus restoration a stable anchor.
											e.currentTarget
												.closest("section")
												?.querySelector<HTMLButtonElement>('button[data-key][aria-pressed="true"]')
												?.focus({ preventScroll: true });
											place(item);
										}}
									>
										{t.place}
									</Button>
								)}
							</div>
						</div>
					) : (
						<div className={s.assetHint}>{canPlace && page.some(canPlace) ? t.assetPlaceHint : t.assetHint}</div>
					)}
				</div>
			) : (
				<div className={s.assetHint}>{t.noAssets}</div>
			)}
		</>
	);
}

// One tab stop for the page. Moving focus never changes the selection.
function Cards({
	activeCard,
	page,
	start,
	clear,
	eligible,
	scene,
	selected,
	select,
}: {
	activeCard: Ref<HTMLButtonElement>;
	page: ResourceCard[];
	start: Props["start"];
	clear: Props["clear"];
	eligible?: Props["eligible"];
	scene: string;
	selected?: ResourceCard;
	select: (item: ResourceCard) => void;
}) {
	const t = browserCopy[useLanguage()];
	const [cursor, move] = useState(0);
	function navigate(e: KeyboardEvent<HTMLButtonElement>, index: number) {
		const buttons = Array.from(e.currentTarget.parentElement!.querySelectorAll("button"));
		const columns = buttons.filter((button) => button.offsetTop === buttons[0].offsetTop).length;
		let next: number;
		switch (e.key) {
			case "Home":
				next = 0;
				break;
			case "End":
				next = buttons.length - 1;
				break;
			case "ArrowRight":
				next = index + 1;
				break;
			case "ArrowLeft":
				next = index - 1;
				break;
			case "ArrowDown":
				next = index + columns;
				break;
			case "ArrowUp":
				next = index - columns;
				break;
			default:
				return;
		}
		e.preventDefault();
		buttons[next]?.focus();
	}
	return (
		<div className={s.assetCards} role="toolbar" aria-label={t.assets}>
			{page.map((card, i) => (
				<button
					type="button"
					key={card.key}
					ref={cursor === i ? activeCard : undefined}
					data-testid="asset-card"
					data-key={card.key}
					data-kind={card.kind}
					aria-pressed={card === selected}
					aria-label={`${card.key} · ${card.key === scene ? t.launchScene : t.kinds[card.kind]}`}
					tabIndex={cursor === i ? 0 : -1}
					title={`${card.key} · ${eligible?.(card) ? t.dragToSceneOrAgent : t.dragToAgent}`}
					draggable
					onDragStart={(e) => start(e, card)}
					onDragEnd={clear}
					onKeyDown={(e) => navigate(e, i)}
					onFocus={() => move(i)}
					onClick={() => select(card)}
				>
					<Icon name={card.kind} />
					<strong>{card.key.split("/").at(-1)}</strong>
					<small>
						{card.key === scene ? t.launchScene : t.kinds[card.kind]}
						{card.root && ` · ${card.root}`}
					</small>
					{card.colors.length > 0 && (
						<span className={s.assetPalette} aria-hidden="true">
							{card.colors.map((color) => (
								<span key={color} title={color} style={{ backgroundColor: color }} />
							))}
						</span>
					)}
				</button>
			))}
		</div>
	);
}
