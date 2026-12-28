// node --test test/visual-web.mjs — real WebGL, no Pi instance, network or disk project.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isolatedFrame } from "../roam/isolated.ts";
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
	const sandbox = isolatedFrame(
		readFileSync("roam/dist/stage.js", "utf8"),
		readFileSync("frame/stage.css", "utf8"),
		readFileSync("frame/isolated.js", "utf8"),
	);
	const origin = "https://visual-test.invalid";
	await page.route("**/*", (route) => {
		switch (route.request().url()) {
			case `${origin}/`:
				return route.fulfill({ contentType: "text/html", body: "<!doctype html><body></body>" });
			case `${origin}/sandbox`:
				return route.fulfill({ contentType: "text/html", body: sandbox.body, headers: sandbox.headers });
			case `${origin}/stage.wasm`:
				return route.fulfill({ path: "roam/dist/stage.wasm" });
			case `${origin}/game.zip`:
				return route.fulfill({ body: zip });
			default:
				return route.abort();
		}
	});
	await page.goto(`${origin}/`);
}

async function play(plan) {
	const [wasm, zip] = await Promise.all(
		["/stage.wasm", "/game.zip"].map(async (url) => (await fetch(url)).arrayBuffer()),
	);
	const frame = document.createElement("iframe");
	frame.setAttribute("sandbox", "allow-scripts");
	frame.style.cssText = "width:640px;height:360px;border:0;transform:scale(0.4);transform-origin:0 0;pointer-events:none";
	frame.src = "/sandbox";
	const run = crypto.randomUUID();
	const observations = [];
	const captures = [];
	const diagnostics = [];
	return new Promise((resolve, reject) => {
		let port;
		const timer = setTimeout(() => finish(`Trial timed out: ${diagnostics.join(" ")}`), 20000);
		function finish(error) {
			clearTimeout(timer);
			window.removeEventListener("message", connect);
			port?.close();
			frame.remove();
			if (error) reject(Error(error));
			else resolve({ observations, captures, diagnostics });
		}
		function connect(event) {
			if (event.source !== frame.contentWindow || event.origin !== "null" || event.data?.channel !== "studio.port")
				return;
			port = event.ports[0];
			port.onmessage = ({ data }) => {
				if (data.type === "diagnostic") return diagnostics.push(data.message);
				if (data.type === "failure" || data.type === "error") return finish(data.message || "Trial failed");
				if (data.channel !== "studio.1" || data.run !== run) return finish("Unexpected trial packet");
				const { type, index, elapsed, actual, width, height, rgb } = data;
				if (type === "ready") port.postMessage({ channel: "host.1", op: "start", run, ...plan });
				else if (type === "step") {
					observations.push({ index, elapsed, ...(Object.hasOwn(data, "actual") ? { actual } : {}) });
				} else if (type === "capture") {
					if (index !== observations.length || width !== 640 || height !== 360 || rgb?.length !== width * height * 4)
						return finish(`Unexpected capture at step ${index}: ${width}x${height}`);
					// RGB8 uses exactly four base64 characters per pixel. Sample (64,64) well inside the patch.
					const offset = 4 * (64 * width + 64);
					captures.push({ index, sample: rgb.slice(offset, offset + 4) });
				} else if (type === "done") finish();
				else finish(`Unexpected packet: ${type}`);
			};
			port.postMessage({ op: "load", trial: true, wasm, zip, token: run }, [wasm, zip]);
		}
		window.addEventListener("message", connect);
		document.body.appendChild(frame);
	});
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
