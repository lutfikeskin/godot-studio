import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { validateObj } from "../roam/obj.ts";
import { placeObj, placePng, placeWav, spriteKind } from "../roam/png-placement.ts";
import { starter } from "../roam/starters.ts";

const key = "Spire.obj";
const point = { x: 1.5, y: -2.25, z: 3 };
const blank = starter("OBJ fixture", "b3");
const scene = blank["main.tscn"];

test("OBJ adds a path-only Mesh and a direct child without reserializing the scene", () => {
	const lines = [
		'[gd_scene format=3 uid="uid://abc" load_steps = 3] ; load_steps=80',
		'[ext_resource type="Texture2D" path="res://Mark.png" id="2" uid="uid://def"]',
		'[sub_resource type="BoxMesh" id="1"]',
		"size = Vector3(1, 2, 3)",
		'[node name="World" type="Node3D" unique_id=7]',
		"position = Vector3(10, 20, 30)",
		'[node name="Block" type="MeshInstance3D" parent="."]',
		'mesh = SubResource("1")',
		'; [node name="Spire" type="Node2D"]',
		'[connection signal="ready" from="Block" to="." method="show"]',
	];
	const before = lines.join("\r\n");
	lines[0] = lines[0].replace("= 3]", "= 4]");
	lines.splice(
		-2,
		0,
		"",
		'[node name="Spire" type="MeshInstance3D" parent="."]',
		"position = Vector3(1.5, -2.25, 3)",
		'mesh = ExtResource("3")',
		"",
	);
	lines.splice(2, 0, '[ext_resource type="Mesh" path="res://Spire.obj" id="3"]', "");
	assert.deepEqual(placeObj(before, key, point), {
		after: lines.join("\r\n"),
		kind: "MeshInstance3D",
		node: "Spire",
	});
});

test("mixed OBJ, PNG and WAV placements share IDs, path checks and node identities", () => {
	for (const [before, steps] of [
		[scene, 1],
		[starter("Plateau", "3d")["main.tscn"], 7],
	]) {
		const first = placeObj(before, key, point);
		assert.deepEqual(first, placeObj(before, key, point));
		assert.equal(spriteKind(first.after), "Sprite3D");
		const art = placePng(first.after, "Mark.png", point);
		const sound = placeWav(art.after, "Cue.wav", point);
		const { after } = placeObj(sound.after, "Ridge.obj", point);
		assert.equal(art.kind, "Sprite3D");
		assert.equal(sound.kind, "AudioStreamPlayer3D");
		assert.ok(after.startsWith(`[gd_scene load_steps=${steps + 4} format=3]`));
		assert.ok(after.includes('[ext_resource type="Mesh" path="res://Ridge.obj" id="4"]'));
		assert.ok(after.endsWith('mesh = ExtResource("4")\n'));
		assert.doesNotMatch(after, /script =|autoplay|playing =/);
		for (const name of [key, "sPIRE.obj", "Mark.obj", "Cue.obj"])
			assert.throws(() => placeObj(after, name, point), /already/);
		assert.throws(() => placeObj(after.replace("Spire.obj", "\u017fpire.OBJ"), "SPIRE.obj", point), /already/);
		assert.throws(() => placePng(after, "Spire.png", point), /already/);
		assert.throws(() => placeWav(after, "Ridge.wav", point), /already/);
	}
});

test("strong alias checks apply to new media, not between unrelated existing paths", () => {
	const scripts = [
		'[ext_resource type="Script" path="res://Masse.gd" id="1"]',
		'[ext_resource type="Script" path="res://Maße.gd" id="2"]',
	].join("\n");
	const before = scene.replace("[node", `${scripts}\n[node`);
	assert.equal(spriteKind(before), "Sprite3D");
	assert.ok(placeObj(before, key, point).after.includes(scripts));
	assert.throws(() => spriteKind(before.replace("Maße.gd", "MASSE.gd")), /unique resource paths/);
	const existing = before.replace('type="Script" path="res://Maße.gd"', 'type="Mesh" path="res://Maße.obj"');
	assert.throws(() => placeObj(existing, "Masse.obj", point), /already references/);
});

test("OBJ requires an explicit Node3D root and cannot repair dangling mesh references", () => {
	const two = starter("Flat", "b2")["main.tscn"];
	assert.throws(() => placeObj(two, key, { x: 1, y: 2 }), /Node3D/);
	for (const source of [
		two + '[node name="Nested" type="Node3D" parent="."]',
		scene.replace("Node3D", "MeshInstance3D"),
		scene.replace("Node3D", "Control"),
		scene.replace("Node3D", "Node"),
		scene.replace("format=3", "format=2"),
		"\ufeff" + scene,
		scene + '[node name="Other" type="Node3D"]',
		scene + '[node name="Block" type="MeshInstance3D" parent="."]\nmesh = ExtResource("1")',
		'[gd_scene format=3]\n[ext_resource type="PackedScene" path="res://piece.tscn" id="1"]\n' +
			'[node name="Piece" instance=ExtResource("1")]',
	])
		assert.throws(() => placeObj(source, key, point));
});

test("OBJ accepts only a fresh simple root key and three finite in-range local axes", () => {
	for (const name of [
		null,
		[key],
		"Game.obj",
		"1.obj",
		"Spire.OBJ",
		"Spire.png",
		"Spire.wav",
		"Spire.obj.import",
		"Spire.obj.obj",
		"Spire.obj\n",
		"nul.obj",
		"cOm0.obj",
		"Lpt9.obj",
		"x".repeat(61) + ".obj",
		"../Spire.obj",
		"res://Spire.obj",
		"sub/Spire.obj",
		"sub\\Spire.obj",
		'x"]\n[node.obj',
	])
		assert.throws(() => placeObj(scene, name, point));
	for (const bad of [null, [], Object.create(point), { x: 0, y: 0 }, { ...point, x: NaN }, { ...point, y: Infinity }])
		assert.throws(() => placeObj(scene, key, bad));
	for (const z of [undefined, false, "0", null, -Infinity, 1000001, Number.MIN_VALUE])
		assert.throws(() => placeObj(scene, key, { ...point, z }));
	const { after } = placeObj(scene, "_".repeat(60) + ".obj", { x: -1000000, y: 1000000, z: 0 });
	assert.ok(after.includes("position = Vector3(-1000000, 1000000, 0)"));
});

test("native Godot imports original OBJ bytes as triangle meshes with local bounds and placement", (t) => {
	const programs = process.env["ProgramFiles(x86)"];
	const windows = programs && join(programs, "Godot", "Godot 4.7.exe");
	const godot = process.env.GODOT_BIN ?? (windows && existsSync(windows) ? windows : "godot");
	const home = mkdtempSync(join(tmpdir(), "godot-obj-placement-"));
	t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 3 }));
	const dir = join(home, "game");
	mkdirSync(dir);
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
	])
		env[name] = home;
	function run(stage, ...args) {
		const result = spawnSync(
			godot,
			["--headless", "--audio-driver", "Dummy", "--path", dir, "--log-file", join(home, `${stage}.log`), ...args],
			{ cwd: dir, env, encoding: "utf8", windowsHide: true, timeout: 25000 },
		);
		if (result.error?.code === "ENOENT" && !process.env.GODOT_BIN) return;
		if (result.error) throw result.error;
		const log = `${result.stderr}\n${result.stdout}`;
		assert.equal(result.status, 0, log);
		assert.doesNotMatch(log, /SCRIPT ERROR|ERROR:/);
		return result.stdout;
	}
	const ridge = [
		"o Ridge",
		"v -2 -3 -1",
		"v 2 -3 -1",
		"v -2 1 -1",
		"v -2 -3 5",
		"vn 0 0 1",
		"vn 0 1 0",
		"s off",
		"f 1//1 2//1 3//1",
		"f 1//2 4//2 2//2",
		"",
	].join("\r\n");
	const fixtures = [
		[key, Buffer.from("# Triangle\nv 0 0 0\nv 3 0 0\nv 0 4 1\nf 1 2 3\n"), point],
		["Ridge.obj", Buffer.from(ridge), { x: -5, y: 4, z: 0 }],
	];
	const save = (name, data) => writeFileSync(join(dir, name), data);
	const expected = [];
	let placed = scene + "position = Vector3(8, 9, 10)\n";
	for (const [name, bytes, position] of fixtures) {
		const { info, min } = validateObj(bytes);
		expected.push([
			"MeshInstance3D",
			true,
			Object.values(position),
			"ArrayMesh",
			`res://${name}`,
			1,
			true,
			info.triangles * 3,
			min,
			info.size,
		]);
		save(name, bytes);
		placed = placeObj(placed, name, position).after;
	}
	save("project.godot", blank["project.godot"]);
	save("main.tscn", placed);
	save(
		"verify.gd",
		`extends SceneTree
func axes(v):
    return [v.x, v.y, v.z]
func _init():
    var world = load("res://main.tscn").instantiate()
    var result = []
    for label in ["Spire", "Ridge"]:
        var child = world.get_node(label)
        var mesh = child.mesh
        var box = mesh.get_aabb()
        result.append([child.get_class(), child.get_parent() == world, axes(child.position),
            mesh.get_class(), mesh.resource_path, mesh.get_surface_count(),
            mesh.surface_get_primitive_type(0) == Mesh.PRIMITIVE_TRIANGLES,
            mesh.get_faces().size(), axes(box.position), axes(box.size)])
    world.free()
    print("PLACED ", JSON.stringify(result))
    quit()
`,
	);
	if (run("import", "--import") === undefined) return t.skip("Set GODOT_BIN to a Godot 4 executable");
	const output = run("verify", "--script", "res://verify.gd", "--quit-after", "20");
	const actual = JSON.parse(output.match(/^PLACED (.*)$/m)?.[1] ?? "null");
	assert.deepEqual(actual, expected, output);
	for (const [name, bytes] of fixtures) assert.deepEqual(readFileSync(join(dir, name)), bytes);
});
