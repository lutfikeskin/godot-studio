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
	// A fresh demo launch issues new URLs. Replaying the one-use URL on
	// transport failure cannot help, even if the first body was interrupted.
	replace(
		"return retry(loadFetch.bind(null, file, loadingFiles, fileSize, raw), DOWNLOAD_ATTEMPTS_MAX);",
		`const boot = globalThis.studioRelayBoot;
		const load = retry(loadFetch.bind(null, file, loadingFiles, fileSize, raw), boot?.signed ? 1 : DOWNLOAD_ATTEMPTS_MAX);
		if (!boot) return load;
		return load.catch((err) => { boot.downloadFailure(); throw err; });`,
	);
	// A rejected reader or init promise must reach startGame(). The upstream
	// glue otherwise leaves its consumer pending with no error to display.
	replace(
		"controller.close();\n\t\t\t\t});",
		"controller.close();\n\t\t\t\t}, (err) => {globalThis.studioRelayBoot?.downloadFailure(); controller.error(err);});",
	);
	replace(
		"Godot(me.config.getModuleConfig(loadPath, cloned)).then",
		"return Godot(me.config.getModuleConfig(loadPath, cloned)).then",
	);
	replace("module['initFS'](paths).then", "return module['initFS'](paths).then");
	replace(
		"\t\t\t\t\t\t});\n\t\t\t\t\t});\n\t\t\t\t}\n\t\t\t\tpreloader.setProgressFunc",
		"\t\t\t\t\t\t}).catch(reject);\n\t\t\t\t\t});\n\t\t\t\t}\n\t\t\t\tpreloader.setProgressFunc",
	);
	// Only the trusted demo opts into the buffered retry. Hand it the
	// original response body; the demo creates its own one-use fallback.
	replace(
		"new Response(response.clone().body,",
		"new Response(globalThis.studioRelayBoot ? response.body : response.clone().body,",
	);
	const streaming = "if (typeof (WebAssembly.instantiateStreaming) !== 'undefined') {";
	replace(
		streaming,
		`if (globalThis.studioRelayBoot) {
					const boot = globalThis.studioRelayBoot;
					boot.instantiate(r, imports).then(done).catch(boot.failed);
				} else ${streaming}`,
	);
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
