import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { placePng, spriteKind } from "../roam/png-placement.ts";
import { starter } from "../roam/starters.ts";

const scene = (style) => starter("PNG fixture", style)["main.tscn"];
const xy = { x: -10.25, y: 83 };
const xyz = { x: 0.5, y: 2.25, z: -3 };
const key = "Signal.png";
const head = "[gd_scene format=3]";
const root = '[node name="World" type="Node2D"]';
const child = '[node name="Actor" type="Node2D" parent="."]';
const ext = '[ext_resource type="Script" path="res://agent.gd" id="1"]';
const sub = '[sub_resource type="RectangleShape2D" id="2"]';
const connection = '[connection signal="ready" from="Actor" to="." method="show"]';
const text = (...rows) => rows.join("\n");

test("PNG placement is deterministic and uses a fresh path-only Texture2D before the first subresource or node", () => {
	for (const [style, kind, point, steps, id] of [
		["2d", "Sprite2D", xy, 4, "2"], ["3d", "Sprite3D", xyz, 8, "1"],
		["b2", "Sprite2D", xy, 2, "1"], ["b3", "Sprite3D", xyz, 2, "1"],
	]) {
		const source = scene(style);
		assert.equal(spriteKind(source), kind);
		const placed = placePng(source, key, point);
		const { after, node } = placed;
		assert.equal(node, "Signal");
		assert.equal(placed.kind, kind);
		assert.deepEqual(placePng(source, key, point), placed);
		assert.equal(spriteKind(after), kind);
		assert.ok(after.startsWith(`[gd_scene load_steps=${steps} format=3]\n`));
		const resource = `[ext_resource type="Texture2D" path="res://Signal.png" id="${id}"]`;
		assert.ok(after.includes(resource));
		assert.ok(after.indexOf(resource) < after.search(/^\[(?:sub_resource|node) /m));
		const vector = point === xy ? "Vector2(-10.25, 83)" : "Vector3(0.5, 2.25, -3)";
		assert.ok(after.endsWith(text(`[node name="Signal" type="${kind}" parent="."]`, `position = ${vector}`, `texture = ExtResource("${id}")`, "")));
		assert.throws(() => placePng(after, key, point));
		assert.throws(() => placePng(after, "sIGNal.png", point));
		const next = placePng(after, "Signal_2.png", point);
		assert.equal(next.after.match(/^\[ext_resource type="Texture2D"/gm).length, 2);
		assert.ok(next.after.includes(`load_steps=${steps + 1}`));
	}
});

test("only add the two blocks and change the actual counter: preserve CRLF, UIDs, comments, order and connections", () => {
	const original = [
		'; [gd_scene format=2 load_steps=42]',
		'\t[gd_scene uid="uid://abcd" format=3 load_steps \t=  3] ; load_steps=98',
		ext.replace(" id=", ' uid="uid://efgh" id=') + ' ; id="3"',
		sub,
		"size = Vector2(6, 9)",
		'; [node name="Signal" type="Node3D"]',
		'[node name="Bay" type="Node2D" unique_id=8 groups=["; ] type=Node3D", "A"]]',
		"position = Vector2(20, 40)",
		"transform = Transform2D(1, 0, 0, 1, 9, 2)",
		'[node name="Actor" type="Label" parent="." unique_id=9]',
		'  text = "A; \\"[ext_resource id=3]\\" · Körfez" ; keep " this too',
		"; keep this connection",
		connection,
	];
	const before = original.join("\r\n");
	const expected = [...original];
	expected[1] = expected[1].replace("=  3]", "=  4]");
	expected.splice(-2, 0, "", '[node name="Signal" type="Sprite2D" parent="."]', "position = Vector2(-10.25, 83)", 'texture = ExtResource("3")', "");
	expected.splice(3, 0, '[ext_resource type="Texture2D" path="res://Signal.png" id="3"]', "");
	const { after } = placePng(before, key, xy);
	assert.equal(after, expected.join("\r\n"));
	assert.equal(spriteKind(after), "Sprite2D");
	const minimal = text(`${head} ; load_steps=123`, root);
	assert.equal(placePng(minimal, key, xy).after.split("\n")[0], "[gd_scene load_steps=2 format=3] ; load_steps=123");
});

test("reject ambiguous sequences, instances, duplicate identities and unsupported or multiline syntax", () => {
	const packed = '[ext_resource type="PackedScene" path="res://piece.tscn" id="1"]';
	const inherited = '[node name="Piece" instance=ExtResource("1")]';
	const instanced = '[node name="Piece" parent="." instance=ExtResource("1")]';
	for (const source of [
		null, "", root, head, text(head, `; ${root}`), text(head, head, root), text(head, child), "\ufeff" + text(head, root),
		text("[gd_scene format=2]", root), text("[gd_scene format=3 format=3]", root),
		text(head, root, root), text(head, root, child, child), text(head, root, child.replace('"."', '"Missing"')),
		text(head, root, child.replace('"Actor"', '"World"')),
		text(head, root.replace('"Node2D"', '"Custom2D"')), text(head, root.replace('"Node2D"', '"Node"')),
		text(head, root.replace("type=", 'type="Node3D" type=')), text(head, root, '[node name="Other" type="Node3D"]'),
		text(head, packed, inherited), text(head, packed, root, instanced), text(head, root, '[editable path="Actor"]'),
		text(head, root, ext), text(head, sub, ext, root), text(head, root, connection), text(head, root, child, connection, child),
		text(head, ext, ext.replace("agent.gd", "other.gd"), root), text(head, ext, ext.replace('"1"', '"2"'), root),
		text(head, ext, sub.replace('"2"', '"1"'), root), text(head, sub, sub, root),
		text(head, root.replace("]", " unique_id=23]"), child.replace("]", " unique_id=23]")),
		text(head.replace("]", ' uid="uid://abc"]'), ext.replace("]", ' uid="uid://abc"]'), root),
		text(head, root, 'texture = ExtResource("1")'), text(head, root, 'shape = SubResource("1")'),
		text(head, root, 'name = "Other"'), text(head, root, "visible = true", "visible = false"),
		text(head, root, 'text = "first', child, 'last"'), text(head, root, 'text = "first; \\"'),
		text(head, root, "position = Vector2(1,", "2)"), text(head, root, "position = Vector2(1, 2) visible = false"),
		text(head, '[node name="World"', 'type="Node2D"]'), text(head, root + " " + child),
		text(head, root, "metadata/x = Object(Node)"), text(head, root, "# not a Godot scene comment"),
		text(head, root, "; ignored?\u0000"), text(head, root, "\ufeff" + child), `${head}\r\n${root}\n${child}`,
	]) {
		assert.throws(() => spriteKind(source), Error, String(source));
		assert.throws(() => placePng(source, key, xy), Error, String(source));
	}
});

test("only accept new, non-device ASCII root keys and dimension-matched finite local coordinates", () => {
	const two = scene("2d"), three = scene("3d");
	for (const name of [
		null, [key], "", "Pilot.png", "Bay.png", "123.png", "two words.png", "Logo.PNG", "LogoXpng", "Logo.png.png", "Logo.png\n",
		"Logo.jpeg", "pic!.png", "örnek.png", "CON.png", "Lpt9.png", "prn.png", "CoM0.png", "aux.png", "NUL.png", "_".repeat(61) + ".png",
		"res://Signal.png", "dir/Signal.png", "../Signal.png", "dir\\Signal.png", 'x"]\n[node.png',
	]) assert.throws(() => placePng(two, name, xy));
	assert.equal(placePng(two, "_".repeat(60) + ".png", xy).node.length, 60);
	for (const point of [null, [], {}, Object.create(xy), { x: 1 }, { x: "2", y: 3 }, { x: NaN, y: 0 }, { x: 5, y: Infinity }, { x: -1000001, y: 1 }, xyz]) {
		assert.throws(() => placePng(two, key, point));
	}
	for (const z of [undefined, null, false, "0", -Infinity, NaN, 1000001, Number.MIN_VALUE]) {
		assert.throws(() => placePng(three, key, { ...xy, z }));
	}
	assert.ok(placePng(three, key, { x: -1000000, y: 1000000, z: 0 }).after.includes("Vector3(-1000000, 1000000, 0)"));
});

test("native Godot imports a real PNG and instantiates the two starters and two blank scenes", (t) => {
	const godot = process.env.GODOT_BIN ?? (process.platform === "win32" ? "C:/Program Files (x86)/Godot/Godot 4.7.exe" :
		process.platform === "darwin" ? "/Applications/Godot.app/Contents/MacOS/Godot" : "godot");
	const home = mkdtempSync(join(tmpdir(), "godot-png-placement-"));
	t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 3 }));
	const dir = join(home, "game");
	mkdirSync(dir);
	const save = (name, contents) => writeFileSync(join(dir, name), contents, "utf8");
	function run(stage, ...args) {
		const result = spawnSync(godot, ["--headless", "--audio-driver", "Dummy", "--path", dir, "--log-file", join(home, `${stage}.log`), ...args], {
			cwd: dir, encoding: "utf8", windowsHide: true, timeout: 25000,
			env: { ...process.env, HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, XDG_DATA_HOME: home, XDG_CACHE_HOME: home, XDG_CONFIG_HOME: home },
		});
		if (result.error?.code === "ENOENT" && !process.env.GODOT_BIN) return;
		if (result.error) throw result.error;
		const log = `${result.stderr}\n${result.stdout}`;
		assert.equal(result.status, 0, log);
		assert.doesNotMatch(log, /SCRIPT ERROR|ERROR:/);
		return result.stdout;
	}
	for (const [name, contents] of Object.entries(starter("PNG fixture", "2d"))) save(name, contents);
	// Generate the test image locally; no embedded bytes, pre-imported artifacts or project dependencies.
	save("verify.gd", `extends SceneTree
func _init():
    if OS.get_cmdline_user_args().has("generate"):
        var image = Image.create(7, 5, false, Image.FORMAT_RGBA8)
        image.fill(Color(0.2, 0.8, 0.3, 1))
        quit(image.save_png("res://Signal.png"))
        return
    var results = []
    for file in ["main", "plateau", "blank2", "blank3"]:
        var root = load("res://" + file + ".tscn").instantiate()
        var sprite = root.get_node("Signal")
        var axes = [sprite.position.x, sprite.position.y]
        if sprite is Sprite3D:
            axes.append(sprite.position.z)
        var tex = sprite.texture
        results.append([root.name, sprite.get_class(), axes, tex.resource_path, tex.get_width(), tex.get_height()])
        root.free()
    print("PLACED ", JSON.stringify(results))
    quit()
`);
	const script = ["--script", "res://verify.gd", "--quit-after", "20"];
	if (run("generate", ...script, "--", "generate") === undefined) return t.skip("Set GODOT_BIN to a Godot 4 executable");
	save("main.tscn", placePng(scene("2d"), key, xy).after);
	save("plateau.tscn", placePng(scene("3d"), key, xyz).after);
	const blank = scene("b2").replace(head, '[gd_scene format=3 uid="uid://c3fkqctbf2qs7"] ; load_steps=123') + "position = Vector2(21, -42)\n";
	save("blank2.tscn", placePng("; authored\r\n" + blank.replaceAll("\n", "\r\n"), key, xy).after);
	save("blank3.tscn", placePng(scene("b3").trimEnd(), key, xyz).after);
	run("import", "--import");
	const output = run("verify", ...script);
	const actual = JSON.parse(output.match(/^PLACED (.*)$/m)?.[1] ?? "null");
	const texture = ["res://Signal.png", 7, 5];
	assert.deepEqual(actual, [
		["Bay", "Sprite2D", [-10.25, 83], ...texture], ["Plateau", "Sprite3D", [0.5, 2.25, -3], ...texture],
		["Game", "Sprite2D", [-10.25, 83], ...texture], ["Game", "Sprite3D", [0.5, 2.25, -3], ...texture],
	], output);
});
