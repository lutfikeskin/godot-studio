import { type DragEvent, type KeyboardEvent, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ResourceCard, ResourceShelf } from "./resource-cards.ts";
import s from "./studio.module.css";

type Props = {
	shelf: ResourceShelf;
	scene: string;
	quote: (item: ResourceCard) => void;
	blocked: boolean;
	start: (e: DragEvent<HTMLButtonElement>, card: ResourceCard) => void;
	clear: () => void;
};

const PAGE = 12;
const kinds = { scene: "Sahne", script: "Betik", resource: "Kaynak", shader: "Gölgelendirici" };
const icons = {
	scene: "M3 9h18v11H3zM3 9 2 5l18-3 1 4zM7 4l3 3.5M14 3l3 3.5M10 13l4 2-4 2z",
	script: "M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16",
	resource: "M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5v4",
	shader: "M2 14c7-1 7-2 8-9 1 7 1 8 8 9-7 1-7 2-8 8-1-6-1-7-8-8ZM18 2v7m-3.5-3.5h7",
	shelf: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
	up: "M6 15l6-6 6 6",
	down: "M6 9l6 6 6-6",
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
	const [open, setOpen] = useState(false);
	const toggle = useRef<HTMLButtonElement>(null);
	const id = useId();
	const { cards, total } = props.shelf;
	return (
		<div className={s.assetShelf} data-open={open}>
			{open && (
				<section
					id={id}
					data-testid="asset-browser"
					className={s.assetDrawer}
					aria-label="Açılış paketindeki kaynaklar"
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
			<button
				ref={toggle}
				className={s.assetToggle}
				type="button"
				data-testid="assets-toggle"
				aria-expanded={open}
				aria-controls={open ? id : undefined}
				onClick={() => setOpen(!open)}
			>
				<Icon name="shelf" />
				<strong>Varlıklar</strong>
				<span>
					{cards.length}
					{total > cards.length && ` / ${total}`}
				</span>
				<small>Yalnızca yerel · Açılış paketindeki kaynaklar</small>
				<Icon name={open ? "down" : "up"} />
			</button>
		</div>
	);
}

// Match both Turkish labels and the ASCII spelling of Godot identifiers.
function fold(text: string) {
	return text.toLocaleLowerCase("tr").replaceAll("ı", "i");
}

function Drawer({ shelf, scene, quote, blocked, start: lift, clear }: Props) {
	const search = useRef<HTMLInputElement>(null);
	useLayoutEffect(() => search.current?.focus(), []);
	const [query, setQuery] = useState("");
	const [kind, setKind] = useState("");
	const [start, setStart] = useState(0);
	const [selection, select] = useState<ResourceCard>();
	const results = useMemo(() => {
		const term = fold(query.trim());
		return shelf.cards.filter(
			(card) =>
				(!kind || kind === card.kind) &&
				(!term || fold(`${card.key} ${card.root ?? ""} ${kinds[card.kind]}`).includes(term)),
		);
	}, [shelf, kind, query]);
	const page = results.slice(start, start + PAGE);
	// A quote must refer to the exact card still visible in this snapshot and page.
	const item = page.find((card) => card === selection);
	function turn(offset: number) {
		setStart(offset);
		select(undefined);
	}
	return (
		<>
			<div className={s.assetTools}>
				<input
					ref={search}
					type="search"
					autoComplete="off"
					spellCheck={false}
					data-testid="asset-search"
					aria-label="Varlık ara"
					placeholder="Ad veya tür ara…"
					maxLength={230}
					value={query}
					onChange={(e) => {
						setQuery(e.currentTarget.value);
						turn(0);
					}}
				/>
				<select
					data-testid="asset-kind"
					aria-label="Varlık türü"
					value={kind}
					onChange={(e) => {
						setKind(e.currentTarget.value);
						turn(0);
					}}
				>
					<option value="">Tüm türler</option>
					{Object.entries(kinds).map(([value, label]) => (
						<option key={value} value={value}>
							{label}
						</option>
					))}
				</select>
				<output>
					{results.length > PAGE
						? `${start + 1}–${start + page.length} / ${results.length}`
						: `${results.length} sonuç`}
				</output>
				{results.length > PAGE && (
					<>
						<button type="button" aria-label="Önceki sayfa" disabled={!start} onClick={() => turn(start - PAGE)}>
							←
						</button>
						<button
							type="button"
							aria-label="Sonraki sayfa"
							disabled={start + PAGE >= results.length}
							onClick={() => turn(start + PAGE)}
						>
							→
						</button>
					</>
				)}
			</div>
			{page.length ? (
				<div className={s.assetBody}>
					<Cards
						start={lift}
						clear={clear}
						key={`${start}:${kind}:${query}`}
						page={page}
						scene={scene}
						selected={item}
						select={select}
					/>
					{item ? (
						<div className={s.assetDetails} key={item.key}>
							<div aria-live="polite">
								<strong>{item.key}</strong>
								<div>
									{kinds[item.kind]}
									{item.root && ` · ${item.root}`}
									{item.nodes !== undefined && ` · ${item.nodes} düğüm`} · {item.bytes.toLocaleString("tr")}{" "}
									bayt
								</div>
								{item.colors.length > 0 && <div>Renkler: {item.colors.join(" · ")}</div>}
								{item.links.length > 0 && <div>Bağlantılar: {item.links.join(" · ")}</div>}
							</div>
							{blocked && <output>Oturum hazırlanıyor.</output>}
							<button data-testid="asset-quote" type="button" disabled={blocked} onClick={() => quote(item)}>
								Alıntıla
							</button>
						</div>
					) : (
						<div className={s.assetHint}>Bir varlık seç veya alıntı için Agent paneline sürükle.</div>
					)}
				</div>
			) : (
				<div className={s.assetHint}>Eşleşen varlık yok.</div>
			)}
		</>
	);
}

// One tab stop for the page. Moving focus never changes the selection.
function Cards({
	page,
	start,
	clear,
	scene,
	selected,
	select,
}: {
	page: ResourceCard[];
	start: Props["start"];
	clear: Props["clear"];
	scene: string;
	selected?: ResourceCard;
	select: (item: ResourceCard) => void;
}) {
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
		<div className={s.assetCards} role="toolbar" aria-label="Varlıklar">
			{page.map((card, i) => (
				<button
					type="button"
					key={card.key}
					data-testid="asset-card"
					data-key={card.key}
					data-kind={card.kind}
					aria-pressed={card === selected}
					aria-label={`${card.key} · ${card.key === scene ? "Açılış sahnesi" : kinds[card.kind]}`}
					tabIndex={cursor === i ? 0 : -1}
					title={`${card.key} · Agent’a sürükle`}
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
						{card.key === scene ? "Açılış sahnesi" : kinds[card.kind]}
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
