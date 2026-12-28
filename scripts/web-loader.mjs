// Adapt the pinned 4.7.2 Web glue at build time for asset lookup and an
// optional silent stream output. The original template, WASM mixer, scripts
// and browser APIs stay unchanged. Refuse unknown loader layouts.
import { readFileSync, writeFileSync } from "node:fs";
export function adaptLoader(file) {
	let js = readFileSync(file, "utf8");
	const replace = (a, b) => {
		if (js.split(a).length !== 2) throw new Error("Unsupported Godot Web loader: " + a);
		js = js.replace(a, b);
	};
	replace("return fetch(file).then(", "return fetch(globalThis.studioAsset(file)).then(");
	for (const suffix of [".audio.worklet.js", ".audio.position.worklet.js"]) {
		const name = "`${loadPath}" + suffix + "`";
		replace("return " + name + ";", "return globalThis.studioAsset(" + name + ");");
	}
	// Select only the embedded host's optional, output-free stream backend.
	// Retain the template's normal audio path outside the isolated preview.
	const context = "new(window.AudioContext||window.webkitAudioContext)(opts)";
	replace(context, "globalThis.studioSilentOutput?globalThis.studioSilentOutput(opts):" + context);
	const position =
		'const path=GodotConfig.locate_file("godot.audio.position.worklet.js");GodotAudio.audioPositionWorkletPromise=ctx.audioWorklet.addModule(path);';
	replace(position, "if(!globalThis.studioSilentOutput){" + position + "}");
	// An explicit Sample override cannot run on a stream-only device.
	// Reject before the template allocates sample nodes or worklets.
	const sample = "GodotAudio.start_sample(playbackObjectId,streamObjectId,busIndex,startOptions)";
	replace(sample, "globalThis.studioSilentOutput?globalThis.studioSilentOutput.rejectSample():" + sample);
	writeFileSync(file, js + "\n;globalThis.studioStreamAdapter = 1;\n");
}
