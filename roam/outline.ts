import { type Hierarchy, hierarchy } from "./hierarchy.ts";
import { decode, field, type Runtime, type SceneItem } from "./protocol.ts";

export type TreeView = { tree: Hierarchy; catalog?: Hierarchy; rev: number; total: number; indexed: boolean };
type Part = {
	kind: "state" | "page" | "chunk" | "end" | "count" | "quote";
	seq: number;
	rev: number;
	reset: boolean;
	prune: string[];
	rows: unknown[];
	total: number;
	indexed: boolean;
};
type Update = { state: Runtime; view: TreeView } | { quote: Runtime } | { sync: string } | { error: string };
const cap = 26000;
const integer = (x: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): x is number =>
	typeof x === "number" && Number.isSafeInteger(x) && x >= min && x <= max;
const isId = (x: unknown): x is string => typeof x === "string" && /^-?\d{1,21}$/.test(x);
function validPart(p: unknown): p is Part {
	const a = p as Part;
	return (
		!!a &&
		integer(a.rev, 1) &&
		integer(a.seq, 1) &&
		integer(a.total, -2, 20000) &&
		typeof a.reset === "boolean" &&
		typeof a.indexed === "boolean" &&
		["state", "page", "chunk", "end", "count", "quote"].includes(a.kind) &&
		Array.isArray(a.rows) &&
		a.rows.length <= 512 &&
		Array.isArray(a.prune) &&
		a.prune.length <= 4 &&
		a.prune.every(field)
	);
}
function unpack(line: unknown): SceneItem | undefined {
	if (!Array.isArray(line) || line.length !== 7) return;
	const [id, path, type, script, layer, slot, count] = line;
	if (
		!isId(id) ||
		!field(path) ||
		!path.startsWith("/root/") ||
		path.endsWith("/") ||
		path.includes("//") ||
		!field(type) ||
		!type ||
		!field(script) ||
		!["2d", "3d", "ui", "other"].includes(layer) ||
		!integer(slot, 0, 99999) ||
		!integer(count, 0, 100000)
	)
		return;
	const at = path.lastIndexOf("/");
	return {
		id,
		path,
		type,
		script,
		layer,
		slot,
		count,
		parent: at === 5 ? "" : path.slice(0, at),
		name: path.slice(at + 1),
		source: "",
		controller: "",
	};
}
function sameRow(a: SceneItem, b: SceneItem) {
	return (
		a.path === b.path &&
		a.slot === b.slot &&
		a.count === b.count &&
		a.type === b.type &&
		a.script === b.script &&
		a.layer === b.layer
	);
}
function validTree(tree: Hierarchy) {
	if (tree.roots.length !== 1 || tree.roots[0].parent || tree.ids.size > cap) return false;
	let width = 1;
	const paths = new Set<string>();
	for (const n of tree.ids.values()) {
		if (paths.has(n.path)) return false;
		paths.add(n.path);
		width += n.count ?? 0;
		if (width > 200000) return false;
		const kids = tree.children.get(n.id);
		if (!kids) continue;
		kids.sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0));
		if (kids.some((k, i) => (k.slot ?? 0) >= (n.count ?? 0) || (i > 0 && k.slot === kids[i - 1].slot))) return false;
	}
	return true;
}

function quoteMatches(scene: Runtime, tree?: Hierarchy) {
	const item = scene.items[0];
	if (!tree || !item || tree.ids.get(item.id)?.count !== scene.childCount) return false;
	const trail = tree.trail(item.id).reverse();
	const childCount = Math.min(scene.childCount ?? 0, 12);
	if (scene.items.length < trail.length + childCount || scene.items.length > trail.length + childCount + 4)
		return false;
	for (const [i, n] of scene.items.entries()) {
		if (i < trail.length) {
			const expected = trail[i];
			if (
				n.id !== expected.id ||
				n.path !== expected.path ||
				n.type !== expected.type ||
				n.parent !== expected.parent
			)
				return false;
		} else if (i < trail.length + childCount) {
			if (n.parent !== item.path || n.path.slice(0, n.path.lastIndexOf("/")) !== item.path) return false;
		} else if (
			!item.source ||
			n.source !== item.source ||
			n.relative !== item.relative ||
			n.origin === item.origin ||
			n.runtimeOnly
		)
			return false;
	}
	return true;
}

// One feed per opaque iframe. A page only changes the sparse outline. A
// property update replaces the detail record, not every node in the tree.
export function sceneFeed(token: string) {
	let seq = 0,
		rev = 0,
		waiting = false;
	let state: Runtime | undefined;
	let tree: Hierarchy | undefined;
	let catalog: Hierarchy | undefined;
	let rows = new Map<string, SceneItem>();
	const staging = new Map<string, SceneItem>();
	const retired = new Set<string>();
	function resync(run: string): Update | undefined {
		if (waiting) return;
		waiting = true;
		return { sync: run };
	}
	function ingest(input: unknown): Update | undefined {
		if (!input || typeof input !== "object") return;
		const data = input as Record<string, unknown>;
		const { run, outline: p } = data;
		if (
			data.channel !== "studio.1" ||
			!field(run) ||
			!run.startsWith(`${token}:`) ||
			retired.has(run) ||
			!validPart(p) ||
			p.seq <= seq
		)
			return;
		const main = p.kind === "state";
		const msg = main || p.kind === "quote" ? decode(input, token) : undefined;
		const scene = msg?.type === "scene" && msg.run !== undefined ? msg : undefined;
		if (main || p.kind === "quote" ? !scene : data.type !== "branch") return;
		if (p.reset && (!main || p.rev <= rev)) return;
		if (state && scene && run === state.run && scene.frame < state.frame) return resync(run);
		if (state && state.run !== run && !p.reset) return;
		if (p.reset && p.prune.length) return;
		if (
			!p.reset &&
			(!state ||
				state.run !== run ||
				waiting ||
				p.seq !== seq + 1 ||
				p.rev < rev ||
				p.rev > rev + 1 ||
				(!main && p.rev !== rev))
		)
			return resync(run);
		if (main && scene && scene.items.length !== (scene.selected ? 1 : 0)) return resync(run);
		if (p.kind === "quote") {
			if (
				!scene ||
				scene.inspector !== undefined ||
				scene.changes !== undefined ||
				scene.changeRequest !== undefined ||
				!state ||
				scene.mode !== "inspect" ||
				state.mode !== "inspect" ||
				!scene.selected ||
				state.selected !== scene.selected ||
				!integer(scene.request, 1) ||
				!integer(scene.childCount, 0, 100000) ||
				scene.items.length > 145 ||
				scene.resource !== state.resource ||
				scene.frame < state.frame ||
				!quoteMatches(scene, tree) ||
				scene.items[0]?.id !== state.selected ||
				scene.items[0].path !== state.items[0]?.path ||
				p.rows.length ||
				p.prune.length
			)
				return resync(run);
			seq = p.seq;
			return { quote: scene };
		}
		const pruning = p.prune.length > 0;
		if (!p.reset && (p.rev !== rev) !== pruning) return resync(run);
		const fresh = p.rows.map(unpack);
		if (fresh.some((n) => !n)) return { error: "Sahne ağacı kaydı geçersiz veya bu sürümün sınırlarını aşıyor." };
		if (p.reset || p.rev !== rev) {
			staging.clear();
			catalog = undefined;
		}
		const batch = p.kind === "chunk" || p.kind === "end";
		if (batch) {
			for (const n of fresh) if (n) staging.set(n.id, n);
			if (staging.size > 20000) return resync(run);
			if (p.kind === "chunk") {
				seq = p.seq;
				return;
			}
			if (!p.indexed || staging.size !== (p.total === -2 ? 20000 : p.total)) return resync(run);
			const index = hierarchy(Array.from(staging.values()));
			if (!validTree(index) || index.roots[0]?.id !== tree?.roots[0]?.id) return resync(run);
			catalog = index;
			staging.clear();
		}
		let dirty = p.reset || p.prune.length > 0;
		if (p.reset) rows = new Map();
		else if (p.prune.length)
			for (const [id, n] of rows) {
				if (p.prune.some((base) => n.path.startsWith(`${base}/`))) rows.delete(id);
			}
		// Polls normally carry only transform details. A script swap can also
		// arrive this way without a structural revision or a new page.
		const detail = main && !fresh.length ? scene?.items[0] : undefined;
		if (detail) {
			const old = rows.get(detail.id);
			if (old && old.path === detail.path && old.script !== detail.script)
				fresh.push({ ...old, script: detail.script });
		}
		let replacements: Map<string, SceneItem> | undefined;
		for (const n of batch ? [] : fresh) {
			if (!n) continue;
			// The sparse cache may have evicted this ID. Compare against the
			// actual index, including rows already sent in an unfinished search.
			if (staging.has(n.id)) staging.set(n.id, n);
			const indexed = catalog?.ids.get(n.id);
			if (indexed && !sameRow(indexed, n)) {
				replacements ??= new Map();
				replacements.set(n.id, n);
			}
			const old = rows.get(n.id);
			if (old) {
				rows.delete(n.id);
				rows.set(n.id, old);
			}
			if (old && sameRow(old, n)) continue;
			rows.set(n.id, n);
			dirty = true;
		}
		if (catalog && replacements) {
			const next = hierarchy(Array.from(catalog.ids.values(), (n) => replacements.get(n.id) ?? n));
			if (!validTree(next)) return resync(run);
			catalog = next;
		}
		// Evict cold slots only, never selected context or ancestors of hot rows.
		if (rows.size > 1536) {
			const recent = Array.from(rows.values());
			const keep = new Set(recent.slice(-960).map((n) => n.path));
			const selected = (scene ?? state)?.items[0]?.path;
			if (selected) keep.add(selected);
			for (const path of keep) {
				const up = path.slice(0, path.lastIndexOf("/"));
				if (up !== "/root" && up) keep.add(up);
			}
			for (const n of recent) if (!keep.has(n.path)) rows.delete(n.id);
			dirty = true;
		}
		if (!tree || dirty) {
			const next = hierarchy(Array.from(rows.values()));
			if (!validTree(next)) return p.reset ? { error: "Godot sahne ağacı doğrulanamadı." } : resync(run);
			tree = next;
		}
		if (main && scene) {
			if (state && state.run !== run) retired.add(state.run);
			state = scene;
		}
		if (
			!state ||
			state.run !== run ||
			(state.selected && tree.ids.get(state.selected)?.path !== state.items[0]?.path)
		)
			return resync(run);
		waiting = false;
		seq = p.seq;
		rev = p.rev;
		return { state, view: { tree, catalog, rev, total: p.total, indexed: p.indexed } };
	}
	return ingest;
}
