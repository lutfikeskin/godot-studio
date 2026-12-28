import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { pack } from "../roam/archive.ts";
import { mountStream } from "../roam/wav-stream.ts";

// A few synthetic, signed PCM16 samples. The stereo channels differ.
const mono = {
	sampleRate: 8000,
	channels: 1,
	frames: 5,
	pcm: Buffer.from([0, 0, 1, 0, 255, 255, 1, 1, 0, 0]),
};
const stereo = {
	sampleRate: 48000,
	channels: 2,
	frames: 5,
	pcm: Buffer.from([0, 0, 0, 0, 3, 0, 4, 255, 254, 255, 1, 1, 0, 0, 2, 0, 0, 0, 0, 0]),
};

test("only the lookup key contains the filename, even for attempted remap injection", () => {
	// Outside the scanner's allowed names; never written to disk.
	const key = 'fx/[remap] ; ç"\npath="res://other.wav';
	const files = new Map();
	mountStream(files, key, mono);
	const path = `.godot/imported/${createHash("sha256").update(key).digest("hex")}.tres`;
	assert.deepEqual([...files.keys()], [`${key}.import`, path]);
	assert.equal(
		files.get(`${key}.import`).toString(),
		`[remap]\nimporter="wav"\ntype="AudioStreamWAV"\npath="res://${path}"\n`,
	);
	assert.equal(
		files.get(path).toString(),
		`[gd_resource type="AudioStreamWAV" format=4]

[resource]
format = 1
mix_rate = 8000
stereo = false
data = PackedByteArray("${mono.pcm.toString("base64")}")
`,
	);
});

test("deterministic pack with distinct remaps for same-named streams, no source files or surrounding bytes", () => {
	const files = new Map();
	mountStream(files, "a/fx.wav", mono);
	mountStream(files, "b/fx.wav", stereo);
	assert.equal(files.size, 4);
	assert.ok(!files.has("a/fx.wav") && !files.has("b/fx.wav"));
	const second = new Map();
	const padded = Buffer.concat([Buffer.from("prefix"), mono.pcm, Buffer.from("suffix")]);
	mountStream(second, "a/fx.wav", { ...mono, pcm: padded.subarray(6, -6) });
	mountStream(second, "b/fx.wav", stereo);
	assert.ok(pack(files).equals(pack(second)));
});

const project = `config_version=5
[application]
config/name="Stream Fixture"
run/main_scene="res://test.tscn"
[rendering]
renderer/rendering_method="gl_compatibility"
`;
const scene = `[gd_scene format=3]
[ext_resource type="Script" path="res://test.gd" id="1"]
[ext_resource type="AudioStream" path="res://a/fx.wav" id="2"]
[ext_resource type="AudioStreamWAV" path="res://b/fx.wav" id="3"]
[node name="Root" type="Node"]
script = ExtResource("1")
[node name="Flat" type="AudioStreamPlayer2D" parent="."]
stream = ExtResource("2")
[node name="Spatial" type="AudioStreamPlayer3D" parent="."]
stream = ExtResource("3")
`;
// Use a separate path for load() so it cannot reuse either scene resource from cache.
const script = `extends Node
func verify(stream: AudioStreamWAV, rate: int, stereo: bool, pcm: PackedByteArray) -> bool:
    return (stream != null and stream.format == AudioStreamWAV.FORMAT_16_BITS
        and stream.loop_mode == AudioStreamWAV.LOOP_DISABLED
        and stream.mix_rate == rate and stream.stereo == stereo and stream.data == pcm
        and is_equal_approx(stream.get_length(), pcm.size() / float(rate * (4 if stereo else 2))))

func _ready():
    AudioServer.set_bus_mute(0, true)
    if AudioServer.get_driver_name() != "Dummy":
        get_tree().quit(1)
        return
    var mono := PackedByteArray([${mono.pcm.join()}])
    var stereo := PackedByteArray([${stereo.pcm.join()}])
    if not verify(load("res://direct.wav"), 22050, false, mono):
        push_error("load() mismatch")
    elif not verify($Flat.stream, 8000, false, mono):
        push_error("2D stream mismatch")
    elif not verify($Spatial.stream, 48000, true, stereo):
        push_error("3D stream mismatch")
    else:
        for player in [$Flat, $Spatial]:
            if player.autoplay or player.playing:
                push_error("Unexpected autoplay")
                break
            player.play()
            await player.finished
            print(player.name, " finished")
    get_tree().quit()
`;

test("Godot --main-pack resolves load() and both scene streams exactly, then finishes muted playback", (t) => {
	const files = new Map([
		["project.godot", Buffer.from(project)],
		["test.tscn", Buffer.from(scene)],
		["test.gd", Buffer.from(script)],
	]);
	mountStream(files, "a/fx.wav", mono);
	mountStream(files, "b/fx.wav", stereo);
	mountStream(files, "direct.wav", { ...mono, sampleRate: 22050 });

	const godot =
		process.env.GODOT_BIN ??
		(process.platform === "win32" && process.env["ProgramFiles(x86)"]
			? join(process.env["ProgramFiles(x86)"], "Godot", "Godot 4.7.exe")
			: process.platform === "darwin"
				? "/Applications/Godot.app/Contents/MacOS/Godot"
				: "godot");
	mkdirSync(".cache", { recursive: true });
	const cwd = mkdtempSync(resolve(".cache/wavstream-"));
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
			"--max-fps",
			"120",
			"--quit-after",
			"600",
		],
		{ cwd, env, encoding: "utf8", timeout: 15000, windowsHide: true },
	);
	if (result.error) throw result.error;
	const log = result.stdout + result.stderr;
	assert.equal(result.status, 0, log);
	assert.doesNotMatch(log, /ERROR:/);
	assert.match(result.stdout, /^Flat finished$/m);
	assert.match(result.stdout, /^Spatial finished$/m);
});
