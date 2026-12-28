import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { buildScene, sceneGuide } from "../roam/scene-build.ts";
import { starter } from "../roam/starters.ts";

const fixture = (name) => readFileSync(`test/scenes/${name}`, "utf8");
const root = { op: "add", name: "World", type: "Node2D" };
const add = (name, type, parent = ".") => ({ op: "add", name, type, parent });
const set = (path, props) => ({ op: "set", path, props });
const attach = (path, script) => ({ op: "attach", path, script });
const instance = (name, parent = ".") => ({ op: "instance", name, parent, scene: "console.tscn" });
const label = 'Hi; "World"\n[node name="Not a node"]';
const example = [
	root,
	set(".", { speed: "123.5" }),
	attach(".", "world.gd"),
	{ ...add("HUD", "CanvasLayer"), props: { layer: "8" } },
	{ ...add("Title", "Label", "HUD"), props: { text: '"old"', visible: "true" } },
	set("HUD/Title", { text: JSON.stringify(label), "theme_override_colors/font_color": "Color(0.1, 0.4, 0.5, 1)" }),
	{ ...add("Player", "Node2D"), script: "world.gd", props: { position: "Vector2(10, -4)" } },
	{ ...add("Ship", "Polygon2D", "Player"), props: { polygon: "PackedVector2Array(-5, 4, 0, -6, 5, 4)" } },
];

test("new scenes: sequential edits, escaped literals, script order and stable output", () => {
	const scene = buildScene(null, example);
	assert.equal(buildScene(null, example), scene);
	assert.match(scene, /^\[gd_scene load_steps=2 format=3\]/);
	assert.equal(scene.match(/^\[ext_resource /gm).length, 1);
	assert.equal(scene.match(/^script = ExtResource\("1"\)/gm).length, 2);
	assert.equal(scene.match(/^\[node /gm).length, 5);
	assert.match(scene, /script = ExtResource\("1"\)\nspeed = 123.5/);
	assert.ok(scene.includes(`text = ${JSON.stringify(label)}`));
	assert.equal(scene.match(/^text = /gm).length, 1);
	assert.equal(buildScene(scene, [attach(".", "world.gd"), set("HUD/Title", { text: JSON.stringify(label) })]), scene);
	const steps = JSON.parse(sceneGuide.slice(sceneGuide.indexOf("[{"), sceneGuide.indexOf("}]\n") + 2));
	assert.match(buildScene(null, steps), /path="res:\/\/actors\/hero.tscn"/);
});

test("the last rotation edit wins without losing script order, comments or formatting", () => {
	const degrees = "  rotation_degrees\t=  30 ; in degrees";
	const before = [
		"\ufeff[gd_scene format=3]",
		'[ext_resource type="Script" path="res://world.gd" id="1"]',
		'[node name="World" type="Node2D"]',
		'script = ExtResource("1")',
		degrees,
		"speed = 20",
		"; trailing note",
		'[node name="Other" type="Node2D" parent="."]',
		"rotation = 1 ; in radians",
	].join("\r\n");
	const changes = [set(".", { rotation: "1" }), set(".", { rotation_degrees: "-45" })];
	const after = buildScene(before, changes);
	const updated = degrees.replace("30", "-45");
	assert.equal(after, before.replace(`${degrees}\r\nspeed = 20`, `speed = 20\r\nrotation = 1\r\n${updated}`));
	assert.equal(buildScene(after, changes), after);
	assert.equal(
		buildScene(after, [set(".", { rotation: "0" })]),
		after.replace(`rotation = 1\r\n${updated}`, `${updated}\r\nrotation = 0`),
	);
});

test("transform and position keep their last write order within props and across scene edits", () => {
	const position = "Vector2(10, 20)";
	const transform = "Transform2D(2, 0, 0, 3, 40, 50)";
	const scene = buildScene(null, [{ ...root, props: { position, transform } }]);
	const moved = buildScene(scene, [set(".", { position })]);
	const first = `position = ${position}\ntransform = ${transform}`;
	const last = `transform = ${transform}\nposition = ${position}`;
	assert.ok(scene.includes(first));
	assert.equal(moved, scene.replace(first, last));
	assert.equal(buildScene(moved, [set(".", { transform })]), scene);
	assert.equal(buildScene(scene, [set(".", { transform, position })]), moved);
	const edits = [set(".", { position, transform })];
	assert.equal(buildScene(moved, edits), scene);
	const scaled = buildScene(moved, [set(".", { scale: "Vector2(4, 5)" })]);
	const changed = buildScene(scaled, edits);
	assert.equal(buildScene(changed, edits), changed);
});

test("3D transform edits move only the updated row past overlapping setters", () => {
	const props = {
		rotation_degrees: "Vector3(0, 45, 0)",
		position: "Vector3(1, 2, 3)",
		scale: "Vector3(2, 2, 2)",
		transform: "Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 4, 5, 6)",
		quaternion: "Quaternion(0, 0, 0, 1)",
		visible: "true",
	};
	const scene = buildScene(null, [{ ...root, type: "Node3D", props }]);
	const { rotation_degrees, position } = props;
	const after = buildScene(scene, [set(".", { rotation_degrees, position })]);
	const order = ["scale", "transform", "position", "quaternion", "rotation_degrees", "visible"];
	assert.deepEqual(
		after.split("\n").filter((line) => line.includes(" = ")),
		order.map((name) => `${name} = ${props[name]}`),
	);
});

test("existing scripts, nested nodes, subresources and shared scenes stay distinct", () => {
	const map = fixture("map.tscn");
	const changes = [set("B/Shape", { shape: 'SubResource("plate")' }), attach("Dock/TideSwitch", "switch.gd")];
	assert.equal(buildScene(map, changes), map.replace(/shape = SubResource\("overlap"\)(\s*)$/, 'shape = SubResource("plate")$1'));
	const changed = buildScene(map, [attach("Dock/TideSwitch", "other.gd"), attach("Dock/TideSwitch", "other.gd")]);
	assert.equal(changed.match(/^script = /gm).length, 1);
	assert.ok(changed.indexOf('path="res://other.gd"') < changed.indexOf("[sub_resource"));
	assert.match(changed, /^script = ExtResource\("2"\)/m);
	const station = buildScene(fixture("station.tscn"), [instance("New", "Deck"), set("Deck/New", { position: "Vector3(1, 2, 3)" })]);
	assert.equal(station.match(/^\[ext_resource /gm).length, 1);
	assert.equal(station.match(/instance=ExtResource\("1"\)/g).length, 3);
	assert.throws(() => buildScene(station, [set("Deck/New/Shell", { visible: "false" })]), /not found/);
	assert.throws(() => buildScene(station, [add("Shell", "Node", "Deck/New")]), /source scene/);
});

test("preserve UID, group attributes, comments, BOM, CRLF, final newline state and trailing connections", () => {
	const before = [
		'\ufeff[gd_scene format=3 load_steps=3 uid="uid://abcd"] ; keep',
		'[ext_resource type="Script" path="res://input.gd" id="1"]',
		'[ext_resource path="res://helper.gd" type="Script" id="2_b7"]',
		'[node name="Menu" type="Button" unique_id=113 groups=["UI", "HUD"]]',
		'; [node name="Fake" type="Area2D" parent="."]',
		'  text = "Hi; there" ; keep this too',
		'[connection signal="pressed" from="." to="." method="go"]',
	].join("\r\n");
	const after = buildScene(before, [instance("Panel"), set(".", { text: '"Go"' }), attach(".", "helper.gd")]);
	assert.ok(after.startsWith(before.split("\r\n")[0].replace("load_steps=3", "load_steps=4")));
	assert.ok(after.includes('script = ExtResource("2_b7")'));
	assert.ok(after.includes('  text = "Go" ; keep this too'));
	assert.ok(after.includes('unique_id=113 groups=["UI", "HUD"]'));
	assert.ok(after.includes('instance=ExtResource("2")'));
	assert.ok(after.endsWith(before.split("\r\n").at(-1)));
	assert.doesNotMatch(after.replaceAll("\r\n", ""), /[\r\n]/);
});

test("only well-shaped operations on explicit targets, with one-based failure location", () => {
	const hundred = [root, ...Array.from({ length: 99 }, (_, i) => add(`N${i}`, "Node"))];
	assert.equal(buildScene(null, hundred).match(/^\[node /gm).length, 100);
	for (const steps of [null, {}, [], [root, ...hundred], [instance("A")], [add("A", "Node")]]) {
		assert.throws(() => buildScene(null, steps), Error);
	}
	for (const step of [
		null, [], root, { ...root, op: "secret" }, { ...add("A", "Node"), secret: true },
		add("A", "Node", "Missing"), add("A", "Node", "World"), set("/root/World", { x: "1" }),
		set(".", []), set(".", {}), set(".", null), set(".", { script: "null" }), set(".", { name: '"x"' }),
		{ op: "attach", path: "." }, { ...instance("A"), script: "secret.gd" },
	]) assert.throws(() => buildScene(null, [root, step]), err => /^Step 2: /.test(err.message) && !err.message.includes("secret"));
	assert.throws(() => buildScene(null, [root, add("A", "Node"), add("A", "Node2D")]), /Step 3: Duplicate/);
});

test("no injected headers, arbitrary expressions or file paths; diagnostics do not echo inputs", () => {
	const bad = [
		...['A" type="Node', "X/Y", "..", "%secret", "secret@", "\n[node]"].map(name => add(name, "Node")),
		add("A", 'Node"]\n[node name="secret'),
		...["res://secret.gd", "../secret.gd", "/secret.gd", "C:/secret.gd", "a//secret.gd", "x\\secret.gd", "secret.tscn", 'bad"secret.gd', "__studio/secret.gd", "NUL.gd", "lpt1/secret.gd"].map(file => attach(".", file)),
		{ ...instance("A"), scene: "../secret.tscn" },
		set(".", { "x = 1\nsecret": "true" }),
		...[1, false, null, {}, "secret", "1e999", '"a" ; secret', '"x"\n[node name="secret"]', '"x\\" script = null', '"x\u2028secret"',
			"Vector2(1)", "Vector3(1, 2, 3) secret", "Color(0,0,1,1);", "PackedVector2Array(1,2,3)",
			'ExtResource("secret")', 'SubResource("secret")', 'Resource("res://secret.gd")', 'Object(Node,"script":null)',
		].map(value => set(".", { text: value })),
	];
	for (const step of bad) assert.throws(() => buildScene(null, [root, step]), error => error instanceof Error && !error.message.includes("secret"), JSON.stringify(step));
});

test("reject ambiguous or unsupported source structure instead of editing a nearby section", () => {
	const head = "[gd_scene format=3]\n", node = '[node name="Root" type="Node"]\n', child = '[node name="Secret" type="Node" parent="."]\n';
	const script = '[ext_resource type="Script" path="res://a.gd" id="1"]\n';
	for (const source of [
		"", head, child, head + child, head + node + node, head + node + child + child,
		head + script + script + node, head + script + script.replace('"1"','"2"') + node,
		head + node + 'text = "foo"\ntext = "bar"', head + node + 'name = "Secret"',
		head + node + 'text = "first\n' + child + 'last"', head + node + '[editable path="Secret"]',
		head + node + child.replace('parent="."', 'parent="Missing"'), head + node + child.replace('name=', 'name="X" name='),
		head + node + '[node name="X" parent="." instance=ExtResource("9")]',
	]) assert.throws(() => buildScene(source, [set(".", { visible: "false" })]), error => !error.message.includes("Secret"));
});

test("Godot headless instantiates new and edited 2D, 3D and composed fixtures", t => {
	const godot = process.env.GODOT_BIN ?? (process.platform === "win32" ? "C:/Program Files (x86)/Godot/Godot 4.7.exe" :
		process.platform === "darwin" ? "/Applications/Godot.app/Contents/MacOS/Godot" : "godot");
	mkdirSync(".cache", { recursive: true });
	const dir = mkdtempSync(resolve(".cache/scene-build-"));
	t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
	const files = starter("Builder Fixture", "2d");
	files["main.tscn"] = buildScene(files["main.tscn"], [set("Pilot", { position: "Vector2(234, 45)" })]);
	files["plateau.tscn"] = buildScene(starter("Test", "3d")["main.tscn"], [set("Camera", { fov: "55.0" })]);
	files["console.tscn"] = buildScene(fixture("console.tscn"), [set("Shell", { visible: "false" })]);
	files["station.tscn"] = buildScene(fixture("station.tscn"), [instance("Extra", "Deck"), set("Deck/Extra", { position: "Vector3(5, 2, 3)" })]);
	files["map.tscn"] = buildScene(fixture("map.tscn"), [attach("Dock/TideSwitch", "switch.gd"), { ...instance("Station"), scene: "station.tscn" }]);
	files["switch.gd"] = fixture("switch.gd");
	files["world.gd"] = "extends Node2D\n@export var speed: float = 0.0\n";
	files["world.tscn"] = buildScene(null, [
		...example,
		set(".", { rotation_degrees: "30" }),
		set(".", { rotation: "1" }),
		set(".", { rotation_degrees: "-45" }),
		set("Player", { transform: "Transform2D(2, 0, 0, 3, 40, 50)" }),
		set("Player", { position: "Vector2(10, -4)" }),
	]);
	files["verify.gd"] = `extends SceneTree
func _init():
    var world = load("res://world.tscn").instantiate()
    var main = load("res://main.tscn").instantiate()
    var plateau = load("res://plateau.tscn").instantiate()
    var map = load("res://map.tscn").instantiate()
    var extra = map.get_node("Station/Deck/Extra")
    print("CHECK ", JSON.stringify([
        world.speed, world.get_node("HUD/Title").text, world.get_node("Player").position.y,
        world.get_node("Player/Ship").polygon.size(), main.get_node("Pilot").position.x,
        plateau.get_node("Camera").fov, extra.position.x, extra.get_node("Shell").visible,
        map.get_node("Dock/TideSwitch").get_script().resource_path,
        world.rotation_degrees, world.get_node("Player").scale.y
    ]))
    for scene in [world, main, plateau, map]:
        scene.free()
    quit()
`;
	for (const [key, content] of Object.entries(files)) writeFileSync(join(dir, key), content);
	const result = spawnSync(godot, ["--headless", "--audio-driver", "Dummy", "--path", dir, "--log-file", join(dir, "godot.log"), "--script", "res://verify.gd", "--quit-after", "20"], {
		cwd: dir, encoding: "utf8", windowsHide: true, timeout: 15000,
		env: { ...process.env, HOME: dir, APPDATA: dir, LOCALAPPDATA: dir, XDG_DATA_HOME: dir, XDG_CACHE_HOME: dir, XDG_CONFIG_HOME: dir },
	});
	if (result.error?.code === "ENOENT" && !process.env.GODOT_BIN) return t.skip("Set GODOT_BIN to a Godot 4 executable");
	if (result.error) throw result.error;
	const log = `${result.stderr}\n${result.stdout}`;
	assert.equal(result.status, 0, log);
	assert.doesNotMatch(log, /SCRIPT ERROR|ERROR:/);
	const actual = JSON.parse(result.stdout.match(/^CHECK (.*)$/m)?.[1] ?? "null");
	assert.deepEqual(actual, [123.5, label, -4, 3, 234, 55, 5, false, "res://switch.gd", -45, 3], log);
});
