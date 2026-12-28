import { buildScene } from "./scene-build.ts";

type Kind = "Sprite2D" | "Sprite3D";
type Point = { x: number; y: number; z?: number };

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

function inspect(source: string, node?: string) {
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
	let kind: Kind | undefined;
	for (const [index, row] of lines.entries()) {
		const line = row.replace(/^[ \t]+/, "");
		check(!/^\s/.test(line));
		if (!line || line.startsWith(";")) continue;
		if (!line.startsWith("[")) {
			if (kind) lastNodeLine = index;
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
			if (!kind) {
				const type = attrs.get("type");
				check(parent === undefined && (type === "Node2D" || type === "Node3D"));
				kind = type === "Node2D" ? "Sprite2D" : "Sprite3D";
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
	check(scene >= 0 && kind);
	check(!node || !names.has(node), "Choose a PNG name not already used by a node.");
	// Dry-run the sibling insertion against the ORIGINAL. This checks every
	// section, property and reference in the scene builder's literal subset;
	// adding the resource first could silently repair a dangling ExtResource.
	// Keep the original rows, not a reserialization of the author's scene.
	buildScene(source, [{ op: "add", parent: ".", name: node ?? freeId(names), type: kind }]);
	return { kind, lines, eol, scene, hasSteps, lastExternal, lastNodeLine, resources, paths };
}

export function spriteKind(source: string): Kind {
	return inspect(source).kind;
}

function position(kind: Kind, point: Point) {
	const bad = "Use finite local coordinates between -1000000 and 1000000 for each sprite axis.";
	check(point && typeof point === "object" && !Array.isArray(point), bad);
	check(
		Object.hasOwn(point, "x") && Object.hasOwn(point, "y") && (kind === "Sprite2D" || Object.hasOwn(point, "z")),
		bad,
	);
	const { x, y, z } = point;
	const values = kind === "Sprite2D" ? [x, y] : [x, y, z];
	check(kind === "Sprite3D" || z === undefined, bad);
	for (const v of values) {
		check(
			typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1000000 && (v === 0 || Math.fround(v) !== 0),
			bad,
		);
	}
	return `Vector${values.length}(${values.join(", ")})`;
}

export function placePng(source: string, key: string, point: Point): { after: string; node: string; kind: Kind } {
	check(
		typeof key === "string" &&
			/^[A-Za-z_][A-Za-z0-9_]{0,59}\.png$/.test(key) &&
			!/^(?:con|prn|aux|nul|com\d|lpt\d)\./i.test(key),
		"Use a new simple PNG filename at the project root.",
	);
	const node = key.slice(0, -4);
	const { kind, lines, eol, scene, hasSteps, lastExternal, lastNodeLine, resources, paths } = inspect(source, node);
	const path = `res://${key}`;
	check(!paths.has(path.toLowerCase()), "The scene already references this PNG path.");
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
		`position = ${position(kind, point)}`,
		`texture = ExtResource("${id}")`,
	]);
	insert(
		Math.max(scene, lastExternal) + 1,
		[`[ext_resource type="Texture2D" path="${path}" id="${id}"]`],
		lastExternal < 0,
	);
	return { after: lines.join(eol), node, kind };
}
