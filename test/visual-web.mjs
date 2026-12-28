// node --test test/visual-web.mjs — real WebGL, no Pi instance, network or disk project.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { openTrial, play } from "./web-trial.mjs";
import { mountWeb } from "../roam/library.ts";
import { assess } from "../roam/test-plan.ts";
import { isGodotError } from "../roam/trial.ts";
import { launch } from "../scripts/browser.mjs";

const scene = `[gd_scene format=3]
[ext_resource type="Script" path="res://game.gd" id="1"]
[node name="Game" type="Node2D"]
script = ExtResource("1")
[node name="HUD" type="CanvasLayer" parent="."]
[node name="Block" type="ColorRect" parent="HUD"]
offset_right = 200.0
offset_bottom = 200.0
[node name="Status" type="Label" parent="HUD"]
offset_top = 230.0
`;

// The fixed HUD patch encodes the root's world x in red. Every idle tick changes
// both, so even one tick between observing the node and reading pixels is visible.
const game = `extends Node2D
var idle := ""
var physics := ""

func _physics_process(_delta: float) -> void:
    if Input.is_action_just_pressed("ui_right"): physics += "+"
    if Input.is_action_just_released("ui_right"): physics += "-"

func _process(_delta: float) -> void:
    position.x = fmod(position.x + 1.0, 250.0)
    $HUD/Block.color = Color8(int(position.x), 123, 67)
    if Input.is_action_just_pressed("ui_right"): idle += "+"
    if Input.is_action_just_released("ui_right"): idle += "-"
    $HUD/Status.text = idle + "/" + physics
`;

const position = { op: "check", path: ".", property: "x", cmp: "gte", value: 0, ms: 0 };
const steps = [
	position,
	{ op: "press", key: "ArrowRight", ms: 90 },
	{ op: "wait", ms: 160 },
	position,
	{ op: "check", path: "HUD/Status", property: "text", cmp: "eq", value: "+-/+-", ms: 0 },
];

// Use the same opaque sandbox, MessagePort and driver as a trial. Only the
// exported Godot runtime comes from dist; never use its cached bridge copy.
async function fixture(page) {
	const zip = mountWeb(
		new Map([
			["game.gd", Buffer.from(game)],
			["game.tscn", Buffer.from(scene)],
		]),
		"game.tscn",
		new Map([["display", ["window/size/viewport_width=640", "window/size/viewport_height=360"]]]),
		new Map([["playtest.gd", readFileSync("bridge/playtest.gd")]]),
		"playtest",
	);
	await openTrial(page, zip);
}

test("WebGL playtest check and input timing", async (t) => {
	const browser = await launch();
	t.after(() => browser.close());
	const page = await browser.newPage();
	await fixture(page);
	const control = await page.evaluate(play, { steps });
	const frames = [0, 3, 4];
	const visual = await page.evaluate(play, { steps, frames });
	for (const result of [control, visual]) assert.deepEqual(result.diagnostics.filter(isGodotError), []);
	assert.deepEqual(control.captures, []);
	assert.deepEqual(visual.captures.map((c) => c.index), frames);
	await t.test("captured red matches observed x on the exact same idle tick", () => {
		for (const index of [0, 3]) {
			const { sample } = visual.captures.find((c) => c.index === index);
			const pixel = [...Buffer.from(sample, "base64")];
			const { actual } = visual.observations[index];
			assert.deepEqual(pixel, [actual, 123, 67], `step ${index}: observed x=${actual}, rendered RGB=${pixel}`);
		}
	});
	await t.test("press immediately after capture delivers both edges to idle and physics", () => {
		for (const [name, result] of [["control", control], ["visual", visual]]) {
			assert.equal(result.observations[4].actual, "+-/+-", `${name}: idle/physics edges`);
			assert.equal(assess(steps, result.observations), "passed");
		}
	});
});
