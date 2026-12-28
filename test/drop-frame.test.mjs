import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

for (const file of ["isolated.js", "link.js"]) {
	test(file + " intercepts outside file drops before Godot can access the payload", () => {
		const handlers = new Map();
		const initialized = new Error("before engine startup");
		// Exercise the actual bootstrap up to the point where it has
		// installed every capture listener. No browser APIs are needed.
		const window = {
			addEventListener(type, fn, capture) {
				if (capture === true || capture?.capture) handlers.set(type, fn);
				if (["dragenter", "dragover", "dragleave", "drop"].every((t) => handlers.has(t))) throw initialized;
			},
		};
		assert.throws(
			() => runInNewContext(readFileSync("frame/" + file, "utf8"), { window }),
			(err) => err === initialized,
		);
		for (const type of ["dragenter", "dragover", "dragleave", "drop"]) {
			let prevented = false, stopped = false;
			const dataTransfer = {
				dropEffect: "copy",
				get files() { throw Error("unexpected file access"); },
				getData() { throw Error("unexpected payload access"); },
			};
			handlers.get(type)({
				preventDefault() { prevented = true; },
				stopImmediatePropagation() { stopped = true; },
				dataTransfer,
			});
			assert(prevented && stopped);
			assert.equal(dataTransfer.dropEffect, "none");
		}
	});
}
