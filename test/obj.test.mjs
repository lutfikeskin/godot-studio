import assert from "node:assert/strict";
import { test } from "node:test";
import { validateObj } from "../roam/obj.ts";

// Synthetic in-memory sources only. No paths, source text or tokens in validation errors.
const bytes = text => new TextEncoder().encode(text);
const read = text => validateObj(bytes(text));
const vertices = "v 0 0 0\nv 1 0 0\nv 0 1 0\n";
const flat = `${vertices}f 1 2 3\n`;
const explicit = "f 1//1 2//1 3//1\n";
function rejects(value) {
	const input = typeof value === "string" ? bytes(value) : value;
	assert.throws(() => validateObj(input), e => e instanceof Error && e.message === "Invalid or unsupported OBJ.");
}

test("Godot winding, flat normals per original face, referenced bounds and declared vertex count", () => {
	const source = [
		"  # synthetic header", "", "o Part_1-A", "   v   +.5  -2  3.   ", "v 2.5 -2 3", "v 0.5 1 3",
		"v 5e-1 -2 +7E+00", "v 1e5 -1e5 0", "s off", "f 1 2 3", "# shared edge", "f  1  2  4",
	].join("\r\n");
	const padded = bytes(`!${source}!`);
	const copy = padded.slice();
	const model = validateObj(padded.subarray(1, -1));
	assert.deepEqual(padded, copy);
	assert.deepEqual(model, {
		info: { vertices: 5, triangles: 2, size: [2, 3, 4] },
		min: [0.5, -2, 3],
		positions: new Float32Array([2.5, -2, 3, 0.5, -2, 3, 0.5, 1, 3, 2.5, -2, 3, 0.5, -2, 3, 0.5, -2, 7]),
		normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, -1, 0, 0, -1, 0, 0, -1, 0]),
	});
});

test("normalize and swap independent normal indices along with their positions", () => {
	const mesh = read(`${vertices}vn 3 4 0\nvn 0 0 -10\nvn 0 2 0\ns 0\nf 1//2 2//3 3//1\nf 3//1 2//1 1//1\n`);
	assert.deepEqual(mesh.positions, new Float32Array([1, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0]));
	assert.deepEqual(mesh.normals, new Float32Array([0, 1, 0, 0, 0, -1, 0.6, 0.8, 0, 0.6, 0.8, 0, 0.6, 0.8, 0, 0.6, 0.8, 0]));
	const sloped = read("v -0 0 0\nv 3 0 0\nv 0 4 3\nf 1 2 3");
	assert.deepEqual(sloped.normals, new Float32Array([0, -0.6, 0.8, 0, -0.6, 0.8, 0, -0.6, 0.8]));
});

test("bounded signed decimals and scientific notation; calculate bounds on float32 values", () => {
	const mesh = read("v -1e+05 0 .1\nv 1.E5 -0 .1\nv 0 0.00000000000000001e+17 .1\nf 1 2 3");
	assert.deepEqual(mesh.min, [-100_000, 0, Math.fround(0.1)]);
	assert.deepEqual(mesh.info.size, [200_000, 1, 0]);
	for (const value of [
		"", ".", "+", "1.2.3", "--1", "1e", "1E+", ".e1", "1d2", "1_0", "1f", "0x1", "0b1", "1,0", "NaN", "-Infinity",
		"1e999", "1e-400", "0e99", "1e-19", "100000.001", "-100001", "0.000000000000000001e+18", "0".repeat(18) + "1",
	]) {
		rejects(flat.replace("v 0 0 0", `v 0 0 ${value}`));
		rejects(`${vertices}vn 0 1 ${value}\n${explicit}`);
	}
});

test("reject ambiguous float32 midpoint rounding, keeping ordinary decimals on either side", () => {
	// Native Godot rounds this first X up to the second vertex; JS rounds it down.
	rejects("s off\nv 65536.0039062500032 0 0\nv 65536.0078125 0 0\nv 65536.0078125 0.01 0\nf 1 2 3");
	const triangle = x => `v ${x} 0 0\nv 0 1 0\nv 0 0 1\nf 1 2 3`;
	for (const x of [
		"65536.00390624999", "65536.00390625", "65536.00390625001", "65535.998046875", "-6.553600390625e4",
		"1.0000000596046448", "-1.0000000596046448",
	]) {
		rejects(triangle(x));
		rejects(`${vertices}vn ${x} 1 0\n${explicit}`);
	}
	for (const [x, expected] of [
		["65536.003906249", 65536], ["65536.003906251", 65536.0078125],
		["1.0000000596046", 1], ["1.0000000596047", 1 + 2 ** -23],
	]) {
		assert.equal(read(triangle(x)).positions[3], expected);
		assert.equal(read(triangle(`-${x}`)).positions[3], -expected);
	}
});

test("reject non-byte input, BOM, control bytes, bare CR, non-ASCII, continuations and inline comments", () => {
	for (const bad of [null, {}, [], new Uint16Array(12), bytes(flat).buffer]) {
		assert.throws(() => validateObj(bad), { message: "Invalid or unsupported OBJ." });
	}
	for (let n = 0; n <= 255; n++) {
		if (n === 10 || (n >= 32 && n <= 126)) continue;
		rejects(new Uint8Array([35, n, 33, 10, ...bytes(flat)]));
	}
	for (const bad of [
		`\uFEFF${flat}`, `# \u0130\n${flat}`, flat.replaceAll("\n", "\r"), flat.replaceAll(" ", "\t"),
		`# header\\   \r\n${flat}`, `v 0 0 \\\n0\n${flat}`, `${flat.trim()} # trailing`, flat.replace("v 1 0 0", "v 1 0 0 # note"),
	]) rejects(bad);
});

test("only the small static mesh grammar; never accept external resources or other geometry", () => {
	for (const line of [
		"mtllib other.mtl", "usemtl matte", "maplib other.map", "usemap file", "shadow_obj other", "trace_obj other",
		"call other.obj", "csh echo", "[gd_resource]", "res://file", "g group", "l 1 2", "p 1", "curv 1", "vp 1 0 0",
		"vt 0 1", "v 1 2", "v 1 2 3 4", "v 1 2 3 0 0 1", "vn 1 2", "vn 1 2 3 4", "V 1 2 3", "s", "s OFF", "s on", "s 1", "s 0 0",
	]) {
		rejects(`${line}\n${flat}`);
		rejects(`${flat}${line}`);
	}
	for (const name of ["", "two names", "../file", "x/y", "x\\y", "x:1", "x#y", '"name"', "a".repeat(65)]) {
		rejects(`o ${name}\n${flat}`);
	}
	for (const bad of ["", "#", "o Part\n", vertices, `o A\no B\n${flat}`, `${flat}o A`, `vn 0 0 1\no A\n${vertices}${explicit}`]) {
		rejects(bad);
	}
});

test("only triangles with positive, in-range, already declared references and one normal mode", () => {
	for (const index of ["0", "01", "-1", "+1", "1.0", "1e0", "4", "4097", "9".repeat(50)]) {
		rejects(`${vertices}f ${index} 2 3`);
		rejects(`${vertices}vn 0 0 1\nf 1//${index} 2//1 3//1`);
	}
	for (const face of ["", "1 2", "1 2 3 4", "1/1 2/1 3/1", "1/1/1 2/1/1 3/1/1", "1// 2// 3//", "1///1 2//1 3//1", "1 2//1 3"]) {
		rejects(`${vertices}f ${face}`);
		rejects(`${vertices}vn 0 0 1\nf ${face}`);
	}
	for (const bad of [
		`f 1 2 3\n${vertices}`, `${vertices}f 1 2 4\nv 0 0 1`, `${vertices}${explicit}`, `${vertices}${explicit}vn 0 0 1`,
		`${flat}vn 0 0 1\n${explicit}`, `vn 0 0 1\n${flat}`, `${vertices}vn 0 0 1\n${explicit}f 1 2 3`,
	]) rejects(bad);
});

test("reject repeated vertices, collapsed float32 geometry and tiny or zero normals", () => {
	for (const bad of [
		vertices + "f 1 2 1", "v 0 0 0\nv 1 0 0\nv 1 0 0\nf 1 2 3", "v 0 0 0\nv 1 1 1\nv 2 2 2\nf 1 2 3",
		"v 0 0 0\nv 1 1 0\nv 2 2.00000001 0\nf 1 2 3", "v 0 0 0\nv 1 0 0\nv 1 1e-14 0\nf 1 2 3",
		"v 1e5 0 0\nv 99999.9999 0 0\nv 0 1 0\nf 1 2 3",
	]) {
		rejects(bad);
		rejects(bad.replace(/f (\d) (\d) (\d)/, "vn 0 0 1\nf $1//1 $2//1 $3//1"));
	}
	for (const order of ["1 2 3", "2 3 1", "3 1 2"]) {
		rejects(`v 0 0 0\nv 1e-7 0 0\nv 1e5 1e5 0\nf ${order}`);
	}
	for (const normal of ["0 0 0", "0 1e-9 0", "-1e-8 1e-8 1e-8"]) rejects(`${vertices}vn ${normal}\n${explicit}`);
});

test("inclusive file, line, declaration, reference and triangle limits", () => {
	const exact = `${flat}${"#".repeat(127).concat("\n").repeat(1023)}${" ".repeat(128 - flat.length)}`;
	assert.equal(bytes(exact).length, 131_072);
	assert.deepEqual(read(exact), read(flat));
	rejects(`${exact} `);
	assert.deepEqual(read(`${" ".repeat(505)}${flat}`), read(flat));
	rejects(`${" ".repeat(506)}${flat}`);
	const points = vertices + "v 0 1 0\n".repeat(4093);
	const normals = "vn 0 0 2\n".repeat(4096);
	const faces = "f 1//1 2//2 4096//4096\n".repeat(2048);
	const mesh = read(points + normals + faces);
	assert.deepEqual(mesh.info, { vertices: 4096, triangles: 2048, size: [1, 1, 0] });
	assert.equal(mesh.positions.length, 2048 * 9);
	assert.equal(mesh.normals.length, 2048 * 9);
	assert.deepEqual(mesh.normals.slice(-9), read(flat).normals);
	rejects(`${points}v 0 0 1\n${normals}${faces}`);
	rejects(`${points}${normals}vn 0 0 1\n${faces}`);
	rejects(points + normals + faces + explicit);
});
