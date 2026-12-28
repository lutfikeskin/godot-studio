import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { pack } from "../roam/archive.ts";
import { validateObj } from "../roam/obj.ts";
import { mountMesh } from "../roam/obj-mesh.ts";

// A different normal at each corner, including the octahedron's south pole.
// A tiny offset exercises scientific notation in Godot's text AABB parser.
function sheetModel(triangles) {
	const source = `# [ext_resource path="res://other.tres"]
o PrivateSheet
v -2 0 1e-7
v -2 3 1e-7
v 1 0 1e-7
vn 0 0 -1
vn 3 0 -4
vn 0 -4 -3
s off
`;
	return validateObj(Buffer.from(source + "f 1//1 2//2 3//3\n".repeat(triangles)));
}
const sheet = sheetModel(1);
const solid = validateObj(Buffer.from(`o PrivateSolid
v 1.25 -1.5 2
v -0.75 -1.5 2
v 1.25 0.5 2
v 1.25 -1.5 0
s 0
f 1 3 2
f 1 2 4
f 1 4 3
f 2 3 4
`));
const wide = validateObj(Buffer.from(`v -100000 0 0
v 0.001 0 0
v 0 1 0
f 1 2 3
`));

function meshPath(key) {
	return `.godot/imported/${createHash("sha256").update(key).digest("hex")}.tres`;
}

test("only the lookup key contains the filename; no source names or directives enter the resource", () => {
	// Deliberately outside the scanner's allowed names, in memory only.
	const key = 'art/[remap] ; ç"\npath="res://other.obj';
	const files = new Map();
	mountMesh(files, key, { ...sheet, name: '"\n[ext_resource path="res://other.tres"]' });
	const path = meshPath(key);
	assert.deepEqual([...files.keys()], [`${key}.import`, path]);
	assert.equal(
		files.get(`${key}.import`).toString(),
		`[remap]\nimporter="wavefront_obj"\ntype="Mesh"\npath="res://${path}"\n`,
	);
	const data = Buffer.alloc(3 * 16 + 4);
	sheet.positions.forEach((value, i) => data.writeFloatLE(value, i * 4));
	const pairs = [65535, Math.floor((11 / 14) * 65535), 65535, 65535, Math.floor((5 / 7) * 65535), 0];
	pairs.forEach((value, i) => data.writeUInt16LE(value, 36 + i * 2));
	assert.equal(
		files.get(path).toString(),
		`[gd_resource type="ArrayMesh" format=4]

[resource]
_surfaces = [{
"aabb": AABB(-2, 0, ${Math.fround(1e-7)}, 3, 3, 0),
"format": 34359738371,
"primitive": 3,
"vertex_count": 3,
"vertex_data": PackedByteArray("${data.toString("base64")}")
}]
`,
	);
});

test("deterministic remaps use the whole key and only the supplied array views", () => {
	const first = new Map();
	mountMesh(first, "a/shape.obj", sheet);
	mountMesh(first, "b/shape.obj", solid);
	assert.equal(first.size, 4);
	assert.ok(!first.has("a/shape.obj") && !first.has("b/shape.obj"));
	const view = (data) => Float32Array.of(-17, ...data, 42).subarray(1, -1);
	const second = new Map();
	mountMesh(second, "a/shape.obj", { ...sheet, positions: view(sheet.positions), normals: view(sheet.normals) });
	mountMesh(second, "b/shape.obj", solid);
	assert.ok(pack(first).equals(pack(second)));
});

test("bounds advance only short axes by one float32 step, even when the span loses the maximum", () => {
	function bounds(model) {
		const files = new Map();
		mountMesh(files, "wide.obj", model);
		const text = files.get(meshPath("wide.obj")).toString();
		return text.match(/"aabb": AABB\(([^)]+)\)/)[1].split(", ").map(Number);
	}
	assert.deepEqual(bounds(wide), [-100000, 0, 0, 100000.0078125, 1, 0]);
	// Even double precision loses the tiny positive Y/Z maxima in max - min.
	// X rounds back to its actual maximum on float32 addition, so leave it alone.
	const tiny = validateObj(Buffer.from(`v -0.001 -100000 -100000
v 100000 0 0
v 0 1e-18 1e-18
f 1 2 3
`));
	assert.deepEqual(bounds(tiny), [Math.fround(-0.001), -100000, -100000, 100000, 100000.0078125, 100000.0078125]);
});

test("invalid bounds and malformed mesh arrays cannot leave a partial remap", () => {
	const files = new Map();
	for (const change of [
		{ min: [NaN, 0, 0] },
		{ min: [0, 0] },
		{ info: { ...sheet.info, size: [1e100, 3, 0] } },
		{ info: { ...sheet.info, size: [3, -1, 0] } },
		{ min: [0, 0, '0)\n"name": "injected"'] },
		{ positions: solid.positions },
		{ positions: sheet.positions.with(0, Infinity) },
		{ normals: new Float32Array(9) },
	]) {
		assert.throws(() => mountMesh(files, "bad.obj", { ...sheet, ...change }), /Invalid mesh/);
		assert.equal(files.size, 0);
	}
});

const project = `config_version=5
[application]
config/name="Mesh Fixture"
run/main_scene="res://test.tscn"
[rendering]
renderer/rendering_method="gl_compatibility"
`;
const scene = `[gd_scene format=3]
[ext_resource type="Script" path="res://test.gd" id="1"]
[ext_resource type="Mesh" path="res://a/shape.obj" id="2"]
[ext_resource type="Mesh" path="res://b/shape.obj" id="3"]
[node name="Root" type="Node3D"]
script = ExtResource("1")
[node name="Sheet" type="MeshInstance3D" parent="."]
position = Vector3(1, 2, 3)
mesh = ExtResource("2")
[node name="Solid" type="MeshInstance3D" parent="."]
mesh = ExtResource("3")
`;

// Inspect Godot's decoded arrays, not just the serialized surface metadata.
const script = `extends Node3D
func verify(mesh: Mesh, bounds: AABB, points: PackedVector3Array, normals: PackedVector3Array) -> bool:
    if not mesh is ArrayMesh or mesh.get_surface_count() != 1 or mesh.get_aabb() != bounds:
        return false
    if mesh.surface_get_primitive_type(0) != Mesh.PRIMITIVE_TRIANGLES or mesh.surface_get_material(0) != null:
        return false
    var arrays := mesh.surface_get_arrays(0)
    # get_faces() snaps tiny coordinates; require exact positions in the surface itself.
    var faces := mesh.get_faces()
    if arrays[Mesh.ARRAY_VERTEX] != points or faces.size() != points.size():
        return false
    for i in faces.size():
        if not faces[i].is_equal_approx(points[i]):
            return false
    if arrays[Mesh.ARRAY_TEX_UV] != null or arrays[Mesh.ARRAY_INDEX] != null:
        return false
    var decoded: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
    if decoded.size() != normals.size():
        return false
    for i in decoded.size():
        if not decoded[i].is_finite() or decoded[i].distance_to(normals[i]) > 0.00015:
            print("Normal at ", i, ": ", decoded[i], " expected ", normals[i])
            return false
    return true

func _ready():
    var sheet := PackedVector3Array([Vector3(-2, 3, 1e-7), Vector3(-2, 0, 1e-7), Vector3(1, 0, 1e-7)])
    var smooth := PackedVector3Array([Vector3(0.6, 0, -0.8), Vector3(0, 0, -1), Vector3(0, -0.8, -0.6)])
    var a := Vector3(1.25, -1.5, 2)
    var b := Vector3(-0.75, -1.5, 2)
    var c := Vector3(1.25, 0.5, 2)
    var d := Vector3(1.25, -1.5, 0)
    var solid := PackedVector3Array([c, a, b, b, a, d, d, a, c, c, b, d])
    var flat := PackedVector3Array()
    for normal in [Vector3.BACK, Vector3.DOWN, Vector3.RIGHT, Vector3(-1, 1, -1).normalized()]:
        for _corner in 3:
            flat.append(normal)
    var repeated := PackedVector3Array()
    var normals := PackedVector3Array()
    for _triangle in 2048:
        repeated.append_array(sheet)
        normals.append_array(smooth)
    var plane := AABB(Vector3(-2, 0, 1e-7), Vector3(3, 3, 0))
    var volume := AABB(Vector3(-0.75, -1.5, 0), Vector3(2, 2, 2))
    var wide: ArrayMesh = load("res://wide.obj")
    if not wide.get_aabb().has_point(Vector3(0.001, 0, 0)):
        push_error("Wide planar bounds exclude the rightmost vertex")
    elif $Sheet.position != Vector3(1, 2, 3) or $Sheet.get_aabb() != plane or $Solid.get_aabb() != volume:
        push_error("Local bounds mismatch")
    elif not verify($Sheet.mesh, plane, sheet, smooth):
        push_error("Planar mesh mismatch")
    elif not verify($Solid.mesh, volume, solid, flat):
        push_error("Solid mesh mismatch")
    elif not verify(load("res://direct.obj"), plane, repeated, normals):
        push_error("Direct load mismatch at the triangle limit")
    else:
        print("Meshes decoded correctly")
    get_tree().quit()
`;

test("Godot --main-pack resolves planar and solid meshes without native caches or raw OBJ files", (t) => {
	const files = new Map([
		["project.godot", Buffer.from(project)],
		["test.tscn", Buffer.from(scene)],
		["test.gd", Buffer.from(script)],
	]);
	mountMesh(files, "a/shape.obj", sheet);
	mountMesh(files, "b/shape.obj", solid);
	// Separate key for an uncached load() with the largest allowed vertex buffer.
	mountMesh(files, "direct.obj", sheetModel(2048));
	mountMesh(files, "wide.obj", wide);
	assert.equal(files.size, 11);

	const godot =
		process.env.GODOT_BIN ??
		(process.platform === "win32" && process.env["ProgramFiles(x86)"]
			? join(process.env["ProgramFiles(x86)"], "Godot", "Godot 4.7.exe")
			: process.platform === "darwin"
				? "/Applications/Godot.app/Contents/MacOS/Godot"
				: "godot");
	mkdirSync(".cache", { recursive: true });
	const cwd = mkdtempSync(resolve(".cache/objmesh-"));
	t.after(() => rmSync(cwd, { recursive: true, force: true, maxRetries: 3 }));
	const env = { ...process.env };
	for (const name of [
		"HOME",
		"USERPROFILE",
		"APPDATA",
		"LOCALAPPDATA",
		"XDG_CONFIG_HOME",
		"XDG_CACHE_HOME",
		"XDG_DATA_HOME",
		"TEMP",
		"TMP",
		"TMPDIR",
	]) {
		env[name] = join(cwd, name);
		mkdirSync(env[name]);
	}
	const zip = join(cwd, "preview.zip");
	writeFileSync(zip, pack(files));
	const result = spawnSync(
		godot,
		[
			"--headless",
			"--audio-driver",
			"Dummy",
			"--main-pack",
			zip,
			"--log-file",
			join(cwd, "runtime.log"),
			"--quit-after",
			"5",
		],
		{ cwd, env, encoding: "utf8", timeout: 15000, windowsHide: true },
	);
	if (result.error) throw result.error;
	const log = result.stdout + result.stderr;
	assert.equal(result.status, 0, log);
	assert.doesNotMatch(log, /ERROR:/);
	assert.match(result.stdout, /^Meshes decoded correctly$/m);
});
