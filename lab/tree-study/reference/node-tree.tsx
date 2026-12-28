import { type KeyboardEvent, useLayoutEffect, useRef, useState } from "react";
import { type Hierarchy, initialOpen, rowsFor } from "./hierarchy.ts";
import type { SceneItem } from "../../../roam/protocol.ts";
import s from "./studio.module.css";

type Select = (id: string) => void;
const rawName = (node: SceneItem) => node.path.split("/").at(-1) || node.name;

// The breadcrumb uses Godot names, even if a game has a friendlier display label.
export function NodeTrail({ trail, select }: { trail: SceneItem[]; select: Select }) {
	const strip = useRef<HTMLElement>(null);
	const current = trail.at(-1);
	const path = current?.path;
	useLayoutEffect(() => {
		if (path && strip.current) strip.current.scrollLeft = strip.current.scrollWidth;
	}, [path]);
	return (
		<nav ref={strip} className={s.trail} aria-label="Seçili düğüm yolu" title={path}>
			{trail.map((n) => (
				<button
					type="button"
					key={n.id}
					aria-current={n === current ? "location" : undefined}
					data-ancestor={n.path}
					title={n.path}
					onClick={() => select(n.id)}
				>
					{rawName(n)}
				</button>
			))}
		</nav>
	);
}
export function ChildPicker({ nodes, select }: { nodes: SceneItem[]; select: Select }) {
	if (!nodes.length) return null;
	return (
		<select
			className={s.children}
			value=""
			aria-label="Doğrudan alt düğümler"
			onChange={(e) => {
				if (e.target.value) select(e.target.value);
			}}
		>
			<option disabled value="">
				{nodes.length} alt düğüm
			</option>
			{nodes.map((n) => (
				<option value={n.id} key={n.id}>
					{rawName(n)} · {n.type}
				</option>
			))}
		</select>
	);
}

function Glyph({ node }: { node: SceneItem }) {
	const kind = node.rect ? "ui" : node.position?.length === 2 ? "flat" : node.position ? "space" : "group";
	const d =
		kind === "space"
			? "M8 1.5 14 5v6L8 14.5 2 11V5zM2 5l6 3.4L14 5M8 8.4v6"
			: kind === "flat"
				? "M1.5 8 8 2l6.5 6L8 14zM5 8h6M8 5v6"
				: kind === "ui"
					? "M2 3h12v10H2ZM2 6h12M6 6v7"
					: "M3 3h4v4H3zM9 9h4v4H9zM5 7v4h4";
	return (
		<svg
			aria-hidden="true"
			data-kind={kind}
			width="15"
			height="15"
			viewBox="0 0 16 16"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.35"
			strokeLinejoin="round"
		>
			<path d={d} />
		</svg>
	);
}

export function NodeTree({
	tree,
	selected,
	playing,
	select,
	pick,
}: {
	tree: Hierarchy;
	selected: string;
	playing: boolean;
	select: Select;
	pick: number;
}) {
	const [open, setOpen] = useState(() => initialOpen(tree));
	const [filter, search] = useState("");
	const [cursor, move] = useState(selected);
	const root = useRef<HTMLDivElement>(null);
	const trail = tree.trail(selected);
	const ancestors = new Set(trail.slice(0, -1).map((n) => n.id));
	const key = JSON.stringify([selected, trail.map((n) => n.path), pick]);
	const previous = useRef(selected ? "" : "unselected");
	// Expanding/collapsing isn't selection. Reveal only on selection or a new
	// viewport hit, never due to a metrics refresh or an Inspector edit.
	useLayoutEffect(() => {
		if (!selected || playing) {
			previous.current = "unselected";
			return;
		}
		if (previous.current === key) return;
		const first = previous.current === "";
		previous.current = key;
		search("");
		move(selected);
		setOpen((old) => {
			const next = new Set(old);
			for (const n of tree.trail(selected)) {
				if ((n.id !== selected || !first || pick > 0) && tree.children.has(n.id)) next.add(n.id);
			}
			return next;
		});
	}, [key, selected, playing, tree, pick]);
	const rows = rowsFor(tree, open, filter);
	const tab = rows.some((row) => row.node.id === cursor) ? cursor : rows[0]?.node.id;
	const lastScroll = useRef("");
	const visible = rows.some((r) => r.node.id === selected);
	useLayoutEffect(() => {
		if (!visible || playing || filter) {
			lastScroll.current = "";
			return;
		}
		if (lastScroll.current === key) return;
		const btn = root.current?.querySelector<HTMLButtonElement>("[data-node][aria-pressed=true]");
		if (!btn) return;
		lastScroll.current = key;
		btn.scrollIntoView({ block: "nearest", inline: "nearest" });
	}, [key, visible, playing, filter]);
	function expand(id: string, visible: boolean) {
		setOpen((old) => {
			const next = new Set(old);
			if (visible) next.add(id);
			else next.delete(id);
			return next;
		});
	}
	function go(id: string) {
		if (playing) return;
		search("");
		move(id);
		if (id === selected) expand(id, true);
		select(id);
	}
	function jump(i: number) {
		if (i < 0 || i >= rows.length) return;
		move(rows[i].node.id);
		root.current?.querySelectorAll<HTMLDivElement>("[role=treeitem]")[i]?.focus();
	}
	const searching = !!filter.trim();
	function navigate(event: KeyboardEvent<HTMLDivElement>, i: number) {
		if (playing) return;
		const { node, count, expanded } = rows[i];
		switch (event.key) {
			case "Enter":
			case " ":
				if (event.target !== event.currentTarget) return;
				go(node.id);
				break;
			case "ArrowDown":
				jump(i + 1);
				break;
			case "ArrowUp":
				jump(i - 1);
				break;
			case "Home":
				jump(0);
				break;
			case "End":
				jump(rows.length - 1);
				break;
			case "ArrowRight":
				if (count && expanded) jump(i + 1);
				else if (count && !searching) expand(node.id, true);
				break;
			case "ArrowLeft":
				if (count && expanded && !searching) expand(node.id, false);
				else {
					const parent = tree.parents.get(node.id);
					if (parent) jump(rows.findIndex((r) => r.node.id === parent.id));
				}
				break;
			default:
				return;
		}
		event.preventDefault();
	}
	return (
		<>
			<div className={s.treeTools}>
				<input
					type="search"
					className={s.search}
					placeholder="Düğüm ara…"
					aria-label="Nesne ara"
					value={filter}
					onChange={(e) => search(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === "ArrowDown" && !playing) {
							e.preventDefault();
							jump(0);
						} else if (e.key === "Escape") search("");
					}}
				/>
				<button
					type="button"
					aria-label="Dalları topla"
					title="Dalları topla"
					onClick={() => {
						search("");
						const folded = new Set(tree.roots.map((n) => n.id));
						for (const n of ancestors) folded.add(n);
						setOpen(folded);
						move(selected);
					}}
				>
					<svg
						width="16"
						height="16"
						viewBox="0 0 16 16"
						aria-hidden="true"
						fill="none"
						stroke="currentColor"
						strokeWidth="1.4"
					>
						<path d="M4 2l4 4 4-4M4 14l4-4 4 4" />
					</svg>
				</button>
			</div>
			<div className={s.tree} ref={root} role="tree" aria-label="Sahne ağacı" data-full={!selected && !playing}>
				{rows.map(({ node, depth, count, context, expanded }, i) => {
					const selectedHere = selected === node.id && !playing;
					return (
						<div
							role="treeitem"
							key={node.id}
							tabIndex={!playing && node.id === tab ? 0 : -1}
							onFocus={() => move(node.id)}
							onKeyDown={(e) => navigate(e, i)}
							aria-level={depth + 1}
							aria-selected={selectedHere}
							aria-label={node.name}
							aria-expanded={count ? expanded : undefined}
							data-branch={node.path}
							className={s.treeRow}
							data-line={ancestors.has(node.id)}
							data-context={context}
							style={{ paddingInlineStart: Math.min(depth, 10) * 12 }}
						>
							{count ? (
								<button
									type="button"
									tabIndex={-1}
									className={s.twist}
									data-toggle={node.path}
									disabled={searching}
									aria-label={`${node.name} · ${expanded ? "Dalını kapat" : "Dalını aç"}`}
									title={`${count} alt düğüm`}
									onClick={() => expand(node.id, !expanded)}
								>
									<svg
										aria-hidden="true"
										width="13"
										height="13"
										viewBox="0 0 12 12"
										fill="none"
										stroke="currentColor"
										strokeWidth="1.4"
										strokeLinecap="round"
										strokeLinejoin="round"
									>
										<path d={expanded ? "M2.5 4.5 6 8l3.5-3.5" : "M4.5 2.5 8 6l-3.5 3.5"} />
									</svg>
								</button>
							) : (
								<span className={s.leaf} />
							)}
							<button
								type="button"
								data-node={node.id}
								data-path={node.path}
								title={`${node.path} · ${node.type}${node.script ? ` · ${node.script}` : ""}`}
								aria-pressed={selectedHere}
								aria-label={node.name}
								tabIndex={-1}
								disabled={playing}
								onClick={() => go(node.id)}
							>
								<Glyph node={node} />
								<span className={s.treeName}>{node.name}</span>
								{!!count && <small>{count}</small>}
							</button>
						</div>
					);
				})}
			</div>
			{!rows.length && searching && <small>Bu aramayla eşleşen düğüm yok.</small>}
		</>
	);
}
