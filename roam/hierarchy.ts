import type { SceneItem } from "./protocol.ts";

// Paths are scoped to the current snapshot. Names, localized labels and owners
// are not unique, and owner isn't necessarily the visible parent.
export function hierarchy(items: readonly SceneItem[]) {
	const paths = new Map(items.map((n) => [n.path, n]));
	const ids = new Map(items.map((n) => [n.id, n]));
	const parents = new Map<string, SceneItem>();
	const children = new Map<string, SceneItem[]>();
	const roots: SceneItem[] = [];
	for (const node of items) {
		const parent = paths.get(node.parent);
		if (!parent || !node.parent || node.path.slice(0, node.path.lastIndexOf("/")) !== parent.path) {
			roots.push(node);
			continue;
		}
		parents.set(node.id, parent);
		const branch = children.get(parent.id) ?? [];
		branch.push(node);
		children.set(parent.id, branch);
	}
	function trail(id: string) {
		const result: SceneItem[] = [];
		for (let n = ids.get(id); n; n = parents.get(n.id)) result.push(n);
		return result.reverse();
	}
	return { roots, parents, children, ids, trail };
}
export type Hierarchy = ReturnType<typeof hierarchy>;
export function initialOpen(tree: Hierarchy) {
	const result = new Set<string>();
	let remaining = 24;
	for (const root of tree.roots) {
		result.add(root.id);
		for (const branch of tree.children.get(root.id) ?? []) {
			const count = branch.count ?? tree.children.get(branch.id)?.length ?? 0;
			if (
				count > 0 &&
				count <= 6 &&
				remaining >= count &&
				(branch.layer !== undefined || branch.type === "CanvasLayer")
			) {
				result.add(branch.id);
				remaining -= count;
			}
		}
	}
	return result;
}
const fold = (value: string) => value.normalize("NFC").toLowerCase().replaceAll("ı", "i").replaceAll("\u0307", "");
export function rowsFor(tree: Hierarchy, open: ReadonlySet<string>, filter: string) {
	const term = fold(filter.trim());
	const matching = new Set<string>();
	const shown = new Set<string>();
	if (term) {
		for (const n of tree.ids.values()) {
			if (
				!fold(
					[n.name, n.path.split("/").at(-1), n.type, n.script, term.includes("/") ? n.path : ""].join(" "),
				).includes(term)
			)
				continue;
			matching.add(n.id);
			for (
				let cursor: SceneItem | undefined = n;
				cursor && !shown.has(cursor.id);
				cursor = tree.parents.get(cursor.id)
			)
				shown.add(cursor.id);
		}
	}
	const stack = tree.roots.map((node) => ({ node, depth: 0 })).reverse();
	const rows = [];
	for (let next = stack.pop(); next; next = stack.pop()) {
		const { node, depth } = next;
		if (term && !shown.has(node.id)) continue;
		const kids = tree.children.get(node.id) ?? [];
		const expanded = term ? kids.some((n) => shown.has(n.id)) : open.has(node.id);
		rows.push({ node, depth, count: node.count ?? kids.length, expanded, context: !!term && !matching.has(node.id) });
		if (expanded) for (let i = kids.length - 1; i >= 0; i--) stack.push({ node: kids[i], depth: depth + 1 });
	}
	return rows;
}

// Empty intervals occupy their real scroll range without materializing a row
// per missing child. Expanded descendants shift later sibling offsets.
type Row = ReturnType<typeof rowsFor>[number];
type Gap = { parent: SceneItem; offset: number; start: number; length: number };
export function planRows(tree: Hierarchy, open: ReadonlySet<string>, filter: string) {
	const known = new Map<number, Row>();
	const positions = new Map<string, number>();
	const holes: Gap[] = [];
	const stack: { node: SceneItem; next: number }[] = [];
	let length = 0;
	function gap(branch: { node: SceneItem; next: number }, end: number) {
		const size = end - branch.next;
		if (size > 0) {
			holes.push({ start: length, length: size, parent: branch.node, offset: branch.next });
			length += size;
		}
	}
	function close(depth: number) {
		while (stack.length > depth) {
			const branch = stack.pop();
			if (branch) gap(branch, branch.node.count ?? 0);
		}
	}
	const sparse = !filter.trim() && tree.roots[0]?.count !== undefined;
	for (const item of rowsFor(tree, open, filter)) {
		if (sparse) {
			close(item.depth);
			const parent = stack.at(-1);
			if (parent) {
				const rank = item.node.slot ?? 0;
				gap(parent, rank);
				parent.next = rank + 1;
			}
			if (item.expanded) stack.push({ node: item.node, next: 0 });
		}
		positions.set(item.node.id, length);
		known.set(length++, item);
	}
	close(0);
	function missing(i: number) {
		const span = holes.find((s) => i >= s.start && i < s.start + s.length);
		if (span) return { parent: span.parent, offset: span.offset + i - span.start };
	}
	return { known, positions, length, missing };
}
