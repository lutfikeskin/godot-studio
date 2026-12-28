type Vec3 = [number, number, number];

export type ObjInfo = { vertices: number; triangles: number; size: Vec3 };
export type ObjModel = { info: ObjInfo; min: Vec3; positions: Float32Array; normals: Float32Array };

function check(ok: boolean): asserts ok {
	if (!ok) throw Error("Invalid or unsupported OBJ.");
}

function scalar(word: string) {
	// Godot's decimal parser keeps only the first 18 digits, including leading zeros.
	const match = /^[+-]?(\d+(?:\.\d*)?|\.\d+)(?:[eE]([+-]?\d{1,2}))?$/.exec(word);
	check(match !== null && match[1].replace(".", "").length <= 18 && Math.abs(Number(match[2] ?? 0)) <= 38);
	const value = Number(word);
	check(Number.isFinite(value) && Math.abs(value) <= 100_000 && (value === 0 || Math.abs(value) >= 1e-18));
	// Godot and JS can differ by a few double-precision rounding steps when
	// parsing decimals. Reject values where that could change the float32 result.
	const margin = Math.abs(value) * 16 * Number.EPSILON;
	const rounded = Math.fround(value);
	check(Math.fround(value - margin) === rounded && Math.fround(value + margin) === rounded);
	return rounded || 0;
}

function unit([x, y, z]: Vec3, minimum: number): Vec3 {
	const length = Math.hypot(x, y, z);
	check(length >= minimum);
	return [x / length || 0, y / length || 0, z / length || 0];
}

function faceNormal(a: Vec3, b: Vec3, c: Vec3) {
	const x = b[0] - a[0];
	const y = b[1] - a[1];
	const z = b[2] - a[2];
	const u = c[0] - a[0];
	const v = c[1] - a[1];
	const w = c[2] - a[2];
	// Check even explicitly shaded faces, on the actual float32 positions. Use
	// the longest edge so the precision guard doesn't depend on the first corner.
	const edge = Math.max(Math.hypot(x, y, z), Math.hypot(u, v, w), Math.hypot(u - x, v - y, w - z));
	return unit([y * w - z * v, z * u - x * w, x * v - y * u], Math.max(1e-12, edge * edge * 2 ** -22));
}

function indexed(values: Vec3[], word: string) {
	check(/^[1-9]\d{0,3}$/.test(word));
	const index = Number(word) - 1;
	check(index < values.length);
	return values[index];
}

/** Parse a single, untextured triangle mesh. Never carry names, comments or source into the model. */
export function validateObj(bytes: Uint8Array): ObjModel {
	check(bytes instanceof Uint8Array && bytes.length > 0 && bytes.length <= 131_072);
	// Preserve a BOM for rejection. Only printable ASCII, LF and CRLF; Godot
	// doesn't reliably recognize tab-separated commands or inline comments.
	const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
	const vertices: Vec3[] = [];
	const vertexNormals: Vec3[] = [];
	const positions: number[] = [];
	const normals: number[] = [];
	const min: Vec3 = [Infinity, Infinity, Infinity];
	const max: Vec3 = [-Infinity, -Infinity, -Infinity];
	let named = false;
	for (const raw of text.split(/\r?\n/)) {
		check(raw.length <= 512 && /^[\x20-\x7e]*$/.test(raw));
		const line = raw.trim();
		check(!line.endsWith("\\"));
		if (!line || line.startsWith("#")) continue;
		const [op, ...args] = line.split(/ +/);
		if (op === "o") {
			check(!named && !vertices.length && !vertexNormals.length);
			check(args.length === 1 && /^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$/.test(args[0]));
			named = true;
		} else if (op === "s") {
			check(args.length === 1 && (args[0] === "off" || args[0] === "0"));
		} else if (op === "v" || op === "vn") {
			const list = op === "v" ? vertices : vertexNormals;
			check(args.length === 3 && list.length < 4096);
			const vector: Vec3 = [scalar(args[0]), scalar(args[1]), scalar(args[2])];
			// Native import suppresses normal generation if any vn exists. Never
			// allow a file to switch from flat faces to explicit normals.
			if (op === "vn") check(!positions.length || vertexNormals.length > 0);
			list.push(op === "v" ? vector : unit(vector, 1e-6));
		} else {
			check(op === "f" && args.length === 3 && positions.length < 2048 * 9);
			const [a, b, c] = args.map((word) => {
				const parts = word.split("//");
				check(parts.length === (vertexNormals.length ? 2 : 1));
				const point = indexed(vertices, parts[0]);
				const normal = vertexNormals.length ? indexed(vertexNormals, parts[1]) : undefined;
				return { point, normal };
			});
			// Compute flat normals in OBJ winding, then reverse winding for Godot.
			const flat = faceNormal(a.point, b.point, c.point);
			for (const { point, normal } of [b, a, c]) {
				positions.push(...point);
				normals.push(...(normal ?? flat));
				for (let i = 0; i < 3; i++) {
					min[i] = Math.min(min[i], point[i]);
					max[i] = Math.max(max[i], point[i]);
				}
			}
		}
	}
	check(positions.length > 0);
	const size: Vec3 = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
	return {
		info: { vertices: vertices.length, triangles: positions.length / 9, size },
		min,
		positions: new Float32Array(positions),
		normals: new Float32Array(normals),
	};
}
