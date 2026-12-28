export const sceneGuide: string = String.raw`Plain Godot 4 .tscn: steps is an ordered array of 1–100 operations. Example:
[{"op":"add","name":"World","type":"Node2D"},
 {"op":"add","parent":".","name":"Title","type":"Label","props":{"text":"\"Hi\""}},
 {"op":"instance","parent":".","name":"Hero","scene":"actors/hero.tscn"},
 {"op":"set","path":"Hero","props":{"position":"Vector2(10, 4)"}},
 {"op":"attach","path":".","script":"world.gd"}]
Only a new scene starts with add without parent. Node paths: . for root, otherwise e.g. HUD/Title. File keys: no res:// prefix. add accepts optional script; add and instance accept optional props. Values are single-line literal strings (number, true/false, null, double-quoted text, Vector2/3, Color RGBA, numeric packed arrays, existing SubResource). Edit instance internals in their source scene. Use full file edits for complex scenes, new subresources or connections.`;

class SceneError extends Error {}
function check(ok: unknown, message: string): asserts ok {
	if (!ok) throw new SceneError(message);
}

function object(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === "object" && [null, Object.prototype].includes(Object.getPrototypeOf(value));
}

const identifier = /^[A-Za-z_][A-Za-z0-9_]*$/;
const property = /^[A-Za-z_]\w*(?:\/\w+)*$/;
const structural = new Set(["name", "owner", "parent", "scene_file_path"]);
const namePart = (s: string) => /^[\p{L}\p{M}\p{N}_ -]+$/u.test(s) && s === s.trim();
const invalidPath = "Use . for the root or a relative node path such as HUD/Title.";
const unsupported = "Use a plain format=3 scene with one section header or property per line, or edit the full file.";

function fileKey(path: unknown, suffix = ""): asserts path is string {
	const reserved = /^[. ]|[. ]$|^__studio$|^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i;
	check(
		typeof path === "string" &&
			path.endsWith(suffix) &&
			path.length <= 230 &&
			path
				.split("/")
				.every((part) => part.length <= 180 && /^[\p{L}\p{M}\p{N}_. -]+$/u.test(part) && !reserved.test(part)),
		suffix ? `Use a project-relative ${suffix} file key without res://, hidden folders or traversal.` : unsupported,
	);
}

// Positive: exact argument count. Negative: packed array element width.
const sizes = new Map<string, number>([
	["Vector2", 2],
	["Vector2i", 2],
	["Vector3", 3],
	["Vector3i", 3],
	["Vector4", 4],
	["Vector4i", 4],
	["Rect2", 4],
	["Rect2i", 4],
	["Quaternion", 4],
	["Plane", 4],
	["Color", 4],
	["AABB", 6],
	["Transform2D", 6],
	["Basis", 9],
	["Transform3D", 12],
	["Projection", 16],
	["PackedVector2Array", -2],
	["PackedVector3Array", -3],
	["PackedVector4Array", -4],
	["PackedColorArray", -4],
	["PackedInt32Array", -1],
	["PackedInt64Array", -1],
	["PackedFloat32Array", -1],
	["PackedFloat64Array", -1],
]);
const number = (s: string) => /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(s) && Number.isFinite(Number(s));
const quoted = (s: string) => /^"(?:[^"\\]|\\["\\nrt])*"$/.test(s);
const external = /^ExtResource\("([\w-]+)"\)$/;

// Parse only complete literals. In particular, balanced parentheses alone do not
// make arbitrary Variant constructors, resource loads or extra assignments safe.
function literal(value: unknown, ext: Map<string, string>, sub: Set<string>): value is string {
	if (typeof value !== "string" || /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u.test(value)) return false;
	if (/^(?:true|false|null)$/.test(value) || number(value) || quoted(value)) return true;
	if (value.startsWith("&")) return quoted(value.slice(1));
	const call = /^(\w+)\((.*)\)$/.exec(value);
	if (!call) return false;
	const [, type, args] = call;
	if (type === "NodePath") return quoted(args);
	if (type === "ExtResource" || type === "SubResource") {
		return quoted(args) && (type === "ExtResource" ? ext : sub).has(args.slice(1, -1));
	}
	const size = sizes.get(type);
	if (!size || /[^\d.,eE+ -]/.test(args)) return false;
	const parts = args ? args.split(",").map((x) => x.trim()) : [];
	return (size > 0 ? parts.length === size : parts.length % size === 0) && parts.every(number);
}

// Keep source rows intact, including comments, rather than reserializing
// unrelated sections. Only semicolons outside a string introduce comments.
function code(line: string) {
	let inside = false;
	for (let i = 0; i < line.length; i++) {
		if (inside && line[i] === "\\") i++;
		else if (line[i] === '"') inside = !inside;
		else if (!inside && line[i] === ";") return line.slice(0, i).trimEnd();
	}
	return line.trimEnd();
}

const kinds = new Map([
	["gd_scene", "format uid load_steps"],
	["ext_resource", "type uid path id"],
	["sub_resource", "type id"],
	["node", "name type parent instance unique_id groups index node_paths"],
	["connection", "signal from to method flags unbinds"],
]);
const order = [...kinds.keys()];
function header(line: string) {
	const start = /^\[(\w+)/.exec(line);
	check(start && line.endsWith("]"), unsupported);
	const kind = start[1],
		allowed = kinds.get(kind)?.split(" ");
	check(allowed, unsupported);
	const attrs = new Map<string, string>();
	const token = /[ \t]+(\w+)[ \t]*=[ \t]*("[^"\\]*"|\d+|ExtResource\("[\w-]+"\)|\[(?:"[^"\\]*"(?:, *"[^"\\]*")*)?\])/y;
	let at = start[0].length;
	while (at < line.length - 1) {
		token.lastIndex = at;
		const match = token.exec(line);
		check(match && allowed.includes(match[1]) && !attrs.has(match[1]), unsupported);
		const [, key, raw] = match;
		if (key === "uid") check(/^"uid:\/\/\w+"$/.test(raw), unsupported);
		else if (key === "instance") check(external.test(raw), unsupported);
		else if (key === "groups" || key === "node_paths") check(raw.startsWith("["), unsupported);
		else if (["format", "load_steps", "unique_id", "flags", "unbinds"].includes(key))
			check(/^\d+$/.test(raw), unsupported);
		else check(raw.startsWith('"'), unsupported);
		attrs.set(key, raw.startsWith('"') ? raw.slice(1, -1) : raw);
		at = token.lastIndex;
	}
	check(at === line.length - 1, unsupported);
	return { kind, attrs };
}

type Row = { line: string };
type Block = { kind: string; head: string; rows: Row[]; props: Map<string, Row>; instance: boolean };
function block(kind: string, head: string): Block {
	return { kind, head, rows: [], props: new Map(), instance: false };
}

// Godot runs property setters in file order. Each group writes a common part
// of the local transform; e.g. position and rotation alone are independent.
const transformWrites = [
	["transform", "position"],
	["transform", "basis", "rotation", "rotation_degrees", "quaternion"],
	["transform", "basis", "scale"],
	["transform", "skew"],
];
function orderTransformEdits(node: Block) {
	// Resolve once in final write order, so replaying a batch doesn't shuffle independent rows.
	const previous = new Map<string[], Row>();
	for (const [key, row] of node.props) {
		let after = -1;
		for (const group of transformWrites) {
			if (!group.includes(key)) continue;
			const other = previous.get(group);
			if (other) after = Math.max(after, node.rows.indexOf(other));
			previous.set(group, row);
		}
		if (after < 0) continue;
		const from = node.rows.indexOf(row);
		if (from < after) {
			// Move just this row (including its comment) past the last overlapping write.
			node.rows.splice(from, 1);
			node.rows.splice(after, 0, row);
		}
	}
}

function assign(node: Block, key: string, value: string) {
	const old = node.props.get(key);
	if (old) {
		const prefix = /^[^=]+=[ \t]*/.exec(old.line)![0];
		old.line = `${prefix}${value}${old.line.slice(code(old.line).length)}`;
		// Keep props in last-write order without disturbing the original source rows.
		node.props.delete(key);
		node.props.set(key, old);
		return;
	}
	const row = { line: `${key} = ${value}` };
	// An attached script must load before its exported properties.
	let at = key === "script" ? 0 : node.rows.length;
	while (at > 0 && !code(node.rows[at - 1].line).trim()) at--;
	node.rows.splice(at, 0, row);
	node.props.set(key, row);
}

function readScene(current: string | null) {
	const source = current ?? "[gd_scene format=3]\n";
	const bom = source.startsWith("\ufeff") ? "\ufeff" : "";
	const eol = source.includes("\r\n") ? "\r\n" : "\n";
	const lines = source.slice(bom.length).split(eol);
	const finalNewline = source.endsWith(eol);
	if (finalNewline) lines.pop();
	const leading: string[] = [];
	const blocks: Block[] = [];
	const nodes = new Map<string, Block>();
	const ext = new Map<string, string>(),
		paths = new Map<string, string>(),
		sub = new Set<string>();
	function target(path: unknown) {
		check(typeof path === "string" && (path === "." || path.split("/").every(namePart)), invalidPath);
		const node = nodes.get(path);
		check(node, "Node not found. Check the root-relative path or add its parent first.");
		return node;
	}
	function register(node: Block, name: unknown, parent: unknown) {
		check(typeof name === "string" && namePart(name), "Use a node name with letters, numbers, spaces, _ or -.");
		let path = ".";
		if (nodes.size) {
			check(typeof parent === "string", "Specify a parent for each non-root node.");
			check(!target(parent).instance, "Add children to the instance's source scene instead.");
			path = parent === "." ? name : `${parent}/${name}`;
		} else check(parent === undefined && !node.instance, "Start with one typed root without a parent.");
		check(!nodes.has(path), "Duplicate node path. Use unique sibling names.");
		nodes.set(path, node);
	}
	let active: Block | undefined;
	for (const line of lines) {
		check(!/[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u.test(line.replaceAll("\t", "")), unsupported);
		const text = code(line).trimStart();
		if (!active && !text) {
			leading.push(line);
			continue;
		}
		if (text.startsWith("[")) {
			const { kind, attrs: a } = header(text);
			check(
				active ? kind !== "gd_scene" && order.indexOf(kind) >= order.indexOf(active.kind) : kind === "gd_scene",
				unsupported,
			);
			active = block(kind, line);
			blocks.push(active);
			const type = a.get("type") ?? "",
				id = a.get("id") ?? "";
			if (kind === "gd_scene") check(a.get("format") === "3", unsupported);
			if (kind === "ext_resource" || kind === "sub_resource") {
				check(identifier.test(type) && /^[\w-]+$/.test(id), unsupported);
				if (kind === "ext_resource") {
					const path = a.get("path") ?? "";
					check(path.startsWith("res://"), unsupported);
					fileKey(path.slice(6));
					check(!ext.has(id) && !paths.has(path), "Use unique external resource IDs and paths.");
					ext.set(id, type);
					paths.set(path, id);
				} else {
					check(!sub.has(id), "Use unique subresource IDs.");
					sub.add(id);
				}
			}
			if (kind === "node") {
				const instance = a.get("instance");
				active.instance = !!instance;
				check(
					instance
						? !a.has("type") && ext.get(external.exec(instance)![1]) === "PackedScene"
						: identifier.test(type),
					unsupported,
				);
				register(active, a.get("name"), a.get("parent"));
			}
			if (kind === "connection")
				check(
					["from", "to", "signal", "method"].every((key) => a.get(key)),
					unsupported,
				);
		} else {
			check(active, unsupported);
			const row = { line };
			active.rows.push(row);
			if (!text) continue;
			const pair = /^([\w/]+)[ \t]*=[ \t]*(.+)$/.exec(text);
			check(
				(active.kind === "node" || active.kind === "sub_resource") &&
					pair &&
					property.test(pair[1]) &&
					literal(pair[2], ext, sub),
				unsupported,
			);
			if (active.kind === "node") {
				check(!structural.has(pair[1]), unsupported);
				if (pair[1] === "script")
					check(pair[2] === "null" || ext.get(external.exec(pair[2])?.[1] ?? "") === "Script", unsupported);
			}
			check(!active.props.has(pair[1]), "Duplicate property. Keep one assignment per property.");
			active.props.set(pair[1], row);
		}
	}
	check(current === null || nodes.size, "Use a scene with one explicit root node.");

	const existingResources = ext.size;
	function render() {
		if (existingResources !== ext.size) {
			const count = `load_steps=${1 + ext.size + sub.size}`;
			const scene = blocks[0];
			const field = /\bload_steps\s*=\s*\d+/;
			scene.head = field.test(code(scene.head))
				? scene.head.replace(field, count)
				: scene.head.replace("[gd_scene", `[gd_scene ${count}`);
		}
		for (const node of nodes.values()) orderTransformEdits(node);
		const body = blocks.flatMap((b) => [b.head, ...b.rows.map((row) => row.line)]);
		return bom + leading.concat(body).join(eol) + (finalNewline ? eol : "");
	}
	return { blocks, ext, paths, sub, target, register, render };
}

export function buildScene(current: string | null, steps: unknown): string {
	check(Array.isArray(steps) && steps.length >= 1 && steps.length <= 100, "Provide 1–100 scene steps.");
	const { blocks, ext, paths, sub, target, register, render } = readScene(current);
	function insert(kind: string, head: string) {
		const next = block(kind, head);
		const before = blocks.findIndex((b) => order.indexOf(b.kind) > order.indexOf(kind));
		const index = before < 0 ? blocks.length : before;
		const prior = blocks[index - 1];
		if (prior.rows.at(-1)?.line.trim() !== "") prior.rows.push({ line: "" });
		if (before >= 0) next.rows.push({ line: "" });
		blocks.splice(index, 0, next);
		return next;
	}
	let serial = 1;
	function resource(file: unknown, type: "Script" | "PackedScene") {
		fileKey(file, type === "Script" ? ".gd" : ".tscn");
		const path = `res://${file}`;
		let id = paths.get(path);
		if (!id) {
			while (ext.has(String(serial)) || sub.has(String(serial))) serial++;
			id = String(serial++);
			insert("ext_resource", `[ext_resource type="${type}" path="${path}" id="${id}"]`);
			ext.set(id, type);
			paths.set(path, id);
		} else check(ext.get(id) === type, "External resource already exists with a different type.");
		return `ExtResource("${id}")`;
	}

	for (const [i, step] of steps.entries()) {
		try {
			check(object(step), "Provide a scene operation object.");
			const { op, name, parent, type, props, path } = step;
			if (current === null && i === 0)
				check(op === "add" && !("parent" in step), "Start a new scene with add without a parent.");
			check(
				op === "add" || op === "set" || op === "instance" || op === "attach",
				"Use add, instance, set or attach.",
			);
			const fields = {
				add: "name type parent props script",
				instance: "name parent props scene",
				set: "path props",
				attach: "path script",
			}[op].split(" ");
			check(
				Object.keys(step).every((key) => key === "op" || fields.includes(key)),
				"Remove unexpected fields for this operation.",
			);
			let node: Block;
			if (op === "add" || op === "instance") {
				if (op === "add")
					check(typeof type === "string" && identifier.test(type), "Specify a Godot class name as type.");
				const attrs = op === "add" ? ` type="${type}"` : "";
				const scene = op === "instance" ? ` instance=${resource(step.scene, "PackedScene")}` : "";
				node = insert("node", "");
				node.instance = op === "instance";
				register(node, name, parent);
				node.head = `[node name="${name}"${attrs}${parent === undefined ? "" : ` parent="${parent}"`}${scene}]`;
			} else node = target(path);
			if (op === "attach" || "script" in step) assign(node, "script", resource(step.script, "Script"));
			if (op === "set" || "props" in step) {
				check(
					object(props) && (op !== "set" || Object.keys(props).length),
					"Provide props as a property-to-literal object; set needs at least one property.",
				);
				for (const [key, value] of Object.entries(props)) {
					check(
						property.test(key) && key !== "script" && !structural.has(key),
						"Use simple property names, not structural fields; attach scripts separately.",
					);
					check(literal(value, ext, sub), "Use one safe Godot literal per value, encoded as a string.");
					assign(node, key, value);
				}
			}
		} catch (error) {
			throw Error(`Step ${i + 1}: ${error instanceof SceneError ? error.message : "Use plain JSON objects."}`);
		}
	}
	return render();
}
