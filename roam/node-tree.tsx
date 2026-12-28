import { IconButton } from "@earendil-works/elanor-react";
import { CompressIcon } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type BrowserCopy, browserCopy } from "./browser-copy.ts";
import { type Hierarchy, initialOpen, planRows } from "./hierarchy.ts";
import { useLanguage } from "./locale.tsx";
import { PathSearch } from "./path-search.tsx";
import type { Command, SceneItem } from "./protocol.ts";
import s from "./studio.module.css";

type Select = (id: string, frame?: boolean) => void;
const rawName = (node: SceneItem) => node.path.split("/").at(-1) || node.name;

// The breadcrumb uses Godot names, even if a game has a friendlier display label.
export function NodeTrail({ trail, select }: { trail: SceneItem[]; select: Select }) {
	const t = browserCopy[useLanguage()];
	const strip = useRef<HTMLElement>(null);
	const current = trail.at(-1);
	const path = current?.path;
	useLayoutEffect(() => {
		if (path && strip.current) strip.current.scrollLeft = strip.current.scrollWidth;
	}, [path]);
	return (
		<nav ref={strip} className={s.trail} aria-label={t.selectedPath} title={path}>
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
export function ChildPicker({
	nodes,
	select,
	count,
	parent,
	send,
}: {
	nodes: SceneItem[];
	select: Select;
	count?: number;
	parent: string;
	send: (cmd: Command) => void;
}) {
	const t = browserCopy[useLanguage()];
	const total = count ?? nodes.length;
	const [at, turn] = useState(0);
	const offset = at < total ? at : 0;
	const visible = nodes.filter((n, i) => (n.slot ?? i) >= offset && (n.slot ?? i) < offset + PAGE);
	useEffect(() => {
		if (visible.length < Math.min(PAGE, total - offset)) send({ op: "page", id: parent, offset });
	}, [total, offset, visible.length, parent, send]);
	if (!total) return null;
	return (
		<select
			className={`${s.select} ${s.children}`}
			aria-label={t.directChildren}
			value=""
			onChange={(e) => {
				const id = e.target.value;
				if (id === "next" || id === "prev") {
					turn(offset + (id === "next" ? PAGE : -PAGE));
					return;
				}
				if (id) select(id);
			}}
		>
			<option disabled value="">
				{t.children(total)}
				{total > PAGE ? ` · ${offset + 1}–${Math.min(total, offset + PAGE)}` : ""}
			</option>
			{offset > 0 && <option value="prev">← {t.previous}</option>}
			{visible.map((n) => (
				<option value={n.id} key={n.id}>
					{rawName(n)} · {n.type}
				</option>
			))}
			{offset + PAGE < total && <option value="next">{t.next} →</option>}
		</select>
	);
}

function Glyph({ node }: { node: SceneItem }) {
	const kind =
		node.layer === "ui" || node.rect
			? "ui"
			: node.layer === "2d" || node.position?.length === 2
				? "flat"
				: node.layer === "3d" || node.position
					? "space"
					: "group";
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

const ROW = 29;
const PAGE = 48;
export function NodeTree({
	catalog,
	request,
	rev = 0,
	indexed = true,
	limited = false,
	tree,
	selected,
	playing,
	select,
	pick,
}: {
	tree: Hierarchy;
	catalog?: Hierarchy;
	request?: (cmd: Command) => void;
	rev?: number;
	indexed?: boolean;
	limited?: boolean;
	selected: string;
	playing: boolean;
	select: Select;
	pick: number;
}) {
	const t = browserCopy[useLanguage()];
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
	const shown = filter.trim() && catalog ? catalog : tree;
	const rows = useMemo(() => planRows(shown, open, filter), [shown, open, filter]);
	const [top, setTop] = useState(0);
	const [desired, focusAt] = useState<number | null>(null);
	const first = Math.max(0, Math.min(rows.length - PAGE, top - 8));
	const last = Math.min(rows.length, first + PAGE);
	const indices = Array.from({ length: last - first }, (_, i) => i + first);
	const tabIndex = rows.positions.get(cursor) ?? -1;
	const tab =
		tabIndex >= first && tabIndex < last ? cursor : indices.map((i) => rows.known.get(i)).find(Boolean)?.node.id;
	const lastScroll = useRef("");
	const highlight = rows.positions.get(selected);
	const searching = !!filter.trim();
	useLayoutEffect(() => {
		const box = root.current;
		if (!box) return;
		const reveal = !playing && !searching && highlight !== undefined && lastScroll.current !== key;
		if (!selected || playing || searching) lastScroll.current = "";
		const index = desired ?? (reveal ? highlight : undefined);
		if (index === undefined) return;
		if (reveal) lastScroll.current = key;
		const y = index * ROW;
		if (y < box.scrollTop || y + ROW > box.scrollTop + box.clientHeight) {
			box.scrollTop = Math.max(0, y - Math.floor(box.clientHeight / 2));
			setTop(Math.floor(box.scrollTop / ROW));
		}
		if (desired !== null && desired >= first && desired < last && rows.known.has(desired)) {
			const el = box.querySelector<HTMLDivElement>(`[data-row="${desired}"]`);
			if (el) {
				el.focus({ preventScroll: true });
				focusAt(null);
			}
		}
	}, [key, selected, playing, searching, highlight, desired, rows, first, last]);
	const sent = useRef({ rev: -1, tree, keys: new Set<string>() });
	useEffect(() => {
		if (!request) return;
		if (sent.current.rev !== rev) sent.current = { rev, tree, keys: new Set() };
		if (sent.current.tree !== tree) {
			const keys = new Set<string>();
			if (sent.current.keys.has("index")) keys.add("index");
			sent.current = { rev, tree, keys };
		}
		const queue = sent.current.keys;
		if (searching && !indexed && !queue.has("index")) {
			queue.add("index");
			request({ op: "index" });
		}
		for (let i = first; i < last; i++) {
			if (rows.known.has(i)) continue;
			const gap = rows.missing(i);
			if (!gap) continue;
			const offset = Math.floor(gap.offset / PAGE) * PAGE;
			const id = gap.parent.id;
			const k = `${id}:${offset}`;
			if (!queue.has(k)) {
				queue.add(k);
				request({ op: "page", id, offset });
			}
		}
	}, [request, first, last, rev, rows, searching, indexed, tree]);
	function expand(id: string, visible: boolean) {
		setOpen((old) => {
			const next = new Set(old);
			if (visible) next.add(id);
			else next.delete(id);
			return next;
		});
	}
	function go(id: string, frame = false) {
		if (playing) return;
		search("");
		move(id);
		if (id === selected) expand(id, true);
		select(id, frame);
	}
	function jump(i: number) {
		if (i < 0 || i >= rows.length) return;
		focusAt(i);
	}
	function navigate(event: KeyboardEvent<HTMLDivElement>, i: number) {
		if (playing) return;
		const row = rows.known.get(i);
		if (!row) return;
		const { node, count, expanded } = row;
		switch (event.key) {
			case "f":
			case "F":
				if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
				go(node.id, true);
				break;
			case "Enter":
			case " ":
				if (!(event.target instanceof HTMLElement) || event.target.getAttribute("role") !== "treeitem") return;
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
					const parent = shown.parents.get(node.id);
					if (parent) jump(rows.positions.get(parent.id) ?? -1);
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
				<search className={s.filter}>
					<PathSearch
						label={t.searchNodes}
						onDown={!playing ? () => jump(0) : undefined}
						value={filter}
						onChange={(next) => {
							search(next);
							setTop(0);
							focusAt(null);
							if (root.current) root.current.scrollTop = 0;
						}}
					/>
				</search>
				<IconButton
					aria-label={t.collapseBranches}
					title={t.collapseBranches}
					onClick={() => {
						search("");
						const folded = new Set(tree.roots.map((n) => n.id));
						for (const n of ancestors) folded.add(n);
						setOpen(folded);
						move(selected);
					}}
				>
					<CompressIcon />
				</IconButton>
			</div>
			<div
				className={s.tree}
				ref={root}
				role="tree"
				onFocus={(e) => {
					const el = e.target.closest<HTMLElement>("[data-row]");
					if (el) {
						const row = rows.known.get(Number(el.dataset.row));
						if (row) move(row.node.id);
					}
				}}
				onKeyDown={(e) => {
					if (!(e.target instanceof Element)) return;
					const el = e.target.closest<HTMLElement>("[data-row]");
					if (el) navigate(e, Number(el.dataset.row));
				}}
				onClick={(e) => {
					if (!(e.target instanceof Element)) return;
					const el = e.target.closest<HTMLElement>("[data-row]");
					const btn = e.target.closest("button");
					if (!el || !btn || btn.disabled) return;
					const row = rows.known.get(Number(el.dataset.row));
					if (!row || el.dataset.branch !== row.node.path) return;
					if (btn.hasAttribute("data-toggle")) expand(row.node.id, !row.expanded);
					else if (btn.dataset.node === row.node.id) go(row.node.id, e.detail === 2);
				}}
				aria-label={t.sceneTree}
				data-full={!selected && !playing}
				data-size={rows.length}
				onScroll={(e) => setTop(Math.floor(e.currentTarget.scrollTop / ROW))}
			>
				{first > 0 && <div role="presentation" style={{ height: first * ROW }} />}
				{indices.map((i) => {
					const row = rows.known.get(i);
					if (!row)
						return (
							<div aria-hidden="true" className={s.waitRow} key={`gap-${i}`}>
								…
							</div>
						);
					return (
						<TreeRow
							key={row.node.id}
							t={t}
							{...row}
							i={i}
							selectedHere={selected === row.node.id && !playing}
							tab={row.node.id === tab}
							playing={playing}
							ancestor={ancestors.has(row.node.id)}
							searching={searching}
						/>
					);
				})}
				{last < rows.length && <div role="presentation" style={{ height: (rows.length - last) * ROW }} />}
			</div>
			{searching &&
				(!indexed ? (
					<small>{t.searchingBranches}</small>
				) : limited ? (
					<small>{t.searchLimited}</small>
				) : !rows.length ? (
					<small>{t.noNodes}</small>
				) : null)}
		</>
	);
}

// Keep the common path (a hit in an already loaded window) to two changed
// rows. Events bubble to the tree, which owns the current plan and revision.
const TreeRow = memo(function TreeRow({
	t,
	node,
	i,
	depth,
	count,
	expanded,
	context,
	playing,
	searching,
	ancestor,
	tab,
	selectedHere,
}: {
	t: BrowserCopy;
	node: SceneItem;
	i: number;
	depth: number;
	count: number;
	expanded: boolean;
	context: boolean;
	playing: boolean;
	searching: boolean;
	ancestor: boolean;
	tab: boolean;
	selectedHere: boolean;
}) {
	return (
		<div
			role="treeitem"
			data-row={i}
			tabIndex={!playing && tab ? 0 : -1}
			aria-level={depth + 1}
			aria-selected={selectedHere}
			aria-label={node.name}
			aria-expanded={count ? expanded : undefined}
			data-branch={node.path}
			className={s.treeRow}
			data-line={ancestor}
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
					aria-label={`${node.name} · ${expanded ? t.collapseBranch : t.expandBranch}`}
					title={t.children(count)}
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
			>
				<Glyph node={node} />
				<span className={s.treeName}>{node.name}</span>
				{!!count && <small>{count}</small>}
			</button>
		</div>
	);
});
