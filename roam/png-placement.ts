import { buildScene } from "./scene-build.ts";

type Root = "Node2D" | "Node3D";
type Point = { x: number; y: number; z?: number };

const png = {
	label: "PNG",
	subject: "sprite",
	resource: "Texture2D",
	property: "texture",
	Node2D: "Sprite2D",
	Node3D: "Sprite3D",
} as const;
const wav = {
	label: "WAV",
	subject: "player",
	resource: "AudioStream",
	property: "stream",
	Node2D: "AudioStreamPlayer2D",
	Node3D: "AudioStreamPlayer3D",
} as const;
const obj = {
	label: "OBJ",
	subject: "mesh",
	resource: "Mesh",
	property: "mesh",
	Node2D: undefined,
	Node3D: "MeshInstance3D",
} as const;
type Asset = typeof png | typeof wav | typeof obj;

// Use the same folding for a proposed media path during placement, review and commit.
export const mediaName = (name: string) => name.normalize("NFC").toLowerCase().toUpperCase();

const unsupported = "Use a plain format=3 scene with one explicit Node2D or Node3D root.";
function check(ok: unknown, message = unsupported): asserts ok {
	if (!ok) throw Error(message);
}

function reserve(used: Set<string>, value: string) {
	check(value && !used.has(value), "Use unique resource paths, IDs and node identities.");
	used.add(value);
}

function freeId(used: Set<string>) {
	let id = 1;
	while (used.has(String(id))) id++;
	return String(id);
}

// Read attributes only at token boundaries. A quoted group name or a comment
// can itself contain a closing bracket, semicolon or apparent attribute.
function header(line: string) {
	const start = /^\[(\w+)/.exec(line);
	check(start);
	const attrs = new Map<string, string>();
	const token = /[ \t]+(\w+)[ \t]*=[ \t]*("[^"\\]*"|\d+|\[(?:"[^"\\]*"(?:, *"[^"\\]*")*)?\])/y;
	let at = start[0].length;
	while (line[at] !== "]") {
		token.lastIndex = at;
		const match = token.exec(line);
		check(match && !attrs.has(match[1]));
		const [, key, value] = match;
		attrs.set(key, value.startsWith('"') ? value.slice(1, -1) : value);
		at = token.lastIndex;
	}
	check(/^\][ \t]*(?:;.*)?$/.test(line.slice(at)));
	return { section: start[1], attrs };
}

function inspect<A extends Asset>(source: string, asset: A, node?: string) {
	// Godot 4.7.2's editor import scan rejects a BOM even if load() works.
	check(typeof source === "string" && !source.startsWith("\uFEFF"), "Use UTF-8 without a BOM.");
	const eol = source.includes("\r\n") ? "\r\n" : "\n";
	const lines = source.split(eol);
	const resources = new Set<string>();
	const paths = new Set<string>();
	const uids = new Set<string>();
	const names = new Set<string>();
	const nodeIds = new Set<string>();
	const nodes = new Set<string>();
	let scene = -1,
		hasSteps = false,
		lastExternal = -1,
		lastNodeLine = -1;
	let root: Root | undefined;
	for (const [index, row] of lines.entries()) {
		const line = row.replace(/^[ \t]+/, "");
		check(!/^\s/.test(line));
		if (!line || line.startsWith(";")) continue;
		if (!line.startsWith("[")) {
			if (root) lastNodeLine = index;
			continue;
		}
		const { section, attrs } = header(line);
		const uid = attrs.get("uid");
		if (uid !== undefined) {
			check(/^uid:\/\/[a-z0-9]+$/.test(uid));
			reserve(uids, uid);
		}
		if (section === "gd_scene") {
			scene = index;
			hasSteps = attrs.has("load_steps");
		} else if (section === "ext_resource" || section === "sub_resource") {
			reserve(resources, attrs.get("id") ?? "");
			if (section === "ext_resource") {
				// Authored paths such as Masse.gd and Maße.gd can coexist.
				reserve(paths, (attrs.get("path") ?? "").toLowerCase());
				lastExternal = index;
			}
		} else if (section === "node") {
			check(!attrs.has("instance") && !attrs.has("index"));
			const unique = attrs.get("unique_id");
			if (unique !== undefined) {
				check(Number(unique) > 0 && Number(unique) <= 2147483647);
				reserve(nodeIds, String(Number(unique)));
			}
			const name = attrs.get("name") ?? "";
			const parent = attrs.get("parent");
			if (!root) {
				const type = attrs.get("type");
				check(parent === undefined && (type === "Node2D" || type === "Node3D"));
				root = type;
				nodes.add(".");
			} else {
				check(parent && nodes.has(parent));
				nodes.add(parent === "." ? name : `${parent}/${name}`);
			}
			reserve(names, name);
			lastNodeLine = index;
		} else if (section === "connection") {
			check(nodes.has(attrs.get("from") ?? "") && nodes.has(attrs.get("to") ?? ""));
		} else throw Error(unsupported);
	}
	check(scene >= 0 && root);
	const kind: A["Node2D"] | A["Node3D"] = asset[root];
	check(kind, "Use a scene with one explicit Node3D root for OBJ placement.");
	check(!node || !names.has(node), `Choose a ${asset.label} name not already used by a node.`);
	// Dry-run the sibling insertion against the ORIGINAL. This checks every
	// section, property and reference in the scene builder's literal subset;
	// adding the resource first could silently repair a dangling ExtResource.
	// Keep the original rows, not a reserialization of the author's scene.
	buildScene(source, [{ op: "add", parent: ".", name: node ?? freeId(names), type: kind }]);
	return { root, kind, lines, eol, scene, hasSteps, lastExternal, lastNodeLine, resources, paths };
}

export function spriteKind(source: string) {
	return inspect(source, png).kind;
}

function position(root: Root, point: Point, subject: string) {
	const bad = `Use finite local coordinates between -1000000 and 1000000 for each ${subject} axis.`;
	check(point && typeof point === "object" && !Array.isArray(point), bad);
	check(
		Object.hasOwn(point, "x") && Object.hasOwn(point, "y") && (root === "Node2D" || Object.hasOwn(point, "z")),
		bad,
	);
	const { x, y, z } = point;
	const values = root === "Node2D" ? [x, y] : [x, y, z];
	check(root === "Node3D" || z === undefined, bad);
	for (const v of values) {
		check(
			typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1000000 && (v === 0 || Math.fround(v) !== 0),
			bad,
		);
	}
	return `Vector${values.length}(${values.join(", ")})`;
}

function place<A extends Asset>(source: string, key: string, point: Point, asset: A) {
	const suffix = `.${asset.label.toLowerCase()}`;
	const node = typeof key === "string" && key.endsWith(suffix) ? key.slice(0, -suffix.length) : "";
	check(
		/^[A-Za-z_][A-Za-z0-9_]{0,59}$/.test(node) && !/^(?:con|prn|aux|nul|com\d|lpt\d)$/i.test(node),
		`Use a new simple ${asset.label} filename at the project root.`,
	);
	const { root, kind, lines, eol, scene, hasSteps, lastExternal, lastNodeLine, resources, paths } = inspect(
		source,
		asset,
		node,
	);
	const path = `res://${key}`;
	const folded = mediaName(path);
	for (const existing of paths)
		check(mediaName(existing) !== folded, `The scene already references this ${asset.label} path.`);
	const id = freeId(resources);
	const steps = resources.size + 2;
	lines[scene] = hasSteps
		? lines[scene].replace(/(\bload_steps[ \t]*=[ \t]*)\d+/, (_, prefix) => `${prefix}${steps}`)
		: lines[scene].replace("[gd_scene", `[gd_scene load_steps=${steps}`);

	// Insert from the bottom up; keep trailing comments, connections and the
	// final newline state, and do not manufacture a native import UID.
	function insert(at: number, block: string[], gap = true) {
		if (gap) block.unshift("");
		if (lines[at]?.trim()) block.push("");
		lines.splice(at, 0, ...block);
	}
	insert(lastNodeLine + 1, [
		`[node name="${node}" type="${kind}" parent="."]`,
		`position = ${position(root, point, asset.subject)}`,
		`${asset.property} = ExtResource("${id}")`,
	]);
	insert(
		Math.max(scene, lastExternal) + 1,
		[`[ext_resource type="${asset.resource}" path="${path}" id="${id}"]`],
		lastExternal < 0,
	);
	return { after: lines.join(eol), node, kind };
}

export function placePng(source: string, key: string, point: Point) {
	return place(source, key, point, png);
}

export function placeWav(source: string, key: string, point: Point) {
	return place(source, key, point, wav);
}

export function placeObj(source: string, key: string, point: Point) {
	return place(source, key, point, obj);
}
