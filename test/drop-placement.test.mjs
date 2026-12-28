import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { encodePictures } from "../roam/pictures.ts";
import { placeExisting, placeObj, placePng, placeWav, spriteKind } from "../roam/png-placement.ts";
import { starter } from "../roam/starters.ts";
import { crystal } from "./obj-sample.mjs";
import { cue } from "./wav-sample.mjs";

const head = "[gd_scene format=3]";
const root = '[node name="World" type="Node2D"]';
const flat = `${head}\n${root}`;
const world = flat.replace("Node2D", "Node3D");
const xy = { x: -14.5, y: 28.25 };
const xyz = { x: 0.25, y: 0, z: -7 };
const external = (key, type = "Texture2D", id = "1") => `[ext_resource type="${type}" path="res://${key}" id="${id}"]`;

test("an exact resource adds only a child: preserve the UID, counter, CRLF, comments and connection", () => {
	const lines = [
		'[gd_scene format=3 uid="uid://abc" load_steps = 42] ; load_steps=9',
		'\t[ext_resource id="3_x-y" uid="uid://def" path = "res://Art/Signal.PNG" type="Texture2D"] ; id="4"',
		root,
		"position = Vector2(20, 30)",
		'[node name="Signal" type="Sprite2D" parent="."]',
		'texture = ExtResource("3_x-y")',
		'[node name="Signal2" type="Node2D" parent="Signal"]',
		'; [node name="Signal3" type="Sprite2D" parent="."]',
		'[connection signal="ready" from="Signal" to="." method="show"]',
	];
	const before = lines.join("\r\n");
	lines.splice(
		-2,
		0,
		"",
		'[node name="Signal3" type="Sprite2D" parent="."]',
		"position = Vector2(-14.5, 28.25)",
		'texture = ExtResource("3_x-y")',
		"",
	);
	const placed = placeExisting(before, "Art/Signal.PNG", xy);
	assert.deepEqual(placed, { node: "Signal3", kind: "Sprite2D", after: lines.join("\r\n") });
	assert.deepEqual(placeExisting(before, "Art/Signal.PNG", xy), placed);
	assert.equal(placeExisting(placed.after, "Art/Signal.PNG", xy).node, "Signal4");
});

test("a card loaded through another file gets one path-only declaration and a corrected resource count", () => {
	const key = "Rooms/Hall 1/Cue.WaV";
	const lines = [
		"[gd_scene load_steps = 7 format=3] ; load_steps=12",
		external("Item.gd", "Script", "2"),
		'[sub_resource type="BoxMesh" id="1"]',
		`; ${external(key, "Mesh")}`,
		'[node name="Cue" type="Node3D"]',
		'script = ExtResource("2")',
		"",
	];
	const before = lines.join("\n");
	lines[0] = lines[0].replace("= 7", "= 4");
	lines.splice(2, 0, external(key, "AudioStream", "3"), "");
	lines.splice(
		-1,
		0,
		"",
		'[node name="Cue2" type="AudioStreamPlayer3D" parent="."]',
		"position = Vector3(0.25, 0, -7)",
		'stream = ExtResource("3")',
	);
	const placed = placeExisting(before, key, xyz);
	assert.deepEqual(placed, { node: "Cue2", kind: "AudioStreamPlayer3D", after: lines.join("\n") });
	assert.equal(spriteKind(placed.after), "Sprite3D");
});

const media = [
	["Signal.png", "Texture2D", "CompressedTexture2D", "texture", "Sprite3D", placePng],
	["Cue.wav", "AudioStream", "AudioStreamWAV", "stream", "AudioStreamPlayer3D", placeWav],
	["Peak.obj", "Mesh", "ArrayMesh", "mesh", "MeshInstance3D", placeObj],
];

test("reuse only the expected base or native resource type; new-file imports remain strict", () => {
	for (const [key, base, native, property, kind, importNew] of media) {
		const fresh = placeExisting(world, key, xyz);
		assert.deepEqual(fresh, importNew(world, key, xyz));
		assert.ok(fresh.after.includes(external(key, base)));
		assert.ok(fresh.after.startsWith("[gd_scene load_steps=2 format=3]"));
		const upper = `Dir/${key.toUpperCase()}`;
		assert.ok(placeExisting(world, upper, xyz).after.includes(external(upper, base)));
		for (const type of [base, native]) {
			const source = world.replace(head, `${head}\n${external(key, type, "x_2")}`);
			const { after } = placeExisting(source, key, xyz);
			assert.equal(
				after,
				`${source}\n\n[node name="${key.slice(0, -4)}" type="${kind}" parent="."]\nposition = Vector3(0.25, 0, -7)\n${property} = ExtResource("x_2")`,
			);
			assert.throws(() => importNew(source, key, xyz), /already/);
		}
		for (const type of ["Resource", "Script", "PackedScene", native.toLowerCase()]) {
			assert.throws(() => placeExisting(world.replace(head, `${head}\n${external(key, type)}`), key, xyz));
		}
		assert.throws(() => importNew(fresh.after, key, xyz));
		assert.throws(() => importNew(world, `folder/${key}`, xyz));
		assert.throws(() => importNew(world, key.toUpperCase(), xyz));
	}
});

test("sanitize only the node, never the resource path, and find a free bounded suffix", () => {
	let source = flat;
	for (const [key, name] of [
		["Görsel/Şehir ışığı.PNG", "Sehir_isigi"],
		["Audio/Sehir-isigi.WAV", "Sehir_isigi2"],
		["24.Main.png", "_24_Main"],
		["山.png", "PNG"],
		["_S.png", "_S"],
		[`${"x".repeat(70)}.png`, "x".repeat(60)],
		[`${"x".repeat(70)}.png`, `${"x".repeat(59)}2`],
	]) {
		const { after, node } = placeExisting(source, key, xy);
		assert.equal(node, name);
		assert.ok(after.includes(`path="res://${key}"`));
		source = after;
	}
	assert.equal(spriteKind(source), "Sprite2D");
	assert.doesNotMatch(source, /autoplay|playing\s*=|script\s*=/);
});

test("never turn a traversal, reserved segment, invisible character or malformed key into a reference", () => {
	for (const key of [
		null,
		["x.png"],
		"",
		"image.gif",
		"x.png.import",
		"res://x.png",
		"a\\b.wav",
		"D:/x.png",
		"/x.png",
		"a//x.png",
		"../x.png",
		"a/../x.wav",
		"a/./x.wav",
		" .png",
		".hidden/Clip.wav",
		"a/.godot/x.png",
		"a./x.png",
		"a /x.png",
		"__STUDIO/x.png",
		"b/addons/x.png",
		"dist/x.png",
		"build/x.png",
		"node_modules/x.png",
		"con.png",
		"Aux/x.png",
		"a/COM1.test.png",
		"lpt².wav",
		"nul .png",
		"a\u202e.png",
		"a\u034f.wav",
		"a\0.png",
		"x.png\n",
		'x"]\n[node.png',
		"a".repeat(177) + ".png",
		"a".repeat(140) + "/" + "b".repeat(90) + ".wav",
		"a/".repeat(13) + "b.wav",
	])
		assert.throws(() => placeExisting(flat, key, xy), Error, String(key));
});

test("reject ambiguous paths, nonexact aliases, duplicate IDs and UID aliases even with an exact match", () => {
	const exact = external("Box/Signal.png");
	const alias = external("Box/ſignal.png", "Texture2D", "2");
	for (const refs of [
		[external("box/Signal.png")],
		[external("Box/Signal.PNG")],
		[alias],
		[alias, exact],
		[exact, alias],
		[external("res://Box/Signal.png")],
		[external("Box/../Box/Signal.png")],
		[external("Box//Signal.png")],
		[exact, external("Box/Signal.png", "Texture2D", "2")],
		[exact, external("Box/Signal.png", "AudioStream", "2")],
		[exact, external("Other.png")],
		[exact, '[sub_resource type="BoxMesh" id="1"]'],
		[exact.replace('id="1"', 'id="1 bad"')],
		[
			exact.replace("]", ' uid="uid://abcd"]'),
			external("Other.png", "Texture2D", "2").replace("]", ' uid="uid://bcd"]'),
		],
	]) {
		assert.throws(
			() => placeExisting([head, ...refs, root].join("\n"), "Box/Signal.png", xy),
			Error,
			refs.join("\n"),
		);
	}
	assert.throws(() => placeExisting([head, external("Ö.png"), root].join("\n"), "O\u0308.png", xy));
});

test("keep scene and dimension guards, including dangling references in the original text", () => {
	for (const before of [
		null,
		"",
		`\ufeff${flat}`,
		flat.replace("format=3", "format=2"),
		flat.replace("Node2D", "Control"),
		`${flat}\n${root}`,
		`${flat}\ntexture = ExtResource("1")`,
		`${flat}\nposition = Vector2(1,\n2)`,
		`${flat}\nvisible = true\nvisible = false`,
		`${flat}\n;\0`,
		`${flat}\n[node name="Child" parent="." instance=ExtResource("1")]`,
	])
		assert.throws(() => placeExisting(before, "Art/Signal.png", xy));
	assert.throws(() => placeExisting(flat, "Model.OBJ", xy), /Node3D/);
	assert.throws(() => placeExisting(flat, "Image.png", xyz));
	for (const point of [
		null,
		[],
		xy,
		Object.create(xyz),
		{ ...xyz, x: NaN },
		{ ...xyz, y: -Infinity },
		{ ...xyz, z: 1000001 },
	])
		assert.throws(() => placeExisting(world, "Ping.wav", point));
});

test("headless Godot instantiates repeated 2D and 3D drops from original, unchanged media without playback", (t) => {
	const programs = process.env["ProgramFiles(x86)"];
	const windows = programs && join(programs, "Godot", "Godot 4.7.exe");
	const godot = process.env.GODOT_BIN ?? (windows && existsSync(windows) ? windows : "godot");
	const cache = fileURLToPath(new URL("../.cache/", import.meta.url));
	mkdirSync(cache, { recursive: true });
	const home = mkdtempSync(join(cache, "drop-placement-"));
	t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 3 }));
	const dir = join(home, "game");
	mkdirSync(join(dir, "Shelf"), { recursive: true });
	const env = { ...process.env };
	for (const name of [
		"HOME",
		"USERPROFILE",
		"APPDATA",
		"LOCALAPPDATA",
		"XDG_CONFIG_HOME",
		"XDG_DATA_HOME",
		"XDG_CACHE_HOME",
		"TEMP",
		"TMP",
		"TMPDIR",
	])
		env[name] = home;
	function run(stage, ...args) {
		const result = spawnSync(
			godot,
			["--headless", "--audio-driver", "Dummy", "--path", dir, "--log-file", join(home, `${stage}.log`), ...args],
			{ cwd: dir, env, windowsHide: true, timeout: 25000, encoding: "utf8" },
		);
		if (result.error?.code === "ENOENT" && !process.env.GODOT_BIN) return;
		if (result.error) throw result.error;
		const log = `${result.stderr}\n${result.stdout}`;
		assert.equal(result.status, 0, log);
		assert.doesNotMatch(log, /SCRIPT ERROR|ERROR:/);
		return result.stdout;
	}
	const save = (key, bytes) => writeFileSync(join(dir, key), bytes);
	for (const [key, bytes] of Object.entries(starter("Drop fixture", "b3"))) save(key, bytes);
	const rgb = Buffer.from([19, 106, 228]).toString("base64");
	const [picture] = encodePictures(JSON.stringify([{ index: 0, width: 1, height: 1, rgb }]), [0]);
	const sources = [Buffer.from(picture.image.data, "base64"), cue({ channels: 1, frames: 16 }).wav, crystal()];
	media.forEach(([key], i) => save(`Shelf/${key}`, sources[i]));
	if (run("import", "--import") === undefined) return t.skip("Set GODOT_BIN to a Godot 4 executable");

	// Reuse real native import UIDs in the 2D scene. The 3D scene gets fresh
	// path-only references first, then reuses them on the second placement.
	const expected = [];
	for (const [file, initial, point, transform] of [
		["flat.tscn", flat, xy, "Vector2(300, 10)"],
		["main.tscn", world, xyz, "Vector3(6, 7, 8)"],
	]) {
		let source = `${initial}\nposition = ${transform}\n`;
		for (const [name, , native, , kind] of media) {
			const key = `Shelf/${name}`;
			if (initial === flat) {
				if (native === "ArrayMesh") continue;
				const sidecar = readFileSync(join(dir, `${key}.import`), "utf8");
				const [uid] = sidecar.match(/^uid="uid:\/\/[a-z0-9]+"/m);
				const ref = external(key, native, `ref_${native}`).replace("]", ` ${uid}]`);
				source = source.replace(head, `${head}\n${ref}`);
			}
			for (const suffix of ["", "2"]) {
				source = placeExisting(source, key, point).after;
				expected.push([
					name.slice(0, -4) + suffix,
					initial === flat ? kind.replace("3D", "2D") : kind,
					Object.values(point),
					`res://${key}`,
					native,
					true,
				]);
			}
		}
		save(file, source);
	}
	save(
		"verify.gd",
		`extends SceneTree
func _init():
    AudioServer.set_bus_mute(0, true)
    var results = []
    for file in ["flat", "main"]:
        var world = load("res://" + file + ".tscn").instantiate()
        for child in world.get_children():
            var axes = [child.position.x, child.position.y]
            if child is Node3D:
                axes.append(child.position.z)
            var resource
            var quiet = true
            if child is AudioStreamPlayer2D or child is AudioStreamPlayer3D:
                resource = child.stream
                quiet = not child.autoplay and not child.playing
            elif child is MeshInstance3D:
                resource = child.mesh
            else:
                resource = child.texture
            results.append([child.name, child.get_class(), axes, resource.resource_path, resource.get_class(), quiet])
        world.free()
    print("DROPPED ", JSON.stringify(results))
    quit()
`,
	);
	const output = run("verify", "--script", "res://verify.gd", "--quit-after", "20");
	assert.deepEqual(JSON.parse(output.match(/^DROPPED (.*)$/m)?.[1] ?? "null"), expected, output);
	media.forEach(([key], i) => assert.deepEqual(readFileSync(join(dir, "Shelf", key)), sources[i]));
});
