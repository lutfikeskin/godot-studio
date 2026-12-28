import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { assess } from "../roam/test-plan.ts";

const godot =
	process.env.GODOT_BIN ??
	(process.platform === "win32"
		? "C:/Program Files (x86)/Godot/Godot 4.7.exe"
		: process.platform === "darwin"
			? "/Applications/Godot.app/Contents/MacOS/Godot"
			: "godot");

const project = `config_version=5
[application]
config/name="Studio Input Fixture"
run/main_scene="res://game.tscn"
[autoload]
Playtest="*res://transport.gd"
[display]
window/size/viewport_width=640
window/size/viewport_height=360
window/stretch/mode="canvas_items"
window/stretch/scale=2.0
[rendering]
renderer/rendering_method="gl_compatibility"
`;

const scene = `[gd_scene format=3]
[ext_resource type="Script" path="res://game.gd" id="1"]
[node name="Game" type="Node2D"]
script = ExtResource("1")
position = Vector2(15, 20)
[node name="Player" type="Node2D" parent="."]
position = Vector2(5, 10)
[node name="Room" type="Node3D" parent="."]
position = Vector3(0, 0, -4)
visible = false
[node name="Box" type="Node3D" parent="Room"]
position = Vector3(1.25, 1, 2)
[node name="HUD" type="CanvasLayer" parent="."]
[node name="Go" type="Button" parent="HUD"]
offset_left = 80.0
offset_top = 50.0
offset_right = 180.0
offset_bottom = 90.0
text = "Start"
[node name="Status" type="Label" parent="HUD"]
text = "Locked"
[node name="Edges" type="RichTextLabel" parent="HUD"]
[node name="Long" type="Label" parent="HUD"]
text = "${"x".repeat(301)}"
`;

// Replace only JavaScriptBridge. Go through the autoload's normal handshake,
// JSON callback and serialized response, with a stale and a duplicate start.
const transport = `extends "res://playtest.gd"
var token := "headless-1"

func bind_transport() -> void:
    transport = self

func send(json: String) -> void:
    print("BRIDGE ", json)
    var packet = JSON.parse_string(json)
    if packet.type == "ready":
        assert(get_tree().current_scene.is_node_ready())
        var start := FileAccess.get_file_as_string("res://start.json")
        var invalid := start.replace('"steps":', '"steps":[],"ignored":')
        receive([invalid.replace(token, "stale")])
        receive([invalid.replace("host.1", "host.0")])
        receive([start])
        receive([start])
    elif packet.type in ["done", "error"]:
        get_tree().quit()
`;

const run = "headless-1";
const check = (path, property, value, cmp = "eq", ms = 0) => ({ op: "check", path, property, cmp, value, ms });
const press = (key, ms = 40) => ({ op: "press", key, ms });

function launch(steps, expectedResult = "passed") {
	mkdirSync(".cache", { recursive: true });
	const dir = mkdtempSync(resolve(".cache/input-"));
	try {
		copyFileSync("bridge/playtest.gd", join(dir, "playtest.gd"));
		copyFileSync("test/input-test.gd", join(dir, "game.gd"));
		writeFileSync(join(dir, "project.godot"), project);
		writeFileSync(join(dir, "game.tscn"), scene);
		writeFileSync(join(dir, "transport.gd"), transport);
		writeFileSync(join(dir, "start.json"), JSON.stringify({ op: "start", channel: "host.1", run, steps }));
		const result = spawnSync(
			godot,
			["--headless", "--audio-driver", "Dummy", "--path", dir, "--log-file", join(dir, "run.log"), "--quit-after", "600"],
			{ cwd: dir, encoding: "utf8", timeout: 10000, windowsHide: true },
		);
		if (result.error) throw result.error;
		const log = `${result.stderr}\n${result.stdout}`;
		assert.equal(result.status, 0, log);
		assert.doesNotMatch(log, /SCRIPT ERROR|ERROR:/);
		const records = (prefix) => log
			.split(/\r?\n/)
			.filter((line) => line.startsWith(prefix))
			.map((line) => JSON.parse(line.slice(prefix.length)));
		const packets = records("BRIDGE ");
		assert.deepEqual(packets.shift(), { type: "ready", run }, log);
		const last = packets.pop();
		if (expectedResult === "error") {
			assert.ok(typeof last?.message === "string" && last.message.length > 0, log);
			assert.deepEqual(last, { type: "error", run, message: last.message });
		} else {
			assert.deepEqual(last, { type: "done", run }, log);
		}
		const observations = packets.map(({ type, run: token, ...observation }) => {
			assert.equal(type, "step");
			assert.equal(token, run);
			return observation;
		});
		if (expectedResult !== "error") assert.equal(assess(steps, observations), expectedResult, log);
		return { packets, keys: records("GAME_KEY "), mouse: records("GAME_MOUSE ") };
	} finally {
		rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
	}
}

test("real key down/up reaches _input, InputMap, idle and physics; timed holds move a player", () => {
	const steps = [
		check("Player", "x", 20), press("ArrowRight", 90), press("ArrowRight"), press("D"),
		{ op: "wait", ms: 65 }, check("HUD/Edges", "text", "+-+-/+-+-"),
		check("Player", "x", 22, "gte"), check("Player", "y", 29, "lte"),
	];
	const { packets, keys } = launch(steps);
	assert.equal(packets.length, steps.length, JSON.stringify(packets));
	for (let i = 1; i <= 4; i++) assert.ok(packets[i].elapsed - packets[i - 1].elapsed >= steps[i].ms);
	assert.ok(packets[6].actual >= 22 && packets[7].actual <= 29);
	assert.equal(keys.length, 6);
	for (const [i, [logical, physical, down]] of keys.entries()) {
		assert.ok(logical && logical === physical && down === (i % 2 === 0));
	}
});

test("arrow keys, Enter, Space, letters and digits produce distinct physical and logical pairs", () => {
	const names = ["ArrowLeft", "ArrowUp", "ArrowDown", "Enter", "Space", "A", "Z", "0", "9"];
	const { keys } = launch([...names.map((key) => press(key)), check(".", "exists", true)]);
	const codes = keys.filter(([, , down]) => down).map(([code]) => code);
	assert.equal(new Set(codes).size, names.length);
	assert.ok(codes.slice(0, 4).every((code) => code > 127));
	assert.equal(String.fromCharCode(...codes.slice(4)), " AZ09");
	assert.deepEqual(keys, codes.flatMap((code) => [[code, code, true], [code, code, false]]));
});

test("logical left click activates a real Control and a delayed check polls until success", () => {
	const steps = [
		check("HUD/Go", "text", "Start"), { op: "click", x: 125, y: 70 },
		check("HUD/Go", "text", "Pressed 1"), check("HUD/Status", "text", "open", "contains", 2500),
		check("HUD/Status", "visible", true),
	];
	const { packets, mouse } = launch(steps);
	// The engine undoes the viewport stretch in single precision.
	for (const [x, y] of mouse) assert.ok(Math.abs(x - 125) < 0.001 && Math.abs(y - 70) < 0.001);
	assert.deepEqual(mouse.map((m) => m.slice(2)), [[1, true], [1, false]]);
	assert.equal(packets.length, steps.length, JSON.stringify(packets));
	assert.equal(packets[3].actual, "Gate open");
	const poll = packets[3].elapsed - packets[2].elapsed;
	assert.ok(poll >= 80 && poll < 2500, `poll took ${poll}ms`);
});

test("exact paths, inherited visibility, world origin and failed timeout stop before the next input", () => {
	const { packets, keys } = launch([
		check(".", "exists", true), check("Missing", "exists", false), check("Room/Box", "visible", false),
		check("Room/Box", "x", 1.25), check("Room/Box", "z", -2), check("HUD/Guarded", "text", "Native"),
		check("HUD/Status", "text", "Open", "eq", 100), press("Enter"), check(".", "exists", true),
	], "failed");
	assert.deepEqual(packets.map((p) => p.actual), [true, false, false, 1.25, -2, "Native", "Locked"]);
	assert.ok(packets[6].elapsed - packets[5].elapsed >= 100);
	assert.deepEqual(keys, []);
});

for (const step of [
	check(".", "text", "secret"), check("Player", "z", 0), check("Gone", "visible", false),
	check("HUD/Long", "text", "x".repeat(300)),
]) {
	test(`unobservable ${step.path}:${step.property} yields null, not a getter or a default`, () => {
		const { packets } = launch([step], "failed");
		assert.deepEqual(packets.map((p) => p.actual), [null]);
	});
}

test("unsupported key and traversal attempts stop with an error, not synthetic success", () => {
	for (const steps of [
		[press("Escape"), check(".", "exists", true)],
		[check("../Playtest", "exists", true)],
		[check("HUD/Go:text", "text", "Start")],
		[{ op: "click", x: 4095, y: 4095 }, check(".", "exists", true)],
	]) {
		assert.deepEqual(launch(steps, "error"), { packets: [], keys: [], mouse: [] });
	}
});
