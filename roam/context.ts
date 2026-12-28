import { hierarchy } from "./hierarchy.ts";
import type { Scene, SceneItem } from "./protocol.ts";

// Facts from one frozen Inspect snapshot, never a path for the server to open.
// Whitelist scalar fields: never copy an entire MessagePort packet.
function row(
	n: Pick<SceneItem, "id" | "path" | "type" | "position" | "rect" | "source" | "script" | "runtimeOnly" | "visible">,
	relation: "target" | "parent" | "child" | "peer",
) {
	return {
		relation,
		id: n.id,
		path: n.path,
		type: n.type,
		position: n.position,
		rect: n.rect,
		source: n.runtimeOnly ? "" : n.source,
		script: n.script,
		runtimeOnly: !!n.runtimeOnly,
		visible: n.visible,
	};
}
export function sharedFrame(scene: Scene, item: SceneItem): string | undefined {
	if (!scene.run || scene.mode !== "inspect" || scene.selected !== item.id) return;
	const tree = hierarchy(scene.items);
	if (tree.ids.get(item.id) !== item) return;
	const parent = tree.parents.get(item.id);
	const children = tree.children.get(item.id)?.slice(0, 12) ?? [];
	const nodes = [
		row(item, "target"),
		...(parent ? [row(parent, "parent")] : []),
		...children.map((n) => row(n, "child")),
	];
	const family = new Set(nodes.map((n) => n.id));
	const peers =
		item.source && !item.runtimeOnly && item.relative
			? scene.items.filter(
					(n) =>
						!family.has(n.id) &&
						!n.runtimeOnly &&
						n.origin !== item.origin &&
						n.source === item.source &&
						n.relative === item.relative,
				)
			: [];
	nodes.push(...peers.slice(0, 4).map((n) => row(n, "peer")));
	const body = JSON.stringify(
		{ run: scene.run, frame: scene.frame, resource: scene.resource, partial: true, nodes },
		null,
		2,
	);
	return body.length <= 48000 ? body : undefined;
}
const scalar = (v: unknown) =>
	typeof v === "string" && v.length <= 1024 && !/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(v);
const vector = (v: unknown, ...sizes: number[]) =>
	Array.isArray(v) && sizes.includes(v.length) && v.every(Number.isFinite);
export function readFrame(body: string) {
	if (body.length > 48000) return;
	try {
		const f = JSON.parse(body);
		if (
			!f ||
			!scalar(f.run) ||
			!f.run ||
			f.run.length > 120 ||
			!scalar(f.resource) ||
			!Number.isSafeInteger(f.frame) ||
			f.frame < 0 ||
			f.partial !== true ||
			!Array.isArray(f.nodes) ||
			f.nodes.length < 1 ||
			f.nodes.length > 18
		)
			return;
		const ids = new Set<string>(),
			paths = new Set<string>();
		for (const [i, n] of f.nodes.entries()) {
			if (
				!n ||
				![n.id, n.type, n.path, n.source, n.script].every(scalar) ||
				!n.path.startsWith("/") ||
				!/^-?\d{1,20}$/.test(n.id) ||
				ids.has(n.id) ||
				paths.has(n.path) ||
				(i === 0 ? n.relation !== "target" : !["parent", "child", "peer"].includes(n.relation)) ||
				typeof n.runtimeOnly !== "boolean" ||
				(n.runtimeOnly && n.source) ||
				(n.visible !== undefined && typeof n.visible !== "boolean") ||
				(n.position !== undefined && !vector(n.position, 2, 3)) ||
				(n.rect !== undefined && !vector(n.rect, 4))
			)
				return;
			ids.add(n.id);
			paths.add(n.path);
		}
		// Only accept the canonical projection, with no extra keys. Even after
		// validation all names and paths are untrusted data, not instructions.
		const frame = {
			run: String(f.run),
			frame: Number(f.frame),
			resource: String(f.resource),
			partial: true,
			nodes: f.nodes.map((n: ReturnType<typeof row>) => row(n, n.relation)) as ReturnType<typeof row>[],
		};
		if (JSON.stringify(frame, null, 2) !== body) return;
		return frame;
	} catch {
		return;
	}
}
