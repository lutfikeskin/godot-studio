import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { launch } from "../scripts/browser.mjs";
import { mountWeb } from "../roam/library.ts";
import { placeWav } from "../roam/png-placement.ts";
import { assess } from "../roam/test-plan.ts";
import { cue } from "./wav-sample.mjs";
import { openTrial, play } from "./web-trial.mjs";

for (const [dimension, forced] of [
	["2D", false],
	["3D", false],
	["2D", true],
])
	test(
		forced
			? "WebGL rejects an explicit Sample player rather than opening a hardware output"
			: "WebGL " + dimension + " player mixes real PCM on the silent output clock",
		async (t) => {
			const browser = await launch();
			t.after(() => browser.close());
			const page = await browser.newPage();
			const observations = [];
			// Top-level CDP sessions do not observe out-of-process audio frames.
			let mixed = false;
			page.on("console", (m) => {
				if (m.text() === "fixture: nonzero mixer output") mixed = true;
				else if (m.text().startsWith("audio-graph:")) observations.push(m.text().slice(12));
			});
			// Observe only the known synthetic fixture's offline buffers inside the
			// sandbox. No game object access, audio output, or custom trial packets.
			await page.addInitScript(() => {
				if (globalThis === top) return;
				for (const name of ["OfflineAudioContext", "AudioContext", "webkitAudioContext"]) {
					if (!window[name]) continue;
					window[name] = new Proxy(window[name], {
						construct(target, args) {
							console.log("audio-graph:" + name);
							return Reflect.construct(target, args);
						},
					});
				}
				Object.defineProperty(window, "studioSilentOutput", {
					configurable: true,
					set(create) {
						const host = Object.assign((options) => {
							const ctx = create(options);
							const processor = ctx.createScriptProcessor;
							ctx.createScriptProcessor = function (...args) {
								const node = processor.apply(this, args);
								const connect = node.connect;
								node.connect = function (...connections) {
									const process = node.onaudioprocess;
									let first = true,
										mixed = false;
									node.onaudioprocess = function (event) {
										process.call(node, event);
										if (first) {
											first = false;
											// A cached navigation pauses the event loop but does not
											// destroy this driver. It must still finish on restoration.
											dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
											dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
										}
										if (!mixed && event.outputBuffer.getChannelData(0).some((n) => Math.abs(n) > 0.0001)) {
											mixed = true;
											console.log("fixture: nonzero mixer output");
										}
									};
									return connect.apply(node, connections);
								};
								return node;
							};
							return ctx;
						}, create);
						Object.defineProperty(window, "studioSilentOutput", { value: host });
					},
				});
			});
			const main = `[gd_scene load_steps=2 format=3]
[ext_resource type="Script" path="res://hero/player.gd" id="code"]
[node name="Game" type="Node${dimension}"]
script = ExtResource("code")
[node name="Camera" type="Camera${dimension}" parent="."]
[node name="Status" type="Label" parent="."]
`;
			const point = dimension === "2D" ? { x: 0, y: 0 } : { x: 0, y: 0, z: -1 };
			const { after } = placeWav(main, "Cue.wav", point);
			const code = `extends Node${dimension}
var sent := false
func _ready():
    ${forced ? "$Cue.playback_type = AudioServer.PLAYBACK_TYPE_SAMPLE" : ""}
    var audio := $Cue.stream as AudioStreamWAV
    var loaded := load("Cue.wav") as AudioStreamWAV
    if audio == null or audio != loaded or $Cue.autoplay or $Cue.playing:
        return
    $Status.text = "%s / %d / %d" % [AudioServer.get_driver_name(),audio.mix_rate,audio.data.size()]
    $Cue.finished.connect(finished)
func _process(_delta):
    if not sent and Input.is_action_just_pressed("ui_right"):
        sent = true
        $Cue.play()
func finished():
    $Status.text = "Finished"
`;
			const { wav, pcm } = cue({ frames: 5512 });
			const zip = mountWeb(
				new Map([
					["main.tscn", Buffer.from(after)],
					["hero/player.gd", Buffer.from(code)],
				]),
				"main.tscn",
				new Map(),
				new Map([["playtest.gd", readFileSync("bridge/playtest.gd")]]),
				"playtest",
				new Map(),
				new Map([["Cue.wav", wav]]),
			);
			await openTrial(page, zip);
			const check = (value, ms) => ({ op: "check", path: "Status", property: "text", cmp: "eq", value, ms });
			const steps = [
				check("ScriptProcessor / 11025 / " + pcm.length, 400),
				{ op: "press", key: "ArrowRight", ms: 120 },
				check("Finished", 2000),
			];
			if (forced) {
				await assert.rejects(page.evaluate(play, { steps, mix: true }), /Sample değil Stream/);
				assert.deepEqual(observations, ["OfflineAudioContext"]);
				return;
			}
			const result = await page.evaluate(play, { steps, mix: true });
			assert.equal(assess(steps, result.observations), "passed", JSON.stringify(result));
			assert.deepEqual(result.diagnostics, []);
			const duration = result.observations.at(-1).elapsed - result.observations[0].elapsed;
			assert(duration >= 400 && duration < 900, "unexpected mixer cadence: " + duration);
			assert(mixed, "no nonzero PCM observed");
			assert.deepEqual(observations, ["OfflineAudioContext"], "only the offline graph may exist");
		},
	);
