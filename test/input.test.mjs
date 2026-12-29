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

// Dummy has no frame_post_draw or pixels. For the wire/encoding test only,
// stand in for Web readback with detached RGBA images, still asynchronously.
const readback = `
var sizes := [Vector2i(3, 2), Vector2i(640, 1280), Vector2i(768, 768)]

func draw_boundary() -> bool:
    await get_tree().process_frame
    return true

func rendered_frame() -> Image:
    var size: Vector2i = sizes.pop_front()
    var image := Image.create(size.x, size.y, false, Image.FORMAT_RGBA8)
    image.fill(Color8(255, 238, 254, 128))
    if size.x == 3:
        image.set_pixel(0, 1, Color8(1, 2, 3))
    return image
`;

const run = "headless-1";
const check = (path, property, value, cmp = "eq", ms = 0) => ({ op: "check", path, property, cmp, value, ms });
const press = (key, ms = 40) => ({ op: "press", key, ms });
const drive = (keys, condition, ms = 2000) => ({ ...condition, op: "drive", keys, ms });

function launch(steps, expectedResult = "passed", { frames, simulate = false, game, fixedFps } = {}) {
	mkdirSync(".cache", { recursive: true });
	const dir = mkdtempSync(resolve(".cache/input-"));
	try {
		copyFileSync("bridge/playtest.gd", join(dir, "playtest.gd"));
		if (game) writeFileSync(join(dir, "game.gd"), game);
		else copyFileSync("test/input-test.gd", join(dir, "game.gd"));
		writeFileSync(join(dir, "project.godot"), project);
		writeFileSync(join(dir, "game.tscn"), scene);
		writeFileSync(join(dir, "transport.gd"), simulate ? transport + readback : transport);
		writeFileSync(join(dir, "start.json"), JSON.stringify({ op: "start", channel: "host.1", run, steps, frames }));
		const result = spawnSync(
			godot,
			[
				"--headless", "--audio-driver", "Dummy", "--path", dir, "--log-file", join(dir, "run.log"), "--quit-after", "600",
				...(fixedFps ? ["--fixed-fps", String(fixedFps)] : []),
			],
			{ cwd: dir, encoding: "utf8", timeout: 10000, windowsHide: true, maxBuffer: 3000000 },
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
		const observations = packets.flatMap(({ type, run: token, ...observation }) => {
			assert.equal(token, run);
			if (simulate && type === "capture") return [];
			assert.equal(type, "step");
			return [observation];
		});
		if (expectedResult !== "error") assert.equal(assess(steps, observations), expectedResult, log);
		return { packets, keys: records("GAME_KEY "), mouse: records("GAME_MOUSE "), log };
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

function rejectBeforeInput(steps, frames) {
	const { packets, keys, mouse } = launch(steps, "error", { frames });
	assert.deepEqual({ packets, keys, mouse }, { packets: [], keys: [], mouse: [] }, JSON.stringify({ steps, frames }));
}

test("invalid frame requests stop before the first input", () => {
	const steps = [press("A"), ...Array(4).fill(check(".", "exists", true))];
	for (const frames of [null, 1, [], [0], [1, 1], [2, 1], [1, 2, 3, 4], [-1], [1.5], ["1"], [5]]) {
		rejectBeforeInput(steps, frames);
	}
});

test("headless fails closed only when a requested check is reached", () => {
	const pass = check(".", "exists", true);
	const fail = check(".", "exists", false);
	const { packets } = launch([pass, pass], "error", { frames: [1] });
	assert.deepEqual(packets.map((p) => p.index), [0]);
	const stopped = launch([fail, ...Array(23).fill(pass)], "failed", { frames: [23] });
	assert.deepEqual(stopped.packets.map((p) => p.index), [0]);
});

test("requested captures precede their steps, including a failed check, as bounded packed RGB", () => {
	const pass = check(".", "exists", true);
	const steps = [pass, pass, pass, check("Missing", "exists", true), pass];
	const { packets } = launch(steps, "failed", { frames: [0, 2, 3], simulate: true });
	assert.deepEqual(packets.map((p) => `${p.type}:${p.index}`), [
		"capture:0", "step:0", "step:1", "capture:2", "step:2", "capture:3", "step:3",
	]);
	const captures = packets.filter((p) => p.type === "capture");
	assert.deepEqual(captures.map(({ width, height }) => [width, height]), [[3, 2], [320, 640], [480, 480]]);
	for (const { index, width, height, rgb } of captures) {
		const pixels = Buffer.alloc(width * height * 3, Buffer.from([255, 238, 254]));
		if (index === 0) pixels.set([1, 2, 3], 9);
		assert.ok(rgb === pixels.toString("base64"), `unexpected RGB encoding at step ${index}`);
	}
});

test("unsupported key and traversal attempts stop with an error, not synthetic success", () => {
	for (const steps of [
		[press("Escape"), check(".", "exists", true)],
		[check("../Playtest", "exists", true)],
		[check("HUD/Go:text", "text", "Start")],
		[{ op: "click", x: 4095, y: 4095 }, check(".", "exists", true)],
	]) {
		rejectBeforeInput(steps);
	}
});

// A game that drops back to its starting position when input is released.
// Neither edge counts unless both arrows arrive together in that loop.
const routeGame = `extends Node2D
var idle := ""
var physics := ""

func _input(event: InputEvent) -> void:
    if event is InputEventKey:
        print("GAME_KEY ", JSON.stringify([event.keycode, event.physical_keycode, event.pressed, Engine.get_process_frames()]))

func edge() -> String:
    if Input.is_action_just_pressed("ui_right") and Input.is_action_just_pressed("ui_up"):
        return "+"
    if Input.is_action_just_released("ui_right") and Input.is_action_just_released("ui_up"):
        print("GAME_RELEASE ", Engine.is_in_physics_frame())
        return "-"
    return ""

func _physics_process(_dt: float) -> void:
    physics += edge()
    $HUD/Edges.text = idle + "/" + physics
    if Input.is_action_pressed("ui_right") and Input.is_action_pressed("ui_up"):
        $Player.position.x += 1
    else:
        $Player.position.x = 5

func _process(_dt: float) -> void:
    idle += edge()
    $HUD/Edges.text = idle + "/" + physics
    if Input.is_key_pressed(KEY_D) and Input.is_physical_key_pressed(KEY_D):
        $Player.position.y -= 1
    else:
        $Player.position.y = 10
    if Input.is_key_pressed(KEY_N) and has_node("HUD/Status"):
        $HUD/Status.queue_free()
    if Input.is_key_pressed(KEY_T):
        if $HUD/Status.text == "Locked":
            $HUD/Status.text = "Moving"
        else:
            OS.delay_msec(300)
            $HUD/Status.text = "Late"
`;

const arrows = ["ArrowRight", "ArrowUp"];
function assertChord(keys, count) {
	assert.equal(keys.length, count * 2);
	const codes = keys.slice(0, count).map(([code]) => code);
	assert.equal(new Set(codes).size, count);
	const down = keys[0][3];
	const up = keys[count][3];
	assert.ok(up > down);
	assert.deepEqual(keys, [
		...codes.map((code) => [code, code, true, down]),
		...codes.map((code) => [code, code, false, up]),
	]);
}

function assertReleasedBeforeStep(log, count) {
	const start = log.indexOf('"type":"step"');
	assert.ok(start > 0);
	const before = log.slice(0, start);
	assert.equal(before.match(/GAME_KEY /g)?.length, 2 * count);
	assert.match(before, /GAME_RELEASE true/);
	assert.match(before, /GAME_RELEASE false/);
}

test("drive samples physics and idle movement, then fresh checks see both releases", () => {
	const { packets, keys, log } = launch([
		drive(arrows, check("Player", "x", 22, "gte")),
		check("Player", "x", 20), check("HUD/Edges", "text", "+-/+-"),
		drive([...arrows, "D"], check("Player", "y", 24, "lte")),
		check("Player", "y", 30), check("HUD/Edges", "text", "+-+-/+-+-"),
	], "passed", { game: routeGame, fixedFps: 120 });
	assertReleasedBeforeStep(log, 2);
	assertChord(keys.slice(0, 4), 2);
	assertChord(keys.slice(4), 3);
	assert.ok(packets[0].actual >= 22);
	assert.deepEqual(packets.map((p) => p.before), [20, undefined, undefined, 30, undefined, undefined]);
	assert.deepEqual(packets.slice(1).map((p) => p.actual), [20, "+-/+-", 24, 30, "+-+-/+-+-"]);
});

test("drive releases on an idle match before the next physics tick without overshooting", () => {
	// Start just after a physics tick. Movement persists, so every extra held
	// idle frame would change the final check, even after the key was released.
	const game = `extends Node2D
func _ready() -> void:
    Engine.physics_ticks_per_second = 10

func _physics_process(_dt: float) -> void:
    $HUD/Status.text = "Ready"

func _process(_dt: float) -> void:
    if Input.is_key_pressed(KEY_D):
        $Player.position.x += 1

func _input(event: InputEvent) -> void:
    if event is InputEventKey:
        print("GAME_KEY ", JSON.stringify([event.pressed, Engine.get_physics_frames()]))
`;
	const { packets, keys } = launch([
		check("HUD/Status", "text", "Ready", "eq", 2000),
		drive(["D"], check("Player", "x", 21, "gte")),
		check("Player", "x", 21),
	], "passed", { game, fixedFps: 240 });
	assert.deepEqual(keys, [[true, keys[0][1]], [false, keys[0][1]]]);
	assert.deepEqual(packets.map((p) => p.actual), ["Ready", 21, 21]);
});

test("drive timeout keeps the last in-budget sample, releases all keys and stops", () => {
	const { packets, keys, log } = launch([
		drive([...arrows, "T"], check("HUD/Status", "text", "Late"), 200),
		press("A"), check(".", "exists", true),
	], "failed", { game: routeGame });
	assertChord(keys, 3);
	assert.equal(packets.length, 1);
	assert.equal(packets[0].before, "Locked");
	assert.equal(packets[0].actual, "Moving");
	assert.ok(packets[0].elapsed >= 200);
	assertReleasedBeforeStep(log, 3);
});

test("losing a drive target fails immediately unless the condition checks existence", () => {
	for (const exists of [false, true]) {
		const target = check("HUD/Status", exists ? "exists" : "text", exists ? false : "Gone");
		const { packets, keys } = launch([
			drive(["N"], target), check("HUD/Status", "exists", false),
		], exists ? "passed" : "failed", { game: routeGame });
		assertChord(keys, 1);
		assert.equal(packets.length, exists ? 2 : 1);
		assert.equal(packets[0].before, exists ? true : "Locked");
		assert.equal(packets[0].actual, exists ? false : null);
		assert.ok(packets[0].elapsed < 2000);
	}
});

test("already matched or unobservable drive preconditions abort without input or evidence", () => {
	for (const target of [check("Player", "x", 20, "gte"), check("Missing", "text", "Gone")]) {
		rejectBeforeInput([drive(arrows, target), check(".", "exists", true)]);
	}
});

test("invalid drive plans and frame requests are rejected before even a preceding press", () => {
	const move = drive(arrows, check("Player", "x", 21, "gte"));
	const end = check(".", "exists", true);
	const reject = (rest, frames) => rejectBeforeInput([press("A"), ...rest], frames);
	for (const change of [
		...[undefined, "A", [], ["D", "D"], ["A", "B", "C", "D"], ["d"], ["Escape"], [1]].map((keys) => ({ keys })),
		...[39, 5001, 40.5, "40"].map((ms) => ({ ms })),
		{ key: "A" }, { path: "../Playtest" }, { path: "*" }, { property: "script" }, { cmp: "contains" },
		{ value: 1e8 + 1 }, { value: "21" }, { property: "text", cmp: "eq", value: "a\nb" },
	]) reject([{ ...move, ...change }, end]);
	reject([move]);
	reject([move, ...Array(23).fill(end)]);
	reject(Array(3).fill({ ...move, ms: 5000 }).concat(end));
	reject([move, end], [1]);
});
