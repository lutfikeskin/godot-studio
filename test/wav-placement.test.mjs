import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { encodePictures } from "../roam/pictures.ts";
import { placePng, placeWav, spriteKind } from "../roam/png-placement.ts";
import { starter } from "../roam/starters.ts";

const scene = (style) => starter("WAV fixture", style)["main.tscn"];
const xy = { x: -10.25, y: 83 };
const xyz = { x: 0.5, y: 2.25, z: -3 };
const key = "Probe.wav";
const cases = [
	["2d", "Bay", "2D", xy],
	["3d", "Plateau", "3D", xyz],
	["b2", "Game", "2D", xy],
	["b3", "Game", "3D", xyz],
];

test("WAV placement changes only the counter and inserts a path-only resource and a silent root child", () => {
	const before = [
		'[gd_scene format=3 uid="uid://abc" load_steps = 3] ; load_steps=123',
		'[ext_resource type="Script" path="res://actor.gd" id="2" uid="uid://def"]',
		'[sub_resource type="RectangleShape2D" id="1"]',
		"size = Vector2(3, 2)",
		'[node name="World" type="Node2D" unique_id=19]',
		"position = Vector2(50, 60)",
		'[node name="Actor" type="Node2D" parent="."]',
		'script = ExtResource("2")',
		'; [node name="Probe" type="Node3D"]',
		'[connection signal="ready" from="Actor" to="." method="show"]',
	];
	const expected = [...before];
	expected[0] = expected[0].replace("= 3]", "= 4]");
	expected.splice(
		-2,
		0,
		"",
		'[node name="Probe" type="AudioStreamPlayer2D" parent="."]',
		"position = Vector2(-10.25, 83)",
		'stream = ExtResource("3")',
		"",
	);
	expected.splice(2, 0, '[ext_resource type="AudioStream" path="res://Probe.wav" id="3"]', "");
	assert.deepEqual(placeWav(before.join("\r\n"), key, xy), {
		after: expected.join("\r\n"),
		kind: "AudioStreamPlayer2D",
		node: "Probe",
	});
});

test("alternating WAV and PNG placements stay deterministic, dimension-matched and collision-safe", () => {
	for (const [style, , dimension, point] of cases) {
		const source = scene(style);
		const sprite = `Sprite${dimension}`;
		const player = `AudioStreamPlayer${dimension}`;
		const first = placeWav(source, key, point);
		assert.deepEqual(placeWav(source, key, point), first);
		assert.equal(first.kind, player);
		assert.equal(spriteKind(first.after), sprite);
		assert.throws(() => placeWav(first.after, "pRoBe.wav", point), /already/);
		assert.throws(() => placePng(first.after, "Probe.png", point), /already/);
		const second = placePng(first.after, "Marker.png", point);
		assert.equal(second.kind, sprite);
		assert.throws(() => placeWav(second.after, "Marker.wav", point), /already/);
		const third = placeWav(second.after, "Probe_2.wav", point);
		assert.equal(third.kind, player);
		const { after } = placePng(third.after, "Marker_2.png", point);
		assert.equal(spriteKind(after), sprite);
		assert.doesNotMatch(after, /autoplay|playing\s*=/);
		assert.equal(after.match(/^\[ext_resource type="AudioStream"/gm).length, 2);
		assert.equal(after.match(/^\[ext_resource type="Texture2D"/gm).length, 2);
		const steps = Number(/load_steps=(\d+)/.exec(source)?.[1] ?? 1);
		assert.ok(after.startsWith(`[gd_scene load_steps=${steps + 4} format=3]`));
	}
});

test("WAV placement rejects ambiguous scenes and cannot repair a dangling resource", () => {
	const head = "[gd_scene format=3]\n";
	const root = '[node name="Game" type="Node2D"]\n';
	for (const source of [
		null,
		"",
		head,
		root,
		"\ufeff" + head + root,
		head + root + root,
		head.replace("3", "2") + root,
		head + root.replace("Node2D", "Control"),
		head + root.replace("Node2D", "AudioStreamPlayer2D"),
		head +
			'[ext_resource type="PackedScene" path="res://other.tscn" id="1"]\n[node name="Game" instance=ExtResource("1")]',
		head + root + 'stream = ExtResource("1")',
		head + root + "position = Vector2(1,\n2)",
		head + root + '[node name="Child" type="Node2D" parent="Missing"]',
		head + root + "visible = true\nvisible = false",
	])
		assert.throws(() => placeWav(source, key, xy), Error, String(source));
});

test("WAV keys and local coordinates use the same conservative bounds as PNG", () => {
	const two = scene("2d"),
		three = scene("3d");
	for (const name of [
		null,
		[key],
		"",
		"Pilot.wav",
		"Bay.wav",
		"123.wav",
		"two words.wav",
		"Probe.WAV",
		"Probe.png",
		"Probe.wav.wav",
		"Probe.wav\n",
		"Probe\n.wav",
		"CON.wav",
		"Lpt9.wav",
		"aux.wav",
		"com0.wav",
		"_".repeat(61) + ".wav",
		"res://Probe.wav",
		"dir/Probe.wav",
		"../Probe.wav",
		"dir\\Probe.wav",
		'x"]\n[node.wav',
	])
		assert.throws(() => placeWav(two, name, xy));
	assert.equal(placeWav(two, "_".repeat(60) + ".wav", xy).node.length, 60);
	for (const point of [
		null,
		[],
		{},
		Object.create(xy),
		{ x: "1", y: 0 },
		{ x: NaN, y: 0 },
		{ x: 0, y: Infinity },
		xyz,
	]) {
		assert.throws(() => placeWav(two, key, point));
	}
	for (const z of [undefined, null, false, "0", -Infinity, NaN, 1000001, Number.MIN_VALUE]) {
		assert.throws(() => placeWav(three, key, { ...xy, z }));
	}
	const { after } = placeWav(three, key, { x: -1000000, y: 1000000, z: 0 });
	assert.ok(after.includes("position = Vector3(-1000000, 1000000, 0)"));
});

// Eight synthetic PCM16 frames. Keep channels distinct and inspect bytes only.
function wave(rate, channels) {
	const samples = [0, -3, 1, 5, -2, 0, 4, 0];
	const stride = channels * 2;
	const data = Buffer.alloc(44 + samples.length * stride);
	data.write("RIFF");
	data.writeUInt32LE(data.length - 8, 4);
	data.write("WAVEfmt ", 8);
	data.writeUInt32LE(16, 16);
	data.writeUInt16LE(1, 20);
	data.writeUInt16LE(channels, 22);
	data.writeUInt32LE(rate, 24);
	data.writeUInt32LE(rate * stride, 28);
	data.writeUInt16LE(stride, 32);
	data.writeUInt16LE(16, 34);
	data.write("data", 36);
	data.writeUInt32LE(data.length - 44, 40);
	for (const [i, value] of samples.entries()) {
		data.writeInt16LE(value, 44 + i * stride);
		if (channels === 2) data.writeInt16LE(-value, 46 + i * stride);
	}
	return data;
}

test("native Godot imports mixed PNG and WAV scenes and instantiates muted 2D and 3D players without playback", (t) => {
	const programs = process.env["ProgramFiles(x86)"];
	const windows = programs && join(programs, "Godot", "Godot 4.7.exe");
	const godot = process.env.GODOT_BIN ?? (windows && existsSync(windows) ? windows : "godot");
	const home = mkdtempSync(join(tmpdir(), "godot-wav-placement-"));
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
	]) {
		env[name] = home;
	}
	function run(stage, ...args) {
		const result = spawnSync(
			godot,
			["--headless", "--audio-driver", "Dummy", "--path", dir, "--log-file", join(home, `${stage}.log`), ...args],
			{
				cwd: dir,
				env,
				encoding: "utf8",
				windowsHide: true,
				timeout: 25000,
			},
		);
		if (result.error?.code === "ENOENT" && !process.env.GODOT_BIN) return;
		if (result.error) throw result.error;
		const log = `${result.stderr}\n${result.stdout}`;
		assert.equal(result.status, 0, log);
		assert.doesNotMatch(log, /SCRIPT ERROR|ERROR:/);
		return result.stdout;
	}
	const save = (name, contents) => writeFileSync(join(dir, name), contents);
	for (const [name, contents] of Object.entries(starter("WAV fixture", "2d"))) save(name, contents);
	const mono = wave(8000, 1),
		stereo = wave(48000, 2);
	save("Mono.wav", mono);
	save("Stereo.wav", stereo);
	const rgb = Buffer.from([5, 8, 13]).toString("base64");
	const [picture] = encodePictures(JSON.stringify([{ index: 0, width: 1, height: 1, rgb }]), [0]);
	save("Marker.png", Buffer.from(picture.image.data, "base64"));
	for (const [style, , , point] of cases) {
		const first = placeWav(scene(style), "Mono.wav", point);
		const mixed = placePng(first.after, "Marker.png", point);
		save(`${style === "2d" ? "main" : style}.tscn`, placeWav(mixed.after, "Stereo.wav", point).after);
	}
	save(
		"verify.gd",
		`extends SceneTree
func _init():
    AudioServer.set_bus_mute(0, true)
    var results = []
    for file in ["main", "3d", "b2", "b3"]:
        var scene = load("res://" + file + ".tscn").instantiate()
        var players = []
        for label in ["Mono", "Stereo"]:
            var player = scene.get_node(label)
            var axes = [player.position.x, player.position.y]
            if player is AudioStreamPlayer3D:
                axes.append(player.position.z)
            var stream = player.stream
            # Native import may encode QOA rather than retaining raw PCM bytes.
            var frames = roundi(stream.get_length() * stream.mix_rate)
            players.append([player.get_class(), axes, player.autoplay, player.playing,
                stream.get_class(), stream.resource_path, not stream.data.is_empty(),
                stream.mix_rate, stream.stereo, frames])
        results.append([scene.name, scene.get_node("Marker").texture.resource_path, players])
        scene.free()
    print("PLACED ", JSON.stringify(results))
    quit()
`,
	);
	if (run("import", "--import") === undefined) return t.skip("Set GODOT_BIN to a Godot 4 executable");
	const output = run("verify", "--script", "res://verify.gd", "--quit-after", "20");
	const actual = JSON.parse(output.match(/^PLACED (.*)$/m)?.[1] ?? "null");
	const expected = cases.map(([, name, dimension, point]) => {
		const player = [`AudioStreamPlayer${dimension}`, Object.values(point), false, false, "AudioStreamWAV"];
		return [
			name,
			"res://Marker.png",
			[
				[...player, "res://Mono.wav", true, 8000, false, 8],
				[...player, "res://Stereo.wav", true, 48000, true, 8],
			],
		];
	});
	assert.deepEqual(actual, expected, output);
	assert.deepEqual(readFileSync(join(dir, "Mono.wav")), mono);
	assert.deepEqual(readFileSync(join(dir, "Stereo.wav")), stereo);
});
