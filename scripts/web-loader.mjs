// The 4.7.2 generated JS loader concatenates extensions itself. Resolve only its
// asset URLs after concatenation. No engine, GDScript, global fetch or installed
// templates are patched. Refuse different template layouts rather than guessing.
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
	writeFileSync(file, js);
}
